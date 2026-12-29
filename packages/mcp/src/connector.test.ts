import { describe, expect, it, vi } from "vitest";
import { createStdioRouter, forwardMcpMessage } from "./index.js";

describe("@vane/mcp connector", () => {
  it("forwards JSON-RPC requests to the Vane MCP endpoint", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id: 1, result: { tools: [{ name: "list_vaults" }] } }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const out = await forwardMcpMessage(
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      { endpoint: "https://custom.vane.local/api/mcp", fetchImpl: fetchMock }
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(out).toContain("list_vaults");
  });

  it("handles newline-delimited and Content-Length framed stdio messages", async () => {
    const outputs: string[] = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const req = JSON.parse(String(init?.body || "{}"));
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { ok: true } }, null, 2), {
        status: 200,
      });
    }) as unknown as typeof fetch;

    const onChunk = createStdioRouter((chunk) => outputs.push(chunk), { fetchImpl: fetchMock });

    await onChunk('{"jsonrpc":"2.0","id":10,"method":"ping"}\n');
    expect(outputs[0]).toBe('{"jsonrpc":"2.0","id":10,"result":{"ok":true}}\n');

    const payload = '{"jsonrpc":"2.0","id":11,"method":"ping"}';
    await onChunk(`Content-Length: ${Buffer.byteLength(payload, "utf8")}\r\n\r\n${payload}`);
    expect(outputs[1]).toContain("Content-Length:");
    expect(outputs[1]).toContain('"id":11');
  });

  it("returns JSON-RPC error payload when upstream HTTP fails", async () => {
    const fetchMock = vi.fn(async () => new Response("Bad Gateway", { status: 502 })) as unknown as typeof fetch;
    const out = await forwardMcpMessage(
      JSON.stringify({ jsonrpc: "2.0", id: 99, method: "tools/list" }),
      { fetchImpl: fetchMock }
    );
    const parsed = JSON.parse(out!);
    expect(parsed.id).toBe(99);
    expect(parsed.error.code).toBe(-32000);
    expect(parsed.error.message).toContain("502");
  });
});
