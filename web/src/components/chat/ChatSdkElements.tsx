import type { WebCardData, WebTaskData } from "@chat-adapter/web";
import { Check, AlertCircle, Loader2, ArrowRight, Terminal } from "lucide-react";
import type { AgentAction } from "../../lib/agentAssist";
import { Button } from "../ui/button";

function renderInlineMarkdown(line: string) {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold text-[var(--fg)]">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      return (
        <code
          key={i}
          className="rounded bg-[var(--bg-2)] px-1 py-0.5 font-mono text-[11px] text-[var(--fg)]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <span key={i}>{tok}</span>;
  });
}

export function ChatMarkdown({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  const blocks: Array<
    | { kind: "p"; lines: string[] }
    | { kind: "ul"; items: string[] }
    | { kind: "table"; headers: string[]; rows: string[][] }
  > = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i++;
      continue;
    }

    // Markdown table
    if (
      line.startsWith("|") &&
      i + 1 < lines.length &&
      /^\|?[\s:-]+\|/.test(lines[i + 1].trim())
    ) {
      const splitRow = (r: string) =>
        r
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());
      const headers = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(splitRow(lines[i].trim()));
        i++;
      }
      blocks.push({ kind: "table", headers, rows });
      continue;
    }

    // Bullet list
    if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ""));
        i++;
      }
      blocks.push({ kind: "ul", items });
      continue;
    }

    // Paragraph
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("|") &&
      !/^[-*]\s+/.test(lines[i].trim())
    ) {
      pLines.push(lines[i].trim());
      i++;
    }
    blocks.push({ kind: "p", lines: pLines });
  }

  return (
    <div className="space-y-2 text-xs leading-relaxed text-[var(--fg-body)]">
      {blocks.map((b, idx) => {
        if (b.kind === "table") {
          return (
            <div
              key={idx}
              className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--bg-2)]"
            >
              <table className="w-full border-collapse text-left text-[11px]">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--muted)]">
                    {b.headers.map((h, hi) => (
                      <th key={hi} className="px-2.5 py-1.5 font-medium">
                        {renderInlineMarkdown(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {b.rows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, ci) => (
                        <td key={ci} className="px-2.5 py-1.5 font-mono text-[var(--fg)]">
                          {renderInlineMarkdown(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (b.kind === "ul") {
          return (
            <ul key={idx} className="list-disc space-y-1 pl-4">
              {b.items.map((item, ii) => (
                <li key={ii}>{renderInlineMarkdown(item)}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={idx} className="whitespace-pre-wrap">
            {renderInlineMarkdown(b.lines.join(" "))}
          </p>
        );
      })}
    </div>
  );
}

export function ChatTaskRow({ data }: { data: WebTaskData }) {
  const isPending = data.status === "pending" || data.status === "in_progress";
  const isError = data.status === "error";

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg border border-[var(--border)] bg-[var(--bg-2)] px-2.5 py-1.5 font-mono text-[10px]">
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
      {data.output ? (
        <span className="text-[var(--muted)]">{data.output}</span>
      ) : (
        <span className="text-[var(--muted)]">{isPending ? "running" : data.status}</span>
      )}
    </div>
  );
}

export function ChatCardView({
  card,
  onAction,
  disabled = false,
}: {
  card: WebCardData;
  onAction: (action: AgentAction) => void;
  disabled?: boolean;
}) {
  return (
    <div className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      {card.title && (
        <div className="text-xs font-semibold text-[var(--fg)]">{card.title}</div>
      )}
      {card.subtitle && (
        <div className="mt-0.5 text-[11px] text-[var(--muted)]">{card.subtitle}</div>
      )}
      <div className="mt-2 space-y-2">
        {card.children.map((child, idx) => {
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
                      disabled={disabled || item.disabled}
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
}

export function ChatSuggestions({
  suggestions,
  onSelect,
  disabled = false,
}: {
  suggestions: readonly string[];
  onSelect: (text: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {suggestions.map((s) => (
        <button
          key={s}
          type="button"
          disabled={disabled}
          onClick={() => onSelect(s)}
          className="rounded-lg border border-[var(--border)] bg-[var(--bg-2)] px-2.5 py-1 text-[11px] text-[var(--fg-body)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg)] disabled:opacity-50"
        >
          {s}
        </button>
      ))}
    </div>
  );
}
