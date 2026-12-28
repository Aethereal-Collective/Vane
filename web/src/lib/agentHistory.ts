import type { WebUIMessage } from "@chat-adapter/web/react";

export const AGENT_HISTORY_STORAGE_KEY = "vane-agent-threads-v1";
export const MAX_AGENT_THREADS = 25;

export interface StoredAgentThread {
  id: string;
  title: string;
  updatedAt: number;
  messages: WebUIMessage[];
}

export function makeAgentSessionId(): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `ses_vane_${rand}`;
}

export function deriveThreadTitle(messages: WebUIMessage[]): string {
  for (const m of messages) {
    if (m.role !== "user") continue;
    const txt = (m.parts || [])
      .filter((p): p is Extract<typeof p, { type: "text" }> => p.type === "text")
      .map((p) => p.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (txt) {
      return txt.length > 46 ? `${txt.slice(0, 43)}...` : txt;
    }
  }
  return "New conversation";
}

function safeStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return null;
}

export function loadAgentThreads(): StoredAgentThread[] {
  const storage = safeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(AGENT_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is StoredAgentThread =>
          Boolean(item) &&
          typeof item.id === "string" &&
          typeof item.title === "string" &&
          typeof item.updatedAt === "number" &&
          Array.isArray(item.messages) &&
          item.messages.length > 0
      )
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_AGENT_THREADS);
  } catch {
    return [];
  }
}

function saveAgentThreads(threads: StoredAgentThread[]): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.setItem(
      AGENT_HISTORY_STORAGE_KEY,
      JSON.stringify(threads.slice(0, MAX_AGENT_THREADS))
    );
  } catch {
    // Ignore quota errors
  }
}

export function upsertAgentThread(
  id: string,
  messages: WebUIMessage[]
): StoredAgentThread[] {
  const cleanMsgs = (messages || []).filter((m) => m && Array.isArray(m.parts));
  const current = loadAgentThreads();
  if (cleanMsgs.length === 0) return current;

  const entry: StoredAgentThread = {
    id,
    title: deriveThreadTitle(cleanMsgs),
    updatedAt: Date.now(),
    messages: cleanMsgs,
  };
  const next = [entry, ...current.filter((t) => t.id !== id)]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_AGENT_THREADS);
  saveAgentThreads(next);
  return next;
}

export function deleteAgentThread(id: string): StoredAgentThread[] {
  const next = loadAgentThreads().filter((t) => t.id !== id);
  saveAgentThreads(next);
  return next;
}

export function formatRelativeTime(ts: number, now = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}
