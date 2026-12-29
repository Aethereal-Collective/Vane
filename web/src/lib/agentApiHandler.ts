import { handleMcpRpcRequest } from "./mcpHandler.js";
import {
  runVaneAgentTurn,
  type AgentReply,
  type McpTransport,
} from "./agentAssist.js";
import type { VaultId } from "./config.js";

export interface AgentAssistRequestBody {
  message?: string;
  activeVaultId?: VaultId;
  walletAddr?: string;
  sessionId?: string;
  history?: Array<{ role: "user" | "assistant"; text: string }>;
}

export interface AgentAssistResponseBody extends AgentReply {
  mode: "llm+mcp" | "mcp-fallback";
  model?: string;
}

function normalizeVaultId(raw?: string): VaultId {
  if (raw === "usdc" || raw === "eur" || raw === "xlm") return raw;
  return "xlm";
}

function normalizeSessionId(raw?: string): string {
  if (typeof raw === "string" && /^ses_[a-zA-Z0-9_-]{6,64}$/.test(raw)) {
    return raw;
  }
  return `ses_vane_${Date.now().toString(36)}`;
}

function sanitizeText(raw: string): string {
  return raw.replace(/\s*—\s*/g, ", ").trim();
}

export async function handleAgentAssistRequest(
  body: AgentAssistRequestBody,
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch = fetch
): Promise<{ status: number; body: AgentAssistResponseBody | { error: string } }> {
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!message || message.length > 800) {
    return {
      status: 400,
      body: { error: "Message is required and must be 1 to 800 characters." },
    };
  }

  const activeVaultId = normalizeVaultId(body.activeVaultId);
  const walletAddr = typeof body.walletAddr === "string" ? body.walletAddr.trim() : "";
  const toolPayloads: Array<{ tool: string; data: unknown }> = [];

  const inProcessMcp: McpTransport = async (toolName, args) => {
    const rpc = await handleMcpRpcRequest(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: toolName, arguments: args },
      },
      env
    );
    if (rpc.error) {
      throw new Error(rpc.error.message || "MCP RPC error");
    }
    const result = rpc.result as
      | { content?: Array<{ text?: string }>; isError?: boolean }
      | undefined;
    const rawText = result?.content?.[0]?.text || "{}";
    if (result?.isError) {
      throw new Error(rawText);
    }
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    toolPayloads.push({ tool: toolName, data: parsed });
    return parsed;
  };

  const deterministic = await runVaneAgentTurn(message, {
    activeVaultId,
    walletAddr,
    mcpCall: inProcessMcp,
  });

  const apiKey = (env.VANE_AGENT_API_KEY || "").trim();
  if (!apiKey || deterministic.guardrailBlocked) {
    return {
      status: 200,
      body: {
        ...deterministic,
        text: sanitizeText(deterministic.text),
        mode: "mcp-fallback",
      },
    };
  }

  const baseUrl = (env.VANE_AGENT_BASE_URL || "https://opencode.ai/zen/go/v1")
    .trim()
    .replace(/\/+$/, "");
  const model = (env.VANE_AGENT_MODEL || "deepseek-v4.1-flash-fast").trim();
  const sessionId = normalizeSessionId(body.sessionId);

  const systemPrompt = [
    "You are Vane Agent, the customer assistant for Vane Protocol (isolated multi-vault yield router on Stellar Protocol 30: vUSDC, vXLM, vEUR).",
    "Ground every numeric claim strictly in the live Soroban MCP tool JSON provided in [LIVE_MCP_DATA]. Never invent APYs, TVLs, balances, contract IDs, or swap routes.",
    "Answer in the same language as the user (English, or natural casual Indonesian using 'kamu/aku' if the user writes in Indonesian).",
    "Keep replies tight: 2 to 4 concise sentences, direct and practical.",
    "Never use em-dashes. Never mention internal backend infrastructure or hosting providers. Never promise guaranteed profits.",
  ].join(" ");

  const historyMessages: Array<{ role: "user" | "assistant"; content: string }> = Array.isArray(
    body.history
  )
    ? body.history
        .slice(-6)
        .filter(
          (item): item is { role: "user" | "assistant"; text: string } =>
            Boolean(item) &&
            (item.role === "user" || item.role === "assistant") &&
            typeof item.text === "string" &&
            item.text.trim().length > 0
        )
        .map((item) => ({
          role: item.role,
          content: item.text.trim().slice(0, 400),
        }))
    : [];

  const contextPayload = JSON.stringify({
    activeVaultId,
    baselineSummary: deterministic.text,
    toolResults: toolPayloads,
  }).slice(0, 6000);

  const messages = [
    { role: "system", content: systemPrompt },
    ...historyMessages,
    {
      role: "user",
      content: `${message}\n\n[LIVE_MCP_DATA]\n${contextPayload}`,
    },
  ];

  try {
    const res = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "User-Agent": "vane-agent/1.0",
        "x-opencode-session": sessionId,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 600,
        messages,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      return {
        status: 200,
        body: {
          ...deterministic,
          text: sanitizeText(deterministic.text),
          mode: "mcp-fallback",
        },
      };
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content;
    if (typeof content === "string" && content.trim().length > 0) {
      return {
        status: 200,
        body: {
          ...deterministic,
          text: sanitizeText(content),
          mode: "llm+mcp",
          model,
        },
      };
    }
  } catch {
    // Graceful fallback to deterministic MCP response
  }

  return {
    status: 200,
    body: {
      ...deterministic,
      text: sanitizeText(deterministic.text),
      mode: "mcp-fallback",
    },
  };
}
