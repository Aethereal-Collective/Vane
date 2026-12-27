import { AsyncLocalStorage } from "node:async_hooks";
import {
  Actions,
  Button,
  Card,
  Chat,
  ConsoleLogger,
  Field,
  Fields,
  type StreamChunk,
} from "chat";
import { createWebAdapter } from "@chat-adapter/web";
import { createMemoryState } from "@chat-adapter/state-memory";
import { handleMcpRpcRequest } from "./mcpHandler.js";
import {
  runVaneAgentTurn,
  type AgentReply,
  type McpTransport,
} from "./agentAssist.js";
import type { VaultId } from "./config.js";

interface RequestContext {
  activeVaultId: VaultId;
  walletAddr: string;
  sessionId: string;
  env: Record<string, string | undefined>;
}

const requestCtxStorage = new AsyncLocalStorage<RequestContext>();

function normalizeVaultId(raw?: string | null): VaultId {
  if (raw === "usdc" || raw === "eur" || raw === "xlm") return raw;
  return "xlm";
}

function normalizeSessionId(raw?: string | null): string {
  if (typeof raw === "string" && /^ses_[a-zA-Z0-9_-]{6,64}$/.test(raw)) {
    return raw;
  }
  return `ses_vane_${Date.now().toString(36)}`;
}

function sanitizeText(raw: string): string {
  return raw.replace(/\s*—\s*/g, ", ");
}

function createVaneBot() {
  const bot = new Chat({
    userName: "vane-agent",
    logger: new ConsoleLogger("warn"),
    concurrency: "concurrent",
    adapters: {
      web: createWebAdapter({
        userName: "vane-agent",
        getUser: (req) => {
          const raw = (req.headers.get("x-vane-session") || "guest")
            .replace(/[^a-zA-Z0-9_-]/g, "")
            .slice(0, 48);
          const id = raw || "guest";
          return { id, userName: id, fullName: "Vane User" };
        },
      }),
    },
    state: createMemoryState(),
  });

  bot.onDirectMessage(async (thread, message) => {
    const ctx = requestCtxStorage.getStore() ?? {
      activeVaultId: "xlm" as VaultId,
      walletAddr: "",
      sessionId: normalizeSessionId(null),
      env:
        typeof process !== "undefined"
          ? (process.env as Record<string, string | undefined>)
          : {},
    };

    const userText = (message.text || "").trim().slice(0, 800);
    if (!userText) {
      await thread.post("Ask me about live vault yields, a cross-asset Zap quote, or Protocol 30 safety.");
      return;
    }

    const toolPayloads: Array<{ tool: string; data: unknown }> = [];
    const inProcessMcp: McpTransport = async (toolName, args) => {
      const rpc = await handleMcpRpcRequest(
        {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: toolName, arguments: args },
        },
        ctx.env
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

    let deterministicReply: AgentReply | null = null;
    let usedLlm = false;

    async function* responseStream(): AsyncGenerator<string | StreamChunk> {
      const queue: Array<string | StreamChunk> = [];
      let wake: (() => void) | null = null;
      let mcpFinished = false;

      const pushChunk = (chunk: string | StreamChunk) => {
        queue.push(chunk);
        if (wake) {
          const fn = wake;
          wake = null;
          fn();
        }
      };

      const turnPromise = runVaneAgentTurn(userText, {
        activeVaultId: ctx.activeVaultId,
        walletAddr: ctx.walletAddr,
        mcpCall: inProcessMcp,
        onToolEvent: (ev) => {
          pushChunk({
            type: "task_update",
            id: ev.id,
            title: ev.tool,
            status: ev.status,
            ...(ev.summary
              ? {
                  output:
                    ev.latencyMs != null
                      ? `${ev.summary} · ${ev.latencyMs}ms`
                      : ev.summary,
                }
              : {}),
          });
        },
      }).finally(() => {
        mcpFinished = true;
        if (wake) {
          const fn = wake;
          wake = null;
          fn();
        }
      });

      while (!mcpFinished || queue.length > 0) {
        if (queue.length > 0) {
          yield queue.shift()!;
        } else if (!mcpFinished) {
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
        }
      }

      const deterministic = await turnPromise;
      deterministicReply = deterministic;

      const apiKey = (ctx.env.VANE_AGENT_API_KEY || "").trim();
      if (!apiKey) {
        yield sanitizeText(deterministic.text);
        return;
      }

      const baseUrl = (ctx.env.VANE_AGENT_BASE_URL || "https://opencode.ai/zen/go/v1")
        .trim()
        .replace(/\/+$/, "");
      const model = (ctx.env.VANE_AGENT_MODEL || "deepseek-v4.1-flash-fast").trim();

      const systemPrompt = [
        "You are Vane Agent, the customer assistant for Vane Protocol (isolated multi-vault yield router on Stellar Protocol 30: vUSDC, vXLM, vEUR).",
        "Ground every numeric claim strictly in the live Soroban MCP tool JSON provided in [LIVE_MCP_DATA]. Never invent APYs, TVLs, balances, contract IDs, or swap routes.",
        "Answer in the same language as the user (English, or natural casual Indonesian using 'kamu/aku' if the user writes in Indonesian).",
        "Keep replies complete, concise, and clear (2 to 5 sentences, never cut off mid-sentence).",
        "Never use em-dashes. Never mention internal backend infrastructure or hosting providers. Never promise guaranteed profits.",
      ].join(" ");

      const contextPayload = JSON.stringify({
        activeVaultId: ctx.activeVaultId,
        baselineSummary: deterministic.text,
        toolResults: toolPayloads,
      }).slice(0, 6000);

      let streamedChars = 0;
      try {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "User-Agent": "vane-agent/1.0",
            "x-opencode-session": ctx.sessionId,
          },
          body: JSON.stringify({
            model,
            temperature: 0.2,
            max_tokens: 600,
            stream: true,
            messages: [
              { role: "system", content: systemPrompt },
              {
                role: "user",
                content: `${userText}\n\n[LIVE_MCP_DATA]\n${contextPayload}`,
              },
            ],
          }),
          signal: AbortSignal.timeout(15000),
        });

        if (res.ok && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buf = "";

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split(/\r?\n/);
            buf = lines.pop() ?? "";
            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith("data:")) continue;
              const payloadStr = trimmed.slice(5).trim();
              if (!payloadStr || payloadStr === "[DONE]") continue;
              try {
                const parsed = JSON.parse(payloadStr) as {
                  choices?: Array<{ delta?: { content?: string } }>;
                };
                const delta = parsed.choices?.[0]?.delta?.content;
                if (typeof delta === "string" && delta.length > 0) {
                  usedLlm = true;
                  streamedChars += delta.length;
                  yield sanitizeText(delta);
                }
              } catch {
                // Ignore partial SSE JSON fragments
              }
            }
          }
        }
      } catch {
        // Fall back to deterministic live MCP text below
      }

      if (streamedChars === 0) {
        yield sanitizeText(deterministic.text);
      }
    }

    await thread.post(responseStream());

    const reply = deterministicReply as AgentReply | null;
    if (reply && reply.actions.length > 0) {
      const vaultLabel =
        ctx.activeVaultId === "usdc"
          ? "vUSDC"
          : ctx.activeVaultId === "eur"
            ? "vEUR"
            : "vXLM";
      await thread.post(
        Card({
          title: "Next Actions",
          children: [
            Fields([
              Field({ label: "Mode", value: usedLlm ? "AI + MCP" : "Live MCP" }),
              Field({ label: "Active Vault", value: vaultLabel }),
            ]),
            Actions(
              reply.actions.slice(0, 3).map((act, idx) =>
                Button({
                  id: `ui:${idx}`,
                  label: act.label,
                  style: idx === 0 ? "primary" : "default",
                  value: JSON.stringify(act),
                })
              )
            ),
          ],
        })
      );
    }
  });

  bot.onAction(["ui:0", "ui:1", "ui:2"], async (event) => {
    await event.thread?.post("Action dispatched to Vane Vault UI.");
  });

  return bot;
}

const vaneBot = createVaneBot();

export async function handleVaneChatRequest(
  req: Request,
  env: Record<string, string | undefined>,
  waitUntilFn?: (task: Promise<unknown>) => void
): Promise<Response> {
  const activeVaultId = normalizeVaultId(req.headers.get("x-vane-vault"));
  const walletAddr = (req.headers.get("x-vane-wallet") || "").trim();
  const sessionId = normalizeSessionId(req.headers.get("x-vane-session"));

  return requestCtxStorage.run(
    { activeVaultId, walletAddr, sessionId, env },
    async () =>
      vaneBot.webhooks.web(
        req,
        waitUntilFn ? { waitUntil: waitUntilFn } : undefined
      )
  );
}
