import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Settings } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Switch } from "@/components/motion/switch";
import {
  CURATED_CURRENCIES,
  formatInDisplayCurrency,
} from "../lib/currency";
import { Button } from "./ui/button";

interface SettingsPopoverProps {
  hideBalances: boolean;
  onToggleHideBalances: () => void;
  compactNumbers: boolean;
  onToggleCompactNumbers: () => void;
  currency: string;
  onChangeCurrency: (code: string) => void;
  allCurrencies: string[];
  fxRates: Record<string, number>;
}

const QUICK_CURRENCIES = ["USD", "IDR", "EUR", "GBP", "JPY", "SGD"];

export function SettingsPopover({
  hideBalances,
  onToggleHideBalances,
  compactNumbers,
  onToggleCompactNumbers,
  currency,
  onChangeCurrency,
  allCurrencies,
  fxRates,
}: SettingsPopoverProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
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

  const curatedMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of CURATED_CURRENCIES) m.set(c.code, c.name);
    return m;
  }, []);

  const filteredCurrencies = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = allCurrencies.length > 0 ? allCurrencies : CURATED_CURRENCIES.map((c) => c.code);
    if (!q) return list.slice(0, 28);
    return list
      .filter((code) => {
        const name = curatedMap.get(code) || "";
        return code.toLowerCase().includes(q) || name.toLowerCase().includes(q);
      })
      .slice(0, 32);
  }, [query, allCurrencies, curatedMap]);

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
            className="absolute right-0 z-50 mt-2 w-80 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5 text-xs font-semibold text-[var(--fg)]">
              <span>Display Preferences</span>
              <span className="font-mono text-[11px] text-[var(--accent)]">{currency}</span>
            </div>

            <div className="mt-3 space-y-3.5">
              <div>
                <div className="flex items-center justify-between text-xs font-medium text-[var(--fg)]">
                  <span>Display currency</span>
                  <span className="font-mono text-[10px] text-[var(--muted)]">
                    {currency === "USD"
                      ? `${allCurrencies.length} live`
                      : `1 USD = ${formatInDisplayCurrency(1, { currencyOverride: currency })}`}
                  </span>
                </div>

                <div className="mt-2 grid grid-cols-6 gap-1">
                  {QUICK_CURRENCIES.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => onChangeCurrency(code)}
                      className={`rounded-md border px-1.5 py-1 font-mono text-[10px] font-semibold transition-colors ${
                        currency === code
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--fg)]"
                          : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--fg)]"
                      }`}
                    >
                      {code}
                    </button>
                  ))}
                </div>

                <div className="relative mt-2">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--muted)]" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={`Search ${allCurrencies.length} currencies...`}
                    aria-label="Search display currency"
                    className="h-7 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] pl-7 pr-2 font-mono text-[11px] text-[var(--fg)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>

                <div className="mt-1.5 max-h-32 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--bg)] p-1 space-y-0.5">
                  {filteredCurrencies.map((code) => {
                    const name = curatedMap.get(code);
                    const rate = fxRates[code];
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => onChangeCurrency(code)}
                        className={`flex w-full items-center justify-between rounded px-2 py-1 text-left font-mono text-[11px] transition-colors ${
                          currency === code
                            ? "bg-[var(--accent-soft)] font-semibold text-[var(--fg)]"
                            : "text-[var(--fg-body)] hover:bg-[var(--surface-subtle)]"
                        }`}
                      >
                        <span className="truncate">
                          {code}
                          {name ? (
                            <span className="ml-1.5 font-sans text-[10px] text-[var(--muted)]">
                              {name}
                            </span>
                          ) : null}
                        </span>
                        {rate !== undefined && (
                          <span className="ml-2 shrink-0 text-[10px] text-[var(--muted)]">
                            {rate >= 100 ? rate.toFixed(0) : rate.toFixed(2)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {filteredCurrencies.length === 0 && (
                    <div className="px-2 py-1.5 text-center text-[11px] text-[var(--muted)]">
                      No matching currency
                    </div>
                  )}
                </div>
              </div>

              <div className="flex w-full items-center justify-between gap-3 border-t border-[var(--border)] pt-3 text-left">
                <div>
                  <div className="text-xs font-medium text-[var(--fg)]">Compact numbers</div>
                  <div className="text-[11px] text-[var(--muted)]">
                    Format large amounts as {formatInDisplayCurrency(3500, { compact: true })}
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
