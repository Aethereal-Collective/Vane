import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { VAULTS, type VaultRegistryEntry } from "../lib/config";
import { formatVaultAmount, type VenueRiskInput } from "../lib/risk";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Input } from "./ui/input";

interface TimeMachineCalculatorProps {
  activeVault?: VaultRegistryEntry;
  blendedApyBps: number;
  venues: VenueRiskInput[];
  onDepositAmount: (amount: string) => void;
}

const PRESETS = [
  { short: "1K", value: 1000 },
  { short: "10K", value: 10000 },
  { short: "50K", value: 50000 },
  { short: "100K", value: 100000 },
  { short: "250K", value: 250000 },
];

const WINDOWS = [
  { label: "7D", days: 7 },
  { label: "30D", days: 30 },
  { label: "60D", days: 60 },
  { label: "90D", days: 90 },
];

export function TimeMachineCalculator({
  activeVault = VAULTS.usdc,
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
  const fmtAsset = (val: number) =>
    formatVaultAmount(Math.round(val * 10_000_000), {
      unitPrefix: activeVault.unitPrefix,
      assetSymbol: activeVault.assetSymbol,
    });

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
        <div>
          <CardTitle className="text-base">Yield estimate</CardTitle>
          <p className="mt-0.5 text-xs text-[var(--fg-body)]">
            Compare holding idle assets against routing into Vane at the current{" "}
            {(blendedApyBps / 100).toFixed(2)}% estimated APY. Not a promise.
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
            Simulated deposit ({activeVault.assetSymbol})
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[160px]">
              {activeVault.unitPrefix && (
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-[var(--muted)]">
                  {activeVault.unitPrefix}
                </span>
              )}
              <Input
                id="time-machine-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                value={amountText}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/,/g, ".").replace(/[^0-9.]/g, "");
                  const [head, ...rest] = cleaned.split(".");
                  setAmountText(rest.length > 0 ? `${head}.${rest.join("")}` : head);
                }}
                className={`h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] ${
                  activeVault.unitPrefix ? "pl-7" : "pl-3"
                } pr-3 font-mono text-sm font-semibold text-[var(--fg)] focus-visible:ring-1 focus-visible:ring-[var(--accent)]`}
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
                  {activeVault.unitPrefix}
                  {p.short}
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
              After {days} days at this rate
            </div>
            <div className="mt-1 text-xl font-semibold text-[var(--positive)]">
              +{fmtAsset(earnedUsd)}
            </div>
            <div className="mt-1 text-[11px] text-[var(--muted)]">
              vs {fmtAsset(0)} holding idle assets
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 font-mono tabular-nums">
            <div>
              <div className="text-[11px] text-[var(--muted)]">Per week at this rate</div>
              <div className="mt-1 text-lg font-semibold text-[var(--fg)]">
                +{fmtAsset(weeklyOpportunityCost)} / wk
              </div>
            </div>
            <Button
              type="button"
              onClick={() => onDepositAmount(String(amount > 0 ? amount : 10000))}
              className="mt-3 w-full"
            >
              Deposit{" "}
              {activeVault.unitPrefix
                ? `${activeVault.unitPrefix}${formattedAmount}`
                : `${formattedAmount} ${activeVault.assetSymbol}`}
              <ArrowRight className="ml-1.5 h-4 w-4" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
