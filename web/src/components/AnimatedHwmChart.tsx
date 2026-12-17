import type { LiveVaultState } from "../lib/stellar";
import { formatUsd } from "../lib/risk";
import { Badge } from "./ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

interface AnimatedHwmChartProps {
  vault: LiveVaultState | null;
}

export function AnimatedHwmChart({ vault }: AnimatedHwmChartProps) {
  const sharePrice = vault && vault.sharePrice > 0 ? vault.sharePrice / 10_000_000 : null;
  const hwm = vault && vault.highWaterMark > 0 ? vault.highWaterMark / 10_000_000 : null;
  const feePct = vault ? (vault.performanceFeeBps / 100).toFixed(1) : "10.0";
  const aboveHwm = sharePrice !== null && hwm !== null ? sharePrice > hwm : false;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-[var(--border)] pb-4">
        <CardTitle className="text-lg">High-Water Mark Fees</CardTitle>
        <Badge variant={aboveHwm ? "positive" : "outline"} className="font-mono text-xs">
          {vault ? (aboveHwm ? "Accruing Fee" : "0% Recovery Zone") : "Syncing RPC"}
        </Badge>
      </CardHeader>

      <CardContent className="divide-y divide-[var(--border)] p-0 font-mono tabular-nums">
        <div className="grid grid-cols-2 divide-x divide-[var(--border)]">
          <div className="p-4">
            <div className="text-[11px] text-[var(--muted)]">Live Share Price</div>
            <div className="mt-1 text-xl font-semibold text-[var(--fg)]">
              {sharePrice !== null ? `$${sharePrice.toFixed(6)}` : "--"}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-[var(--muted)]">On-Chain High-Water Mark</div>
            <div className="mt-1 text-xl font-semibold text-[var(--fg)]">
              {hwm !== null ? `$${hwm.toFixed(6)}` : "--"}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 divide-x divide-[var(--border)]">
          <div className="p-4">
            <div className="text-[11px] text-[var(--muted)]">Performance Fee</div>
            <div className="mt-1 text-base font-semibold text-[var(--fg)]">
              {feePct}% above HWM
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-[var(--muted)]">Total Fees Minted</div>
            <div className="mt-1 text-base font-semibold text-[var(--fg)]">
              {vault ? formatUsd(vault.totalFeesMinted) : "--"}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
