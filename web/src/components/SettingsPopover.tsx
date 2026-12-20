import { useEffect, useRef, useState } from "react";
import { Settings } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Switch } from "@/components/motion/switch";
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

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, scale: 0.97, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.99, y: -2 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            style={{ transformOrigin: "top right" }}
            className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xl"
          >
            <div className="border-b border-[var(--border)] pb-2.5 text-xs font-semibold text-[var(--fg)]">
              Display Preferences
            </div>

            <div className="mt-3 space-y-3">
              <div className="flex w-full items-center justify-between gap-3 text-left">
                <div>
                  <div className="text-xs font-medium text-[var(--fg)]">Compact numbers</div>
                  <div className="text-[11px] text-[var(--muted)]">
                    Format large amounts as $3.50K
                  </div>
                </div>
                <Switch
                  checked={compactNumbers}
                  onCheckedChange={onToggleCompactNumbers}
                  ariaLabel="Toggle compact numbers"
                />
              </div>

              <div className="flex w-full items-center justify-between gap-3 text-left">
                <div>
                  <div className="text-xs font-medium text-[var(--fg)]">Hide balances</div>
                  <div className="text-[11px] text-[var(--muted)]">
                    Mask wallet amounts; hover to reveal
                  </div>
                </div>
                <Switch
                  checked={hideBalances}
                  onCheckedChange={onToggleHideBalances}
                  ariaLabel="Toggle hide balances"
                />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
