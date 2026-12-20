import { useEffect, useState } from "react";
import { Cookie, ShieldAlert, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { LegalDocId } from "./LegalPortal";
import { Button } from "./ui/button";

export const LEGAL_VERSION = "2026-12-v1";
export const TERMS_STORAGE_KEY = "vane-terms-accepted-v1";
export const COOKIE_STORAGE_KEY = "vane-cookie-consent-v1";

interface CookieConsentBarProps {
  visible: boolean;
  onAcceptAll: () => void;
  onEssentialOnly: () => void;
  onOpenPrivacy: () => void;
}

export function CookieConsentBar({
  visible,
  onAcceptAll,
  onEssentialOnly,
  onOpenPrivacy,
}: CookieConsentBarProps) {
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          role="region"
          aria-label="Cookie consent"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          className="fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-[960px] rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-lg sm:p-5"
        >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)]">
            <Cookie className="h-4 w-4 text-[var(--fg)]" />
          </div>
          <div className="space-y-1 text-xs leading-relaxed text-[var(--fg-body)]">
            <div className="text-sm font-semibold text-[var(--fg)]">
              Browser Storage &amp; Cookies
            </div>
            <p>
              Vane uses essential local storage to remember your theme, Terms acceptance, and wallet session
              preferences.{" "}
              <button
                type="button"
                onClick={onOpenPrivacy}
                className="font-medium text-[var(--fg)] underline underline-offset-4 hover:text-[var(--accent)]"
              >
                Privacy &amp; Cookies Policy
              </button>
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button variant="outline" size="sm" onClick={onEssentialOnly}>
            Essential Only
          </Button>
          <Button variant="accent" size="sm" onClick={onAcceptAll}>
            Accept All
          </Button>
        </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface TermsAcceptanceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAccept: () => void;
  onOpenLegalDoc: (doc: LegalDocId) => void;
}

export function TermsAcceptanceModal({
  open,
  onOpenChange,
  onAccept,
  onOpenLegalDoc,
}: TermsAcceptanceModalProps) {
  const [checkedTerms, setCheckedTerms] = useState(false);
  const [checkedRisk, setCheckedRisk] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const canProceed = checkedTerms && checkedRisk;

  const handleConfirm = () => {
    if (!canProceed) return;
    onAccept();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vane-terms-modal-title"
          onClick={() => onOpenChange(false)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-[520px] rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="mb-1 flex items-center gap-2 text-xs font-mono text-[var(--muted)]">
              <ShieldAlert className="h-4 w-4 text-[var(--accent)]" />
              NON-CUSTODIAL PROTOCOL ACCESS · {LEGAL_VERSION}
            </div>
            <h2
              id="vane-terms-modal-title"
              className="text-lg font-semibold tracking-tight text-[var(--fg)]"
            >
              Accept Terms &amp; Risk Disclosure
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--fg-body)]">
              Review and confirm both acknowledgments before accessing Vane Vaults or connecting a Stellar
              wallet.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={() => onOpenChange(false)}
            className="rounded-lg p-1.5 text-[var(--muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--fg)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs leading-relaxed text-[var(--fg-body)]">
            <input
              type="checkbox"
              checked={checkedTerms}
              onChange={(e) => setCheckedTerms(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-[var(--border)] accent-[var(--accent)]"
            />
            <span>
              I have read and agree to the{" "}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenChange(false);
                  onOpenLegalDoc("terms");
                }}
                className="font-semibold text-[var(--fg)] underline underline-offset-4"
              >
                Terms of Use
              </button>
              , confirm Vane is a non-custodial software interface, and represent that I am not in a
              restricted or sanctioned jurisdiction.
            </span>
          </label>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs leading-relaxed text-[var(--fg-body)]">
            <input
              type="checkbox"
              checked={checkedRisk}
              onChange={(e) => setCheckedRisk(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-[var(--border)] accent-[var(--accent)]"
            />
            <span>
              I understand the{" "}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenChange(false);
                  onOpenLegalDoc("risk");
                }}
                className="font-semibold text-[var(--fg)] underline underline-offset-4"
              >
                Risk Disclosure
              </button>
              , including smart contract, adapter insolvency, stablecoin depeg, and liquidity latency risks,
              and accept full responsibility for my on-chain transactions.
            </span>
          </label>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="accent" disabled={!canProceed} onClick={handleConfirm}>
            Accept &amp; Continue
          </Button>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
