import { useEffect, useRef, useState } from "react";
import { Settings } from "lucide-react";
import { Button } from "./ui/button";

interface SettingsPopoverProps {
  hideBalances: boolean;
  onToggleHideBalances: () => void;
  compactNumbers: boolean;
  onToggleCompactNumbers: () => void;
}

export function SettingsPopover({
  hideBalances,
  onToggleHideBalances,
  compactNumbers,
  onToggleCompactNumbers,
}: SettingsPopoverProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label="Display settings"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
        className="rounded-lg"
      >
        <Settings className="h-4 w-4" />
      </Button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xl"
        >
          <div className="border-b border-[var(--border)] pb-2.5 text-xs font-semibold text-[var(--fg)]">
            Display Preferences
          </div>

          <div className="mt-3 space-y-3">
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={compactNumbers}
              onClick={onToggleCompactNumbers}
              className="flex w-full items-center justify-between gap-3 text-left"
            >
              <div>
                <div className="text-xs font-medium text-[var(--fg)]">Compact numbers</div>
                <div className="text-[11px] text-[var(--muted)]">
                  Format large amounts as $3.50K
                </div>
              </div>
              <span
                className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  compactNumbers
                    ? "border-[var(--accent)] bg-[var(--accent)] justify-end"
                    : "border-[var(--border)] bg-[var(--bg)] justify-start"
                } p-0.5`}
              >
                <span
                  className={`h-3.5 w-3.5 rounded-full transition-colors ${
                    compactNumbers ? "bg-[var(--accent-fg)]" : "bg-[var(--muted)]"
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={hideBalances}
              onClick={onToggleHideBalances}
              className="flex w-full items-center justify-between gap-3 text-left"
            >
              <div>
                <div className="text-xs font-medium text-[var(--fg)]">Hide balances</div>
                <div className="text-[11px] text-[var(--muted)]">
                  Mask wallet amounts; hover to reveal
                </div>
              </div>
              <span
                className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  hideBalances
                    ? "border-[var(--accent)] bg-[var(--accent)] justify-end"
                    : "border-[var(--border)] bg-[var(--bg)] justify-start"
                } p-0.5`}
              >
                <span
                  className={`h-3.5 w-3.5 rounded-full transition-colors ${
                    hideBalances ? "bg-[var(--accent-fg)]" : "bg-[var(--muted)]"
                  }`}
                />
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
