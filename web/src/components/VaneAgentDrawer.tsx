import { useMemo, useRef, useState } from "react";
import { AssistantRuntimeProvider } from "@assistant-ui/react";
import {
  AssistantChatTransport,
  useChatRuntime,
} from "@assistant-ui/react-ai-sdk";
import type { WebUIMessage } from "@chat-adapter/web/react";
import type { AgentAction, AgentClientSnapshot } from "../lib/agentAssist";
import type { VaultId } from "../lib/config";
import {
  deleteAgentThread,
  loadAgentThreads,
  makeAgentSessionId,
  upsertAgentThread,
  type StoredAgentThread,
} from "../lib/agentHistory";
import { VaneThread } from "./assistant-ui/VaneThread";

interface VaneAgentDrawerProps {
  open: boolean;
  onClose: () => void;
  activeVaultId: VaultId;
  walletAddr: string;
  clientSnapshot: AgentClientSnapshot;
  onExecuteAction: (action: AgentAction) => void;
}

function encodeContextHeader(snapshot: AgentClientSnapshot): string {
  try {
    const json = JSON.stringify(snapshot);
    return btoa(unescape(encodeURIComponent(json)));
  } catch {
    return "";
  }
}

interface VaneAgentSessionProps {
  threadId: string;
  initialMessages: WebUIMessage[];
  activeVaultId: VaultId;
  walletAddr: string;
  clientSnapshot: AgentClientSnapshot;
  threads: StoredAgentThread[];
  onThreadsUpdated: (next: StoredAgentThread[]) => void;
  onSelectThread: (id: string) => void;
  onNewThread: () => void;
  onDeleteThread: (id: string) => void;
  onClose: () => void;
  onExecuteAction: (action: AgentAction) => void;
}

function VaneAgentSession({
  threadId,
  initialMessages,
  activeVaultId,
  walletAddr,
  clientSnapshot,
  threads,
  onThreadsUpdated,
  onSelectThread,
  onNewThread,
  onDeleteThread,
  onClose,
  onExecuteAction,
}: VaneAgentSessionProps) {
  const vaultRef = useRef(activeVaultId);
  const walletRef = useRef(walletAddr);
  const sessionRef = useRef(threadId);
  const snapshotRef = useRef(clientSnapshot);
  vaultRef.current = activeVaultId;
  walletRef.current = walletAddr;
  sessionRef.current = threadId;
  snapshotRef.current = clientSnapshot;

  const transport = useMemo(
    () =>
      new AssistantChatTransport<WebUIMessage>({
        api: "/api/chat",
        headers: () => ({
          "x-vane-vault": vaultRef.current,
          "x-vane-wallet": walletRef.current,
          "x-vane-session": sessionRef.current,
          "x-vane-context": encodeContextHeader(snapshotRef.current),
        }),
      }),
    []
  );

  const runtime = useChatRuntime<WebUIMessage>({
    id: threadId,
    messages: initialMessages,
    transport,
    onFinish: ({ messages }) => {
      const updated = upsertAgentThread(threadId, messages);
      onThreadsUpdated(updated);
    },
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <VaneThread
        threads={threads}
        activeThreadId={threadId}
        onSelectThread={onSelectThread}
        onNewThread={onNewThread}
        onDeleteThread={onDeleteThread}
        onClose={onClose}
        onExecuteAction={onExecuteAction}
      />
    </AssistantRuntimeProvider>
  );
}

export function VaneAgentDrawer({
  open,
  onClose,
  activeVaultId,
  walletAddr,
  clientSnapshot,
  onExecuteAction,
}: VaneAgentDrawerProps) {
  const [threads, setThreads] = useState<StoredAgentThread[]>(() => loadAgentThreads());
  const [activeThreadId, setActiveThreadId] = useState<string>(() => makeAgentSessionId());

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? null,
    [threads, activeThreadId]
  );

  if (!open) return null;

  return (
    <aside
      role="dialog"
      aria-label="Vane Agent Assistant"
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[420px] flex-col border-l border-[var(--border)] bg-[var(--bg)] shadow-2xl"
    >
      <VaneAgentSession
        key={activeThreadId}
        threadId={activeThreadId}
        initialMessages={activeThread?.messages ?? []}
        activeVaultId={activeVaultId}
        walletAddr={walletAddr}
        clientSnapshot={clientSnapshot}
        threads={threads}
        onThreadsUpdated={setThreads}
        onSelectThread={(id) => setActiveThreadId(id)}
        onNewThread={() => setActiveThreadId(makeAgentSessionId())}
        onDeleteThread={(id) => {
          const updated = deleteAgentThread(id);
          setThreads(updated);
          if (id === activeThreadId) {
            setActiveThreadId(makeAgentSessionId());
          }
        }}
        onClose={onClose}
        onExecuteAction={onExecuteAction}
      />
    </aside>
  );
}
