import { useMemo, useRef, useState } from "react";
import { AssistantRuntimeProvider } from "@assistant-ui/react";
import {
  AssistantChatTransport,
  useChatRuntime,
} from "@assistant-ui/react-ai-sdk";
import type { WebUIMessage } from "@chat-adapter/web/react";
import type { AgentAction } from "../lib/agentAssist";
import type { VaultId } from "../lib/config";
import { VaneThread } from "./assistant-ui/VaneThread";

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
  const [sessionId, setSessionId] = useState<string>(() => makeSessionId());
  const vaultRef = useRef(activeVaultId);
  const walletRef = useRef(walletAddr);
  const sessionRef = useRef(sessionId);
  vaultRef.current = activeVaultId;
  walletRef.current = walletAddr;
  sessionRef.current = sessionId;

  const transport = useMemo(
    () =>
      new AssistantChatTransport<WebUIMessage>({
        api: "/api/chat",
        headers: () => ({
          "x-vane-vault": vaultRef.current,
          "x-vane-wallet": walletRef.current,
          "x-vane-session": sessionRef.current,
        }),
      }),
    []
  );

  const runtime = useChatRuntime<WebUIMessage>({
    id: sessionId,
    transport,
  });

  if (!open) return null;

  return (
    <aside
      role="dialog"
      aria-label="Vane Agent Assistant"
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[420px] flex-col border-l border-[var(--border)] bg-[var(--bg)] shadow-2xl"
    >
      <AssistantRuntimeProvider runtime={runtime}>
        <VaneThread
          onClose={onClose}
          onResetSession={() => setSessionId(makeSessionId())}
          onExecuteAction={onExecuteAction}
        />
      </AssistantRuntimeProvider>
    </aside>
  );
}
