import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatApy, formatUsd } from "../lib/risk";
import { Badge } from "./ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

interface WalletPnlPanelProps {
  walletAddr: string;
  userShares: number;
  pendingRedeem: number;
  sharePrice: number;
  highWaterMark: number;
  blendedApyBps: number;
  costBasisUsd?: number | null;
  historyPoints?: { day: string; price: number; hwm: number }[] | null;
  onConnect?: () => void;
  onSwitchWallet?: () => void;
  hideBalances?: boolean;
}

export function WalletPnlPanel({
  walletAddr,
  userShares,
  pendingRedeem,
  sharePrice,
  highWaterMark,
  blendedApyBps,
  costBasisUsd,
  historyPoints,
  onConnect,
  onSwitchWallet,
  hideBalances = false,
}: WalletPnlPanelProps) {
  const [previewSample, setPreviewSample] = useState(false);

  const totalUserSharesRaw = userShares + pendingRedeem;
  const hasLivePosition = Boolean(walletAddr && totalUserSharesRaw > 0);
  const usingSample = !hasLivePosition && previewSample;

  const currentValueRaw = hasLivePosition
    ? totalUserSharesRaw * sharePrice
    : usingSample
      ? 10_000 * 10_000_000 * sharePrice
      : 0;

  const principalRaw = hasLivePosition
    ? costBasisUsd != null && costBasisUsd > 0
      ? costBasisUsd * 10_000_000
      : totalUserSharesRaw
    : usingSample
      ? 10_000 * 10_000_000
      : 0;

  const netProfitRaw = currentValueRaw - principalRaw;
  const pnlPct = principalRaw > 0 ? (netProfitRaw / principalRaw) * 100 : 0;
  const apyDec = blendedApyBps / 10_000;
  const projected30dRaw = currentValueRaw * (apyDec * (30 / 365));
  const projected1yRaw = currentValueRaw * apyDec;

  const trajectory = useMemo(() => {
    if (historyPoints && historyPoints.length >= 2) {
      return historyPoints;
    }
    const dailyRate = apyDec / 365;
    const baseAnchor = sharePrice > 1 ? Math.max(1.0, sharePrice - dailyRate * 30) : 1.0;
    const pts: { day: string; price: number; hwm: number }[] = [];
    for (let d = 0; d <= 30; d += 3) {
      const p = Number((baseAnchor + (sharePrice > 1 ? (sharePrice - baseAnchor) * (d / 30) : d * dailyRate)).toFixed(5));
      pts.push({
        day: d === 0 ? "T-30d" : d === 30 ? "Today" : `D${d}`,
        price: p,
        hwm: Number(Math.max(highWaterMark, p).toFixed(5)),
      });
    }
    return pts;
  }, [apyDec, sharePrice, highWaterMark, historyPoints]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div>
            <CardTitle className="text-base">Wallet Position &amp; Net P&amp;L</CardTitle>
            <div className="mt-0.5 text-xs text-[var(--fg-body)]">
              {!walletAddr
                ? "Connect a Stellar wallet to view your on-chain principal, vUSDC balance, and net P&L."
                : hasLivePosition
                  ? costBasisUsd != null && costBasisUsd > 0
                    ? `On-chain cost basis vs live vUSDC redemption value (${walletAddr.slice(0, 6)}...${walletAddr.slice(-4)}).`
                    : `Estimated principal at $1.0000 par vs live vUSDC redemption value (${walletAddr.slice(0, 6)}...${walletAddr.slice(-4)}).`
                  : `No active vUSDC position on ${walletAddr.slice(0, 6)}...${walletAddr.slice(-4)} yet. Deposit USDC on the right to start earning.`}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!walletAddr && (
              <>
                {onConnect && (
                  <button
                    type="button"
                    onClick={onConnect}
                    className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
                  >
                    Connect Wallet
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewSample((v) => !v)}
                  className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 font-mono text-xs font-medium text-[var(--fg)] transition-colors hover:border-[var(--accent)]"
                >
                  {previewSample ? "Hide Sample" : "Preview $10,000"}
                </button>
              </>
            )}
            {walletAddr && (
              <>
                <Badge variant={hasLivePosition ? "positive" : "outline"} className="font-mono text-xs">
                  {hasLivePosition ? "Live Position" : "Connected · No Deposit"}
                </Badge>
                {onSwitchWallet && (
                  <button
                    type="button"
                    onClick={onSwitchWallet}
                    className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 font-mono text-xs text-[var(--fg-body)] transition-colors hover:border-[var(--accent)] hover:text-[var(--fg)]"
                  >
                    Switch
                  </button>
                )}
              </>
            )}
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border)] font-mono tabular-nums sm:grid-cols-4 sm:divide-y-0">
            <div className="p-4" title={walletAddr && hideBalances ? formatUsd(principalRaw) : undefined}>
              <div className="text-[11px] text-[var(--muted)]">Deposited Principal</div>
              <div className="mt-1 text-lg font-semibold text-[var(--fg)]">
                {walletAddr && hideBalances ? "••••••" : formatUsd(principalRaw)}
              </div>
            </div>
            <div className="p-4" title={walletAddr && hideBalances ? formatUsd(currentValueRaw) : undefined}>
              <div className="text-[11px] text-[var(--muted)]">Current Value</div>
              <div className="mt-1 text-lg font-semibold text-[var(--fg)]">
                {walletAddr && hideBalances ? "••••••" : formatUsd(currentValueRaw)}
              </div>
            </div>
            <div className="p-4" title={walletAddr && hideBalances ? formatUsd(netProfitRaw) : undefined}>
              <div className="text-[11px] text-[var(--muted)]">Net Profit</div>
              <div
                className={`mt-1 text-lg font-semibold ${
                  netProfitRaw >= 0 ? "text-[var(--positive)]" : "text-[var(--danger)]"
                }`}
              >
                {walletAddr && hideBalances
                  ? "••••••"
                  : `${netProfitRaw >= 0 ? "+" : ""}${formatUsd(netProfitRaw)}`}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                {pnlPct >= 0 ? "+" : ""}
                {pnlPct.toFixed(2)}%
              </div>
            </div>
            <div className="p-4" title={walletAddr && hideBalances ? formatUsd(projected30dRaw) : undefined}>
              <div className="text-[11px] text-[var(--muted)]">Est. 30d / 1y Yield</div>
              <div className="mt-1 text-lg font-semibold text-[var(--accent)]">
                {walletAddr && hideBalances ? "••••••" : `+${formatUsd(projected30dRaw)}`}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                {walletAddr && hideBalances
                  ? formatApy(blendedApyBps)
                  : `+${formatUsd(projected1yRaw)} / yr (${formatApy(blendedApyBps)})`}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between border-b border-[var(--border)] pb-3">
          <div>
            <CardTitle className="text-sm">30-Day vUSDC Share Price Trajectory</CardTitle>
            <div className="mt-0.5 font-mono text-xs text-[var(--muted)]">
              Live NAV: ${sharePrice.toFixed(4)} · HWM: ${highWaterMark.toFixed(4)}
            </div>
          </div>
          <Badge variant="outline" className="font-mono text-xs">
            SEP-41 Accrual
          </Badge>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trajectory} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="vaneShareFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#E4F222" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#E4F222" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="day"
                  tick={{ fontSize: 11, fill: "var(--muted)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={["auto", "auto"]}
                  tickFormatter={(v: number) => `$${v.toFixed(4)}`}
                  tick={{ fontSize: 11, fill: "var(--muted)" }}
                  axisLine={false}
                  tickLine={false}
                  width={68}
                />
                <Tooltip
                  wrapperStyle={{ zIndex: 30 }}
                  contentStyle={{
                    backgroundColor: "var(--surface)",
                    color: "var(--fg)",
                    border: "1px solid var(--border-strong)",
                    borderRadius: "10px",
                    fontSize: "12px",
                    fontFamily: "JetBrains Mono, monospace",
                    boxShadow: "0 10px 30px rgba(0, 0, 0, 0.35)",
                  }}
                  itemStyle={{ color: "var(--fg)", fontWeight: 600 }}
                  labelStyle={{ color: "var(--muted)", marginBottom: "2px" }}
                  formatter={(value: unknown) => [`$${Number(value).toFixed(5)}`, "vUSDC Price"]}
                />
                <Area
                  type="monotone"
                  dataKey="price"
                  stroke="#E4F222"
                  strokeWidth={2}
                  fill="url(#vaneShareFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
