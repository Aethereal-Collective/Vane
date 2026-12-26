import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { VAULT_META } from "../lib/config";
import type { LiveVaultState } from "../lib/stellar";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

export interface HwmPoint {
  day: string;
  price: number;
  hwm: number;
}

interface AnimatedHwmChartProps {
  vault?: LiveVaultState | null;
  sharePriceRatio?: number;
  hwmRatio?: number;
  totalFeesMinted?: number;
  historyPoints?: HwmPoint[] | null;
  unitPrefix?: string;
  assetSymbol?: string;
  shareSymbol?: string;
}

export function AnimatedHwmChart({
  vault,
  sharePriceRatio: propSharePriceRatio,
  hwmRatio: propHwmRatio,
  totalFeesMinted: propTotalFeesMinted,
  historyPoints,
  unitPrefix = "$",
  assetSymbol = "",
  shareSymbol = VAULT_META.shareSymbol,
}: AnimatedHwmChartProps) {
  const sharePriceRatio =
    propSharePriceRatio ?? (vault && vault.sharePrice > 0 ? vault.sharePrice / 10_000_000 : 1);
  const hwmRatio =
    propHwmRatio ?? (vault && vault.highWaterMark > 0 ? vault.highWaterMark / 10_000_000 : 1);
  const totalFeesMinted = propTotalFeesMinted ?? vault?.totalFeesMinted ?? 0;
  const spread = sharePriceRatio - hwmRatio;
  const spreadPct = hwmRatio > 0 ? (spread / hwmRatio) * 100 : 0;
  const aboveHwm = spread > 0.00005;
  const fmtRate = (v: number, dec = 4) =>
    unitPrefix ? `${unitPrefix}${v.toFixed(dec)}` : `${v.toFixed(dec)}${assetSymbol ? ` ${assetSymbol}` : ""}`;
  const rawSeries =
    historyPoints && historyPoints.length > 0
      ? historyPoints
      : [
          { day: "Inception", price: 1.0, hwm: 1.0 },
          {
            day: "Live",
            price: Number(sharePriceRatio.toFixed(5)),
            hwm: Number(hwmRatio.toFixed(5)),
          },
        ];
  const chartData =
    rawSeries.length === 1
      ? [{ ...rawSeries[0], day: "Prev" }, rawSeries[0]]
      : rawSeries;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
        <div>
          <CardTitle className="text-base">Share Price vs. High-Water Mark</CardTitle>
          <div className="mt-0.5 text-xs text-[var(--fg-body)]">
            Performance fees accrue only on net new highs above HWM.
          </div>
        </div>
        <span
          className={`font-mono text-xs font-semibold ${
            aboveHwm ? "text-[var(--accent)]" : "text-[var(--positive)]"
          }`}
        >
          {aboveHwm ? "Accruing Fee" : "0% Fee Zone"}
        </span>
      </CardHeader>

      <CardContent className="p-0">
        <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border)] border-b border-[var(--border)] font-mono tabular-nums">
          <div className="p-4">
            <div className="text-[11px] text-[var(--muted)]">Share Price</div>
            <div className="mt-1 text-lg font-semibold text-[var(--fg)]">
              {fmtRate(sharePriceRatio, 4)}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-[var(--muted)]">High-Water Mark</div>
            <div className="mt-1 text-lg font-semibold text-[var(--fg)]">
              {fmtRate(hwmRatio, 4)}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-[var(--muted)]">Spread vs. HWM</div>
            <div
              className={`mt-1 text-sm font-semibold ${
                aboveHwm ? "text-[var(--accent)]" : "text-[var(--fg-body)]"
              }`}
            >
              {spreadPct >= 0 ? "+" : ""}
              {spreadPct.toFixed(3)}%
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-[var(--muted)]">Fees Minted</div>
            <div className="mt-1 text-sm font-semibold text-[var(--fg)]">
              {(totalFeesMinted / 10_000_000).toFixed(2)} {shareSymbol}
            </div>
          </div>
        </div>

        <div className="h-[190px] w-full px-3 pt-4 pb-2">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 6, right: 20, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="vanePriceGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#E4F222" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#E4F222" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="day"
                tick={{ fill: "var(--muted)", fontSize: 10, fontFamily: "JetBrains Mono, monospace" }}
                axisLine={false}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis
                domain={["auto", "auto"]}
                tick={{ fill: "var(--muted)", fontSize: 10, fontFamily: "JetBrains Mono, monospace" }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v: number) => unitPrefix ? `${unitPrefix}${v.toFixed(3)}` : v.toFixed(3)}
                width={56}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "var(--surface)",
                  color: "var(--fg)",
                  border: "1px solid var(--border-strong)",
                  borderRadius: "10px",
                  fontSize: "11px",
                  fontFamily: "JetBrains Mono, monospace",
                  boxShadow: "0 10px 30px rgba(0, 0, 0, 0.35)",
                }}
                formatter={(val: unknown, name: unknown) => [
                  fmtRate(Number(val), 5),
                  name === "price" ? "Share Price" : "HWM",
                ]}
              />
              <Area
                type="monotone"
                dataKey="hwm"
                stroke="#8F8A83"
                strokeWidth={1.5}
                strokeDasharray="4 4"
                fill="none"
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="price"
                stroke="#E4F222"
                strokeWidth={2}
                fill="url(#vanePriceGrad)"
                isAnimationActive={true}
                animationDuration={400}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
