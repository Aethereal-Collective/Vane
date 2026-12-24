import { useState } from "react";
import { ArrowRight } from "lucide-react";
import type { VenueRiskInput } from "../lib/risk";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

interface TimeMachineCalculatorProps {
  blendedApyBps: number;
  venues: VenueRiskInput[];
  onDepositAmount: (amount: string) => void;
}

const PRESETS = [
  { label: "$1K", value: 1000 },
  { label: "$10K", value: 10000 },
  { label: "$50K", value: 50000 },
  { label: "$100K", value: 100000 },
  { label: "$250K", value: 250000 },
];

const WINDOWS = [
  { label: "7D", days: 7 },
  { label: "30D", days: 30 },
  { label: "60D", days: 60 },
  { label: "90D", days: 90 },
];

export function TimeMachineCalculator({
  blendedApyBps,
  venues,
  onDepositAmount,
}: TimeMachineCalculatorProps) {
  const [amountText, setAmountText] = useState<string>("10000");
  const [days, setDays] = useState<number>(90);

  const amount = Math.max(0, Number(amountText) || 0);
  const apyDec = Math.max(0, blendedApyBps) / 10_000;
  const earnedUsd = amount * apyDec * (days / 365);
  const weeklyOpportunityCost = amount * apyDec * (7 / 365);
  const isolatedCount = venues.filter((v) => v.status !== "Active").length;

  const formattedAmount = amount.toLocaleString("en-US", { maximumFractionDigits: 0 });
  const fmtDollar = (val: number) =>
    val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
        <div>
          <CardTitle className="text-base">Yield Time Machine</CardTitle>
          <p className="mt-0.5 text-xs text-[var(--fg-body)]">
            Compare holding idle assets against routing into Vane at the current{" "}
            {(blendedApyBps / 100).toFixed(2)}% net APY.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs">
          {WINDOWS.map((w) => (
            <button
              key={w.days}
              type="button"
              onClick={() => setDays(w.days)}
              className={`rounded-lg border px-2.5 py-1 transition-colors ${
                days === w.days
                  ? "border-[var(--accent)] bg-[var(--surface-subtle)] font-semibold text-[var(--fg)]"
                  : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]"
              }`}
            >
              {w.label}
            </button>
          ))}
        </div>
      </CardHeader>

      <CardContent className="grid gap-6 p-5 lg:grid-cols-12 lg:items-center">
        <div className="space-y-3 lg:col-span-6">
          <label
            htmlFor="time-machine-amount"
            className="block text-xs font-medium text-[var(--fg-body)]"
          >
            Simulated deposit (USDC)
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[160px]">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-[var(--muted)]">
                $
              </span>
              <input
                id="time-machine-amount"
                type="number"
                min={0}
                value={amountText}
                onChange={(e) => setAmountText(e.target.value.replace(/-/g, ""))}
                className="h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] pl-7 pr-3 font-mono text-sm font-semibold text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-1.5 font-mono text-xs">
              {PRESETS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setAmountText(String(p.value))}
                  className={`rounded-lg border px-2.5 py-2 transition-colors ${
                    amount === p.value
                      ? "border-[var(--accent)] bg-[var(--accent)] font-semibold text-[var(--accent-fg)]"
                      : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--fg)]"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          {isolatedCount > 0 && (
            <p className="text-xs text-[var(--muted)]">
              {isolatedCount} high-utilization pool automatically isolated at 0% cap while active venues remained liquid.
            </p>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:col-span-6">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 font-mono tabular-nums">
            <div className="text-[11px] text-[var(--muted)]">
              If deposited {days}d ago in Vane
            </div>
            <div className="mt-1 text-xl font-semibold text-[var(--positive)]">
              +${fmtDollar(earnedUsd)}
            </div>
            <div className="mt-1 text-[11px] text-[var(--muted)]">
              vs $0.00 holding idle assets
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 font-mono tabular-nums">
            <div>
              <div className="text-[11px] text-[var(--muted)]">Weekly opportunity cost</div>
              <div className="mt-1 text-lg font-semibold text-[var(--fg)]">
                +${fmtDollar(weeklyOpportunityCost)} / wk
              </div>
            </div>
            <Button
              type="button"
              onClick={() => onDepositAmount(String(amount > 0 ? amount : 10000))}
              className="mt-3 w-full"
            >
              Deposit ${formattedAmount}
              <ArrowRight className="ml-1.5 h-4 w-4" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
