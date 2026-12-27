import { createContext, useContext, type FC } from "react";
import {
  ActionBarPrimitive,
  AuiIf,
  ComposerPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useAui,
  useAuiState,
  type DataMessagePartProps,
} from "@assistant-ui/react";
import type { WebCardData, WebTaskData } from "@chat-adapter/web";
import {
  AlertCircle,
  ArrowDownIcon,
  ArrowRight,
  ArrowUpIcon,
  Bot,
  Check,
  CheckIcon,
  CopyIcon,
  Loader2,
  RefreshCwIcon,
  RotateCcw,
  SquareIcon,
  Terminal,
  X,
} from "lucide-react";
import { AGENT_STARTER_PROMPTS, type AgentAction } from "../../lib/agentAssist";
import { MarkdownText } from "../markdown-text";
import { TooltipIconButton } from "../tooltip-icon-button";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";

const ActionHandlerContext = createContext<(action: AgentAction) => void>(() => {});

const TaskDataPart: FC<DataMessagePartProps<WebTaskData>> = ({ data }) => {
  const isPending = data.status === "pending" || data.status === "in_progress";
  const isError = data.status === "error";

  return (
    <div className="my-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg border border-[var(--border)] bg-[var(--bg-2)] px-2.5 py-1.5 font-mono text-[10px]">
      <span className="flex items-center gap-1.5 text-[var(--fg)]">
        {isPending ? (
          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--accent)]" />
        ) : isError ? (
          <AlertCircle className="h-3 w-3 shrink-0 text-[var(--danger)]" />
        ) : (
          <Check className="h-3 w-3 shrink-0 text-[var(--accent)]" />
        )}
        <Terminal className="h-3 w-3 shrink-0 text-[var(--muted)]" />
        <span className="break-all">{data.title}</span>
      </span>
      <span className="text-[var(--muted)]">
        {data.output ? data.output : isPending ? "running" : data.status}
      </span>
    </div>
  );
};

type CardChildItem =
  | { type: "text"; content: string }
  | { type: "divider" }
  | { type: "fields"; children: Array<{ label: string; value: string }> }
  | {
      type: "actions";
      children: Array<{
        type: string;
        id: string;
        label: string;
        style?: "primary" | "default" | "danger";
        disabled?: boolean;
        value?: string;
      }>;
    };

const CardDataPart: FC<DataMessagePartProps<WebCardData>> = ({ data }) => {
  const onAction = useContext(ActionHandlerContext);
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const children = (Array.isArray(data.children) ? data.children : []) as CardChildItem[];

  return (
    <div className="mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      {data.title && (
        <div className="text-xs font-semibold text-[var(--fg)]">{data.title}</div>
      )}
      {data.subtitle && (
        <div className="mt-0.5 text-[11px] text-[var(--muted)]">{data.subtitle}</div>
      )}
      <div className="mt-2 space-y-2">
        {children.map((child, idx) => {
          if (child.type === "text") {
            return (
              <p key={idx} className="text-xs text-[var(--fg-body)]">
                {child.content}
              </p>
            );
          }
          if (child.type === "divider") {
            return <div key={idx} className="h-px bg-[var(--border)]" />;
          }
          if (child.type === "fields") {
            return (
              <div
                key={idx}
                className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-2)] px-2.5 py-2"
              >
                {child.children.map((field, fi) => (
                  <div key={fi} className="min-w-0">
                    <div className="text-[10px] text-[var(--muted)]">{field.label}</div>
                    <div className="truncate font-mono text-[11px] font-medium text-[var(--fg)]">
                      {field.value}
                    </div>
                  </div>
                ))}
              </div>
            );
          }
          if (child.type === "actions") {
            return (
              <div key={idx} className="flex flex-wrap gap-1.5 pt-0.5">
                {child.children.map((item) => {
                  if (item.type !== "button") return null;
                  return (
                    <Button
                      key={item.id}
                      type="button"
                      size="sm"
                      variant={item.style === "primary" ? "accent" : "outline"}
                      disabled={isRunning || item.disabled}
                      onClick={() => {
                        if (!item.value) return;
                        try {
                          const parsed = JSON.parse(item.value) as AgentAction;
                          onAction(parsed);
                        } catch {
                          // Ignore non-JSON button payload
                        }
                      }}
                      className="h-7 gap-1 px-2.5 font-mono text-[11px]"
                    >
                      {item.label}
                      <ArrowRight className="h-3 w-3" />
                    </Button>
                  );
                })}
              </div>
            );
          }
          return null;
        })}
      </div>
    </div>
  );
};

const UserMessage: FC = () => {
  return (
    <MessagePrimitive.Root
      className="mx-auto flex w-full flex-col items-end px-4 py-2"
      data-role="user"
    >
      <div className="max-w-[88%] rounded-2xl border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3.5 py-2 text-xs leading-relaxed break-words text-[var(--fg)]">
        <MessagePrimitive.Parts />
      </div>
    </MessagePrimitive.Root>
  );
};

const AssistantMessage: FC = () => {
  return (
    <MessagePrimitive.Root
      className="group relative mx-auto w-full px-4 py-2"
      data-role="assistant"
    >
      <div className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-xs leading-relaxed break-words text-[var(--fg-body)]">
        <MessagePrimitive.Parts
          components={{
            Text: MarkdownText,
            data: {
              by_name: {
                task: TaskDataPart as never,
                card: CardDataPart as never,
              },
            },
          }}
        />
        <MessagePrimitive.Error>
          <div className="mt-2 rounded-lg border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-2.5 py-1.5 text-[11px] text-[var(--danger)]">
            Could not complete this response. Try sending your request again.
          </div>
        </MessagePrimitive.Error>
      </div>

      <ActionBarPrimitive.Root
        hideWhenRunning
        autohide="not-last"
        className="mt-1 flex items-center gap-1 text-[var(--muted)]"
      >
        <ActionBarPrimitive.Copy asChild>
          <TooltipIconButton tooltip="Copy">
            <AuiIf condition={(s) => s.message.isCopied}>
              <CheckIcon className="h-3.5 w-3.5" />
            </AuiIf>
            <AuiIf condition={(s) => !s.message.isCopied}>
              <CopyIcon className="h-3.5 w-3.5" />
            </AuiIf>
          </TooltipIconButton>
        </ActionBarPrimitive.Copy>
        <ActionBarPrimitive.Reload asChild>
          <TooltipIconButton tooltip="Regenerate">
            <RefreshCwIcon className="h-3.5 w-3.5" />
          </TooltipIconButton>
        </ActionBarPrimitive.Reload>
      </ActionBarPrimitive.Root>
    </MessagePrimitive.Root>
  );
};

interface VaneThreadProps {
  onClose: () => void;
  onResetSession: () => void;
  onExecuteAction: (action: AgentAction) => void;
}

export const VaneThread: FC<VaneThreadProps> = ({
  onClose,
  onResetSession,
  onExecuteAction,
}) => {
  const aui = useAui();
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const messageCount = useAuiState((s) => s.thread.messages.length);
  const hasAiMode = useAuiState((s) =>
    s.thread.messages.some((m) =>
      m.content.some(
        (p) =>
          p.type === "data" &&
          p.name === "card" &&
          Array.isArray((p.data as WebCardData | undefined)?.children) &&
          (p.data as WebCardData).children.some(
            (c) =>
              c.type === "fields" &&
              c.children.some((f) => f.label === "Mode" && f.value === "AI + MCP")
          )
      )
    )
  );

  return (
    <ActionHandlerContext.Provider value={onExecuteAction}>
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-[var(--accent)]" />
          <span className="text-sm font-semibold text-[var(--fg)]">Vane Agent</span>
          <Badge variant="outline" className="font-mono text-[10px]">
            {hasAiMode ? "AI + MCP" : "Live MCP"}
          </Badge>
        </div>
        <div className="flex items-center gap-1">
          {messageCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Reset Vane Agent conversation"
              disabled={isRunning}
              onClick={() => {
                aui.thread().reset();
                onResetSession();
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

      <ThreadPrimitive.Root
        className="flex min-h-0 flex-1 flex-col bg-[var(--bg)]"
        style={{ ["--thread-max-width" as string]: "100%" }}
      >
        <ThreadPrimitive.Viewport className="relative flex flex-1 flex-col overflow-y-auto scroll-smooth pt-3 pb-2">
          <ThreadPrimitive.Empty>
            <div className="flex flex-1 flex-col justify-between px-4 py-2">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3 text-xs leading-relaxed text-[var(--fg-body)]">
                Ask me to compare live vault yields, quote a cross-asset Zap, preview a
                deposit or withdrawal, or run a live Protocol 30 safety check.
              </div>
              <div className="mt-4 grid grid-cols-1 gap-2">
                {AGENT_STARTER_PROMPTS.map((prompt) => (
                  <ThreadPrimitive.Suggestion key={prompt} prompt={prompt} send asChild>
                    <button
                      type="button"
                      className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-left text-xs font-medium text-[var(--fg)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-2)]"
                    >
                      <span>{prompt}</span>
                      <ArrowRight className="h-3.5 w-3.5 text-[var(--muted)]" />
                    </button>
                  </ThreadPrimitive.Suggestion>
                ))}
              </div>
            </div>
          </ThreadPrimitive.Empty>

          <ThreadPrimitive.Messages
            components={{
              UserMessage,
              AssistantMessage,
            }}
          />

          <ThreadPrimitive.ViewportFooter className="sticky bottom-0 mx-auto mt-auto flex w-full flex-col gap-2 bg-[var(--bg)]/95 px-4 pt-2 pb-3 backdrop-blur-sm">
            <ThreadPrimitive.ScrollToBottom asChild>
              <TooltipIconButton
                tooltip="Scroll to bottom"
                variant="outline"
                className="mx-auto size-7 rounded-full border-[var(--border)] bg-[var(--surface)] disabled:invisible"
              >
                <ArrowDownIcon className="h-3.5 w-3.5" />
              </TooltipIconButton>
            </ThreadPrimitive.ScrollToBottom>

            <ComposerPrimitive.Root className="flex items-end gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5 focus-within:border-[var(--border-strong)]">
              <ComposerPrimitive.Input
                placeholder="Ask about APY, Zap quote, or safety..."
                aria-label="Ask Vane Agent"
                rows={1}
                autoFocus
                className="max-h-28 min-h-8 flex-1 resize-none bg-transparent px-2.5 py-1.5 text-xs text-[var(--fg)] outline-none placeholder:text-[var(--muted)]"
              />
              <AuiIf condition={(s) => !s.thread.isRunning}>
                <ComposerPrimitive.Send asChild>
                  <Button
                    type="submit"
                    size="sm"
                    variant="accent"
                    aria-label="Send message to Vane Agent"
                    className="h-8 w-8 shrink-0 rounded-lg p-0"
                  >
                    <ArrowUpIcon className="h-3.5 w-3.5" />
                  </Button>
                </ComposerPrimitive.Send>
              </AuiIf>
              <AuiIf condition={(s) => s.thread.isRunning}>
                <ComposerPrimitive.Cancel asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label="Stop Vane Agent stream"
                    className="h-8 w-8 shrink-0 rounded-lg p-0"
                  >
                    <SquareIcon className="h-3 w-3 fill-current" />
                  </Button>
                </ComposerPrimitive.Cancel>
              </AuiIf>
            </ComposerPrimitive.Root>
          </ThreadPrimitive.ViewportFooter>
        </ThreadPrimitive.Viewport>
      </ThreadPrimitive.Root>
    </ActionHandlerContext.Provider>
  );
};
