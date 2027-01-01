import type { AgentToolEvent, AgentToolTrace, McpTransport } from "./types.js";

export async function defaultMcpCall(
  toolName: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const res = await fetch("/api/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name: toolName, arguments: args },
    }),
  });
  if (!res.ok) {
    throw new Error(`MCP HTTP ${res.status}`);
  }
  const rpc = (await res.json()) as {
    error?: { message?: string };
    result?: { isError?: boolean; content?: Array<{ text?: string }> };
  };
  if (rpc.error) {
    throw new Error(rpc.error.message || "MCP RPC error");
  }
  const rawText = rpc.result?.content?.[0]?.text || "{}";
  if (rpc.result?.isError) {
    throw new Error(rawText);
  }
  return JSON.parse(rawText) as Record<string, unknown>;
}

let toolSeq = 0;

export async function tracedCall(
  mcpCall: McpTransport,
  traces: AgentToolTrace[],
  tool: string,
  args: Record<string, unknown>,
  summarize: (data: Record<string, unknown>) => string,
  onToolEvent?: (ev: AgentToolEvent) => void,
): Promise<Record<string, unknown> | null> {
  const t0 = Date.now();
  const id = `tool-${++toolSeq}-${t0}`;
  onToolEvent?.({ id, tool, status: "pending" });
  try {
    const data = await mcpCall(tool, args);
    const latencyMs = Date.now() - t0;
    const summary = summarize(data);
    traces.push({
      tool,
      args,
      status: "ok",
      latencyMs,
      summary,
    });
    onToolEvent?.({ id, tool, status: "complete", summary, latencyMs });
    return data;
  } catch (err) {
    const latencyMs = Date.now() - t0;
    const summary = err instanceof Error ? err.message : String(err);
    traces.push({
      tool,
      args,
      status: "error",
      latencyMs,
      summary,
    });
    onToolEvent?.({ id, tool, status: "error", summary, latencyMs });
    return null;
  }
}
