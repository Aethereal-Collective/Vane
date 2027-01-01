import { AGENT_STARTER_PROMPTS } from "./text.js";
import { runVaneAgentTurn } from "./turn.js";
import type { AgentAssistQueryContext, AgentReply } from "./types.js";

export async function queryVaneAgentAssist(
  rawQuery: string,
  context: AgentAssistQueryContext,
): Promise<AgentReply> {
  const fetchImpl = context.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl("/api/v1/agent/assist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: rawQuery,
        activeVaultId: context.activeVaultId,
        walletAddr: context.walletAddr,
        sessionId: context.sessionId,
        history: context.history,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as Partial<AgentReply>;
      if (
        typeof data.text === "string" &&
        data.text.trim().length > 0 &&
        Array.isArray(data.toolTraces)
      ) {
        return {
          text: data.text,
          toolTraces: data.toolTraces,
          actions: Array.isArray(data.actions) ? data.actions : [],
          suggestions: Array.isArray(data.suggestions)
            ? data.suggestions
            : [...AGENT_STARTER_PROMPTS],
          mode: data.mode === "llm+mcp" ? "llm+mcp" : "mcp-fallback",
          model: data.model,
        };
      }
    }
  } catch {
    // Fall back to direct client MCP call
  }
  const fallback = await runVaneAgentTurn(rawQuery, context);
  return { ...fallback, mode: "mcp-fallback" };
}
