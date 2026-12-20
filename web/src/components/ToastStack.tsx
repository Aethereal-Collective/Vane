import { ArrowUpRight, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { StatusIcon, type StatusIconStatus } from "@/components/motion/status-icon";

export interface ToastItem {
  id: string;
  status: Extract<StatusIconStatus, "syncing" | "success" | "warning" | "error">;
  title: string;
  detail?: string;
  txHash?: string;
}

interface ToastStackProps {
  toasts: ToastItem[];
  explorerTxBase: string;
  onDismiss: (id: string) => void;
}

export function ToastStack({
  toasts,
  explorerTxBase,
  onDismiss,
}: ToastStackProps) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-full max-w-[360px] flex-col gap-2 px-4 sm:px-0"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] p-3.5 shadow-xl"
          >
            <div className="mt-0.5 shrink-0">
              <StatusIcon status={toast.status} size={18} decorative />
            </div>

            <div className="min-w-0 flex-1 space-y-1 text-xs">
              <div className="font-semibold text-[var(--fg)]">{toast.title}</div>
              {toast.detail && (
                <div className="break-words leading-relaxed text-[var(--fg-body)]">
                  {toast.detail}
                </div>
              )}
              {toast.txHash && (
                <a
                  href={`${explorerTxBase}${toast.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[var(--accent)] hover:underline"
                >
                  {toast.txHash.slice(0, 6)}...{toast.txHash.slice(-4)}
                  <ArrowUpRight className="h-3 w-3" />
                </a>
              )}
            </div>

            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => onDismiss(toast.id)}
              className="rounded-lg p-1 text-[var(--muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--fg)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
