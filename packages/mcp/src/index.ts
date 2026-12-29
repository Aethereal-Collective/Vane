#!/usr/bin/env node
import { pathToFileURL } from "node:url";

export const DEFAULT_VANE_MCP_URL = "https://vane.aethereal.top/api/mcp";

export interface ForwardOptions {
  endpoint?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export async function forwardMcpMessage(
  rawJson: string,
  options: ForwardOptions = {}
): Promise<string | null> {
  const trimmed = rawJson.trim();
  if (!trimmed) return null;

  let parsed: { id?: string | number | null; method?: string };
  try {
    parsed = JSON.parse(trimmed) as { id?: string | number | null; method?: string };
  } catch {
    return JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error: invalid JSON" },
    });
  }

  const endpoint = options.endpoint || process.env.VANE_MCP_URL || DEFAULT_VANE_MCP_URL;
  const fetchFn = options.fetchImpl || fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: trimmed,
      signal: controller.signal,
    });

    const text = await res.text();
    // Notifications do not expect a JSON-RPC response on stdio
    if (parsed.id === undefined && parsed.method?.startsWith("notifications/")) {
      return null;
    }
    if (!res.ok) {
      return JSON.stringify({
        jsonrpc: "2.0",
        id: parsed.id ?? null,
        error: { code: -32000, message: `Upstream HTTP ${res.status}: ${text.slice(0, 240)}` },
      });
    }
    // The stdio transport reads one message per line, so a pretty-printed reply must be flattened.
    return JSON.stringify(JSON.parse(text));
  } catch (err) {
    if (parsed.id === undefined && parsed.method?.startsWith("notifications/")) {
      return null;
    }
    return JSON.stringify({
      jsonrpc: "2.0",
      id: parsed.id ?? null,
      error: {
        code: -32000,
        message: err instanceof Error ? err.message : "Connector request failed",
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

export function createStdioRouter(
  writeOut: (chunk: string) => void,
  options: ForwardOptions = {}
) {
  let buffer = "";
  let useContentLength = false;

  async function processMessage(msg: string) {
    const reply = await forwardMcpMessage(msg, options);
    if (!reply) return;
    if (useContentLength) {
      const len = Buffer.byteLength(reply, "utf8");
      writeOut(`Content-Length: ${len}\r\n\r\n${reply}`);
    } else {
      writeOut(`${reply}\n`);
    }
  }

  return async function onChunk(chunk: string | Buffer): Promise<void> {
    buffer += typeof chunk === "string" ? chunk : chunk.toString("utf8");

    while (buffer.length > 0) {
      const clMatch = buffer.match(/^Content-Length:\s*(\d+)\r?\n\r?\n/i);
      if (clMatch) {
        useContentLength = true;
        const headerLen = clMatch[0].length;
        const bodyLen = Number(clMatch[1]);
        const byteBuf = Buffer.from(buffer.slice(headerLen), "utf8");
        if (byteBuf.length < bodyLen) break;
        const msg = byteBuf.subarray(0, bodyLen).toString("utf8");
        buffer = byteBuf.subarray(bodyLen).toString("utf8");
        await processMessage(msg);
        continue;
      }

      const nlIdx = buffer.indexOf("\n");
      if (nlIdx === -1) break;
      const line = buffer.slice(0, nlIdx).trim();
      buffer = buffer.slice(nlIdx + 1);
      if (line.startsWith("Content-Length:")) {
        buffer = `${line}\n${buffer}`;
        break;
      }
      if (line) {
        await processMessage(line);
      }
    }
  };
}

const isCli =
  typeof process !== "undefined" &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  const onChunk = createStdioRouter((out) => process.stdout.write(out));
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk: string) => {
    void onChunk(chunk);
  });
  process.stdin.resume();
}
