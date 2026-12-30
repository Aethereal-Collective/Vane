import { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { motion } from "motion/react";
import { Skeleton } from "skullet/react";
import { NumberTicker } from "@/components/motion/number-ticker";
import { SPRING_SWAP } from "@/lib/ease";
import { VAULTS, type VaultRegistryEntry } from "../lib/config";
import { formatApy, formatVaultAmount, shortVenueName, type VenueRiskInput } from "../lib/risk";
import { Badge } from "./ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

interface WalletPnlPanelProps {
  activeVault?: VaultRegistryEntry;
  walletAddr: string;
  userShares: number;
  pendingRedeem: number;
  sharePrice: number;
  highWaterMark: number;
  blendedApyBps: number;
  venues?: VenueRiskInput[];
  costBasisUsd?: number | null;
  historyPoints?: { ts: number; day: string; price: number; hwm: number }[] | null;
  historyDays?: number;
  onSelectHistoryDays?: (days: number) => void;
  onConnect?: () => void;
  userLoading?: boolean;
  historyLoading?: boolean;
  hideBalances?: boolean;
}

export function WalletPnlPanel({
  activeVault = VAULTS.xlm,
  walletAddr,
  userShares,
  pendingRedeem,
  sharePrice,
  highWaterMark,
  blendedApyBps,
  venues = [],
  costBasisUsd,
  historyPoints,
  historyDays = 30,
  onSelectHistoryDays,
  onConnect,
  userLoading = false,
  historyLoading = false,
  hideBalances = false,
}: WalletPnlPanelProps) {
  const totalUserSharesRaw = userShares + pendingRedeem;
  const hasLivePosition = Boolean(walletAddr && totalUserSharesRaw > 0);

  const currentValueRaw = hasLivePosition ? totalUserSharesRaw * sharePrice : 0;
  const principalRaw = hasLivePosition
    ? costBasisUsd != null && costBasisUsd > 0
      ? costBasisUsd * 10_000_000
      : totalUserSharesRaw
    : 0;

  const costKnown = !hasLivePosition || (costBasisUsd != null && costBasisUsd > 0);
  const netProfitRaw = currentValueRaw - principalRaw;
  const pnlPct = principalRaw > 0 ? (netProfitRaw / principalRaw) * 100 : 0;
  const apyDec = blendedApyBps / 10_000;
  const projected30dRaw = currentValueRaw * (apyDec * (30 / 365));
  const projected1yRaw = currentValueRaw * apyDec;

  const hasRealHistory = Boolean(historyPoints && historyPoints.length >= 2);
  const [benchmarkId, setBenchmarkId] = useState<string>("idle");

  const benchmarkOptions = [
    { id: "none", label: "None", apyBps: 0 },
    { id: "idle", label: `Idle ${activeVault.assetSymbol} (0%)`, apyBps: 0 },
    ...venues
      .filter((v) => v.status === "Active" && v.apyBps > 0)
      .map((v) => ({
        id: v.id,
        label: `${shortVenueName(v.name)} (${(v.apyBps / 100).toFixed(2)}%)`,
        apyBps: v.apyBps,
      })),
  ];

  const selectedBenchmark =
    benchmarkOptions.find((b) => b.id === benchmarkId) ?? benchmarkOptions[1];
  const spreadBps = blendedApyBps - selectedBenchmark.apyBps;

  const chartData =
    hasRealHistory && historyPoints
      ? historyPoints.map((pt) => {
          const basePrice = historyPoints[0].price;
          const years = Math.max(0, pt.ts - historyPoints[0].ts) / (365 * 86_400);
          const benchPrice =
            benchmarkId === "idle"
              ? basePrice
              : basePrice * (1 + (selectedBenchmark.apyBps / 10_000) * years);
          return {
            ...pt,
            benchmark: Number(benchPrice.toFixed(6)),
          };
        })
      : [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div>
            <CardTitle className="text-base">Wallet Position &amp; Net P&amp;L</CardTitle>
            <div className="mt-0.5 text-xs text-[var(--fg-body)]">
              {!walletAddr
                ? `Connect a Stellar wallet to view your on-chain principal, ${activeVault.shareSymbol} balance, and net P&L.`
                : hasLivePosition
                  ? costBasisUsd != null && costBasisUsd > 0
                    ? `On-chain cost basis vs live ${activeVault.shareSymbol} redemption value (${walletAddr.slice(0, 6)}...${walletAddr.slice(-4)}).`
                    : `Your deposit amount could not be read, so profit is not shown (${walletAddr.slice(0, 6)}...${walletAddr.slice(-4)}).`
                  : `No active ${activeVault.shareSymbol} position on ${walletAddr.slice(0, 6)}...${walletAddr.slice(-4)} yet. Deposit ${activeVault.assetSymbol} on the right to start earning.`}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!walletAddr && onConnect && (
              <button
                type="button"
                onClick={onConnect}
                className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
              >
                Connect Wallet
              </button>
            )}
            {walletAddr && (
              <Skeleton loading={Boolean(userLoading)}>
                <Badge variant={hasLivePosition ? "positive" : "outline"} className="font-mono text-xs">
                  {userLoading
                    ? "Live Position"
                    : hasLivePosition
                      ? "Live Position"
                      : "Connected · No Deposit"}
                </Badge>
              </Skeleton>
            )}
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {(() => {
            const fmtAsset = (raw: number) =>
              formatVaultAmount(raw, {
                unitPrefix: activeVault.unitPrefix,
                assetSymbol: activeVault.assetSymbol,
              });
            return (
              <Skeleton loading={Boolean(walletAddr && userLoading)}>
                <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border)] font-mono tabular-nums sm:grid-cols-4 sm:divide-y-0">
                  <div className="p-4" title={walletAddr && hideBalances ? fmtAsset(principalRaw) : undefined}>
                    <div className="text-[11px] text-[var(--muted)]">Deposited Principal</div>
                    <div className="mt-1 text-lg font-semibold text-[var(--fg)]">
                      {!costKnown ? "--" : walletAddr && hideBalances ? "••••••" : fmtAsset(principalRaw)}
                    </div>
                  </div>
                  <div className="p-4" title={walletAddr && hideBalances ? fmtAsset(currentValueRaw) : undefined}>
                    <div className="text-[11px] text-[var(--muted)]">Current Value</div>
                    <div className="mt-1 text-lg font-semibold text-[var(--fg)]">
                      {walletAddr && hideBalances ? "••••••" : fmtAsset(currentValueRaw)}
                    </div>
                  </div>
                  <div className="p-4" title={walletAddr && hideBalances ? fmtAsset(netProfitRaw) : undefined}>
                    <div className="text-[11px] text-[var(--muted)]">Net Profit</div>
                    <div
                      className={`mt-1 text-lg font-semibold ${
                        netProfitRaw >= 0 ? "text-[var(--positive)]" : "text-[var(--danger)]"
                      }`}
                    >
                      {!costKnown
                        ? "--"
                        : walletAddr && hideBalances
                        ? "••••••"
                        : `${netProfitRaw >= 0 ? "+" : ""}${fmtAsset(netProfitRaw)}`}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                      {costKnown ? `${pnlPct >= 0 ? "+" : ""}${pnlPct.toFixed(2)}%` : "--"}
                    </div>
                  </div>
                  <div className="p-4" title={walletAddr && hideBalances ? fmtAsset(projected30dRaw) : undefined}>
                    <div className="text-[11px] text-[var(--muted)]">Est. 30d / 1y Yield</div>
                    <div className="mt-1 text-lg font-semibold text-[var(--accent)]">
                      {walletAddr && hideBalances ? "••••••" : `+${fmtAsset(projected30dRaw)}`}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                      {walletAddr && hideBalances
                        ? formatApy(blendedApyBps)
                        : `+${fmtAsset(projected1yRaw)} / yr (${formatApy(blendedApyBps)})`}
                    </div>
                  </div>
                </div>
              </Skeleton>
            );
          })()}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div>
            <CardTitle className="text-sm">On-Chain {activeVault.shareSymbol} Share Price</CardTitle>
            <div className="mt-0.5 font-mono text-xs text-[var(--muted)]">
              Live NAV: {activeVault.unitPrefix}
              {sharePrice.toFixed(6)}
              {activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`} · HWM: {activeVault.unitPrefix}
              {highWaterMark.toFixed(6)}
              {activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onSelectHistoryDays && (
              <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5 font-mono text-[11px]">
                {(
                  [
                    { label: "7D", days: 7 },
                    { label: "30D", days: 30 },
                    { label: "90D", days: 90 },
                    { label: "ALL", days: 0 },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => onSelectHistoryDays(opt.days)}
                    className={`relative rounded-md px-2 py-0.5 transition-colors ${
                      historyDays === opt.days
                        ? "font-semibold text-[var(--fg)]"
                        : "text-[var(--muted)] hover:text-[var(--fg)]"
                    }`}
                  >
                    {historyDays === opt.days && (
                      <motion.span
                        layoutId="pnl-history-days-pill"
                        transition={SPRING_SWAP}
                        className="absolute inset-0 rounded-md bg-[var(--surface)] shadow-xs"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                ))}
              </div>
            )}
            <Badge variant="outline" className="font-mono text-xs">
              SEP-41 Accrual
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {historyLoading && !hasRealHistory ? (
            <Skeleton loading={true}>
              <div className="space-y-3">
                <div className="h-6 w-64 rounded" />
                <div className="h-[220px] w-full rounded-xl" />
              </div>
            </Skeleton>
          ) : hasRealHistory && historyPoints ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                  <span className="text-[var(--muted)]">Compare to:</span>
                  {benchmarkOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setBenchmarkId(opt.id)}
                      className={`rounded-md border px-2 py-0.5 transition-colors ${
                        benchmarkId === opt.id
                          ? "border-[var(--accent)] bg-[var(--surface-subtle)] font-semibold text-[var(--fg)]"
                          : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {benchmarkId !== "none" && (
                  <span
                    className={`font-mono text-[11px] font-semibold ${
                      spreadBps >= 0 ? "text-[var(--positive)]" : "text-[var(--muted)]"
                    }`}
                  >
                    Vane vs {selectedBenchmark.label.split(" (")[0]}:{" "}
                    {spreadBps >= 0 ? "+" : ""}
                    {(spreadBps / 100).toFixed(2)}% APY
                  </span>
                )}
              </div>

              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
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
                      tickFormatter={(v: number) =>
                        activeVault.unitPrefix
                          ? `${activeVault.unitPrefix}${v.toFixed(4)}`
                          : `${v.toFixed(4)} ${activeVault.assetSymbol}`
                      }
                      tick={{ fontSize: 11, fill: "var(--muted)" }}
                      axisLine={false}
                      tickLine={false}
                      width={activeVault.unitPrefix ? 68 : 86}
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
                      formatter={(value: unknown, name: unknown) => [
                        activeVault.unitPrefix
                          ? `${activeVault.unitPrefix}${Number(value).toFixed(5)}`
                          : `${Number(value).toFixed(5)} ${activeVault.assetSymbol}`,
                        name === "hwm"
                          ? "High-Water Mark"
                          : name === "benchmark"
                            ? selectedBenchmark.label
                            : `${activeVault.shareSymbol} Price`,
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
                    {benchmarkId !== "none" && (
                      <Area
                        type="monotone"
                        dataKey="benchmark"
                        stroke="#60A5FA"
                        strokeWidth={1.5}
                        strokeDasharray="3 3"
                        fill="none"
                        isAnimationActive={false}
                      />
                    )}
                    <Area
                      type="monotone"
                      dataKey="price"
                      stroke="#E4F222"
                      strokeWidth={2}
                      fill="url(#vaneShareFill)"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 divide-x divide-[var(--border)] rounded-lg border border-[var(--border)] font-mono tabular-nums">
              <div className="p-3.5">
                <div className="text-[11px] text-[var(--muted)]">Live Share Price</div>
                <div className="mt-1 text-base font-semibold text-[var(--fg)]">
                  <NumberTicker value={sharePrice} decimals={6} suffix={` ${activeVault.assetSymbol}`} startOnView={false} />
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] text-[var(--muted)]">High-Water Mark</div>
                <div className="mt-1 text-base font-semibold text-[var(--fg)]">
                  <NumberTicker value={highWaterMark} decimals={6} suffix={` ${activeVault.assetSymbol}`} startOnView={false} />
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] text-[var(--muted)]">Blended est. APY</div>
                <div className="mt-1 text-base font-semibold text-[var(--accent)]">
                  <NumberTicker value={blendedApyBps / 100} decimals={2} suffix="%" startOnView={false} />
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
