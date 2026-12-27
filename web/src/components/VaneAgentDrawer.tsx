import { useRef, useState } from "react";
import { ArrowRight, Bot, Send, Terminal, X } from "lucide-react";
import {
  AGENT_STARTER_PROMPTS,
  queryVaneAgentAssist,
  type AgentAction,
  type AgentToolTrace,
} from "../lib/agentAssist";
import type { VaultId } from "../lib/config";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { ScrollArea } from "./ui/scroll-area";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  toolTraces?: AgentToolTrace[];
  actions?: AgentAction[];
  suggestions?: string[];
}

interface VaneAgentDrawerProps {
  open: boolean;
  onClose: () => void;
  activeVaultId: VaultId;
  walletAddr: string;
  onExecuteAction: (action: AgentAction) => void;
}

export function VaneAgentDrawer({
  open,
  onClose,
  activeVaultId,
  walletAddr,
  onExecuteAction,
}: VaneAgentDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Ask me to compare live vault yields, quote a cross-asset Zap, preview a deposit or withdrawal, or run a live Protocol 30 safety check.",
      suggestions: [...AGENT_STARTER_PROMPTS],
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [agentMode, setAgentMode] = useState<"live-mcp" | "ai-mcp">("live-mcp");
  const sessionIdRef = useRef<string>(
    `ses_vane_${
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
        : Math.random().toString(36).slice(2, 14)
    }`
  );

  if (!open) return null;

  async function submitPrompt(promptText: string) {
    const clean = promptText.trim();
    if (!clean || busy) return;

    const history = messages
      .filter((m) => m.id !== "welcome")
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: clean,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setBusy(true);

    try {
      const reply = await queryVaneAgentAssist(clean, {
        activeVaultId,
        walletAddr,
        sessionId: sessionIdRef.current,
        history,
      });
      if (reply.mode === "llm+mcp") {
        setAgentMode("ai-mcp");
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: reply.text,
          toolTraces: reply.toolTraces,
          actions: reply.actions,
          suggestions: reply.suggestions,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          text: `Could not reach live MCP endpoint (${err instanceof Error ? err.message : "network error"}). Try again shortly.`,
          suggestions: [...AGENT_STARTER_PROMPTS],
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside
      role="dialog"
      aria-label="Vane Agent Assistant"
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[420px] flex-col border-l border-[var(--border)] bg-[var(--bg)] shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-[var(--accent)]" />
          <span className="text-sm font-semibold text-[var(--fg)]">Vane Agent</span>
          <Badge variant="outline" className="font-mono text-[10px]">
            {agentMode === "ai-mcp" ? "AI + MCP" : "Live MCP"}
          </Badge>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Close Vane Agent"
          onClick={onClose}
          className="h-8 w-8"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <ScrollArea className="flex-1 px-4 py-4">
        <div className="space-y-4">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-[92%] rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                  m.role === "user"
                    ? "border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--fg)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--fg-body)]"
                }`}
              >
                {m.text}
              </div>

              {m.toolTraces && m.toolTraces.length > 0 && (
                <div className="mt-2 w-full space-y-1">
                  {m.toolTraces.map((tr, idx) => (
                    <div
                      key={`${tr.tool}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-2)] px-2.5 py-1.5 font-mono text-[10px]"
                    >
                      <span className="flex items-center gap-1.5 truncate text-[var(--fg)]">
                        <Terminal className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                        <span className="truncate">{tr.tool}</span>
                      </span>
                      <span className="shrink-0 text-[var(--muted)]">
                        {tr.summary} · {tr.latencyMs}ms
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {m.actions && m.actions.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {m.actions.map((act) => (
                    <Button
                      key={act.label}
                      type="button"
                      size="sm"
                      variant="accent"
                      onClick={() => onExecuteAction(act)}
                      className="h-7 gap-1 px-2.5 font-mono text-[11px]"
                    >
                      {act.label}
                      <ArrowRight className="h-3 w-3" />
                    </Button>
                  ))}
                </div>
              )}

              {m.suggestions && m.suggestions.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {m.suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={busy}
                      onClick={() => void submitPrompt(s)}
                      className="rounded-lg border border-[var(--border)] bg-[var(--bg-2)] px-2.5 py-1 text-[11px] text-[var(--fg-body)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg)] disabled:opacity-50"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}

          {busy && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 font-mono text-xs text-[var(--muted)]">
              Querying live Soroban MCP tools...
            </div>
          )}
        </div>
      </ScrollArea>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitPrompt(input);
        }}
        className="flex items-center gap-2 border-t border-[var(--border)] p-3"
      >
        <Input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about APY, Zap quote, or safety..."
          aria-label="Ask Vane Agent"
          disabled={busy}
          className="h-9 flex-1 rounded-lg border-[var(--border)] bg-[var(--surface)] px-3 text-xs"
        />
        <Button
          type="submit"
          size="sm"
          variant="accent"
          disabled={busy || !input.trim()}
          aria-label="Send message to Vane Agent"
          className="h-9 px-3"
        >
          <Send className="h-3.5 w-3.5" />
        </Button>
      </form>
    </aside>
  );
}
