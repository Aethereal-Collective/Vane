import { useEffect, useRef, useState } from "react";
import { useChat, type WebUIMessage } from "@chat-adapter/web/react";
import { Bot, RotateCcw, Send, Square, X } from "lucide-react";
import { AGENT_STARTER_PROMPTS, type AgentAction } from "../lib/agentAssist";
import type { VaultId } from "../lib/config";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { ScrollArea } from "./ui/scroll-area";
import {
  ChatCardView,
  ChatMarkdown,
  ChatSuggestions,
  ChatTaskRow,
} from "./chat/ChatSdkElements";

interface VaneAgentDrawerProps {
  open: boolean;
  onClose: () => void;
  activeVaultId: VaultId;
  walletAddr: string;
  onExecuteAction: (action: AgentAction) => void;
}

function makeSessionId(): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `ses_vane_${rand}`;
}

export function VaneAgentDrawer({
  open,
  onClose,
  activeVaultId,
  walletAddr,
  onExecuteAction,
}: VaneAgentDrawerProps) {
  const [input, setInput] = useState("");
  const [sessionId, setSessionId] = useState<string>(() => makeSessionId());
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const { messages, setMessages, sendMessage, status, stop, error } =
    useChat<WebUIMessage>({
      api: "/api/chat",
      threadId: sessionId,
    });

  const busy = status === "submitted" || status === "streaming";

  const hasAiMode = messages.some((m) =>
    m.parts.some(
      (p) =>
        p.type === "data-card" &&
        p.data.children.some(
          (c) =>
            c.type === "fields" &&
            c.children.some((f) => f.label === "Mode" && f.value === "AI + MCP")
        )
    )
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, status]);

  if (!open) return null;

  async function submitPrompt(promptText: string) {
    const clean = promptText.trim();
    if (!clean || busy) return;
    setInput("");
    await sendMessage(
      { text: clean },
      {
        headers: {
          "x-vane-vault": activeVaultId,
          "x-vane-wallet": walletAddr,
          "x-vane-session": sessionId,
        },
      }
    );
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
            {hasAiMode ? "AI + MCP" : "Chat SDK"}
          </Badge>
        </div>
        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Reset Vane Agent conversation"
              disabled={busy}
              onClick={() => {
                setMessages([]);
                setSessionId(makeSessionId());
              }}
              className="h-8 w-8"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </Button>
          )}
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
      </div>

      <ScrollArea className="flex-1 px-4 py-4">
        <div className="space-y-4">
          <div className="space-y-2.5">
            <div className="max-w-[92%] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--fg-body)]">
              Ask me to compare live vault yields, quote a cross-asset Zap, preview a
              deposit or withdrawal, or run a live Protocol 30 safety check.
            </div>
            {messages.length === 0 && (
              <ChatSuggestions
                suggestions={AGENT_STARTER_PROMPTS}
                onSelect={(s) => void submitPrompt(s)}
                disabled={busy}
              />
            )}
          </div>

          {messages.map((m) => {
            if (m.role === "user") {
              const userText = m.parts
                .filter((p): p is Extract<typeof p, { type: "text" }> => p.type === "text")
                .map((p) => p.text)
                .join("\n");
              return (
                <div key={m.id} className="flex flex-col items-end">
                  <div className="max-w-[92%] rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--fg)]">
                    {userText}
                  </div>
                </div>
              );
            }

            return (
              <div key={m.id} className="flex flex-col items-start space-y-2">
                {m.parts.map((part, idx) => {
                  if (part.type === "data-task") {
                    return <div key={`${m.id}-task-${part.id}-${idx}`} className="w-full"><ChatTaskRow data={part.data} /></div>;
                  }
                  if (part.type === "text" && part.text.trim()) {
                    return (
                      <div
                        key={`${m.id}-text-${idx}`}
                        className="max-w-[94%] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5"
                      >
                        <ChatMarkdown text={part.text} />
                      </div>
                    );
                  }
                  if (part.type === "data-card") {
                    return (
                      <ChatCardView
                        key={`${m.id}-card-${part.id}-${idx}`}
                        card={part.data}
                        onAction={onExecuteAction}
                        disabled={busy}
                      />
                    );
                  }
                  return null;
                })}
              </div>
            );
          })}

          {busy && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 font-mono text-xs text-[var(--muted)]">
              Streaming live Soroban MCP response...
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-[var(--danger)]/40 bg-[var(--surface)] px-3.5 py-2.5 text-xs text-[var(--danger)]">
              Could not reach Vane Chat endpoint ({error.message}). Try again shortly.
            </div>
          )}

          <div ref={bottomRef} />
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
        {busy ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => stop()}
            aria-label="Stop Vane Agent stream"
            className="h-9 px-3"
          >
            <Square className="h-3.5 w-3.5" />
          </Button>
        ) : (
          <Button
            type="submit"
            size="sm"
            variant="accent"
            disabled={!input.trim()}
            aria-label="Send message to Vane Agent"
            className="h-9 px-3"
          >
            <Send className="h-3.5 w-3.5" />
          </Button>
        )}
      </form>
    </aside>
  );
}
