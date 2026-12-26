import { useMemo } from "react";
import { motion } from "motion/react";
import { Skeleton } from "skullet/react";
import { NumberTicker } from "@/components/motion/number-ticker";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Input } from "./ui/input";
import { ScrollArea, ScrollBar } from "./ui/scroll-area";
import { Slider } from "./ui/slider";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";
import { VAULTS, type VaultRegistryEntry } from "../lib/config";
import {
  computeWaterFillingAllocation,
  evaluateVenueRisk,
  formatApy,
  formatCompactUsd,
  formatVaultAmount,
  type VenueRiskInput,
} from "../lib/risk";
import type { LiveVaultState } from "../lib/stellar";
import { ProtocolLogo, getVenueLogoPath } from "./ProtocolLogo";

interface AllocationMethodologyProps {
  activeVault?: VaultRegistryEntry;
  vault: LiveVaultState | null;
  venues: VenueRiskInput[];
  simAmount: number;
  simAmountStr?: string;
  onSimAmountChange?: (v: string) => void;
  projectedAnnualUsd?: number;
  projectedMonthlyUsd?: number;
}

export function AllocationMethodology({
  activeVault = VAULTS.usdc,
  vault,
  venues,
  simAmount,
  simAmountStr,
  onSimAmountChange,
  projectedAnnualUsd,
  projectedMonthlyUsd,
}: AllocationMethodologyProps) {
  const totalAssets = vault?.totalAssets || 1;
  const idleAssets = vault?.idleAssets || 0;

  const waterFill = useMemo(() => {
    const result = computeWaterFillingAllocation(
      venues,
      simAmount,
      vault?.idleBufferBps ?? 1000
    );
    const ordered = [...result.entries].sort(
      (a, b) => a.supplyQueueRank - b.supplyQueueRank
    );
    return { ...result, ordered };
  }, [venues, simAmount, vault?.idleBufferBps]);

  const tierBuckets = useMemo(() => {
    const defs = [
      { tier: 1, label: "Tier A Core" },
      { tier: 2, label: "Tier B RWA & LP" },
      { tier: 3, label: "Tier C Satellite" },
    ] as const;

    const list: Array<{ label: string; pct: number; usd: number }> = [];
    if (onSimAmountChange) {
      for (const d of defs) {
        const group = waterFill.entries.filter((e) => e.venue.riskTier === d.tier);
        if (group.length === 0) continue;
        const sumAmount = group.reduce((acc, e) => acc + e.allocatedUsd, 0);
        const sumPct = group.reduce((acc, e) => acc + e.allocatedPct, 0);
        list.push({
          label: d.label,
          pct: sumPct,
          usd: Math.round(sumAmount * 10_000_000),
        });
      }
      list.push({
        label: "Idle Buffer",
        pct: waterFill.idlePct,
        usd: Math.round(waterFill.idleUsd * 10_000_000),
      });
      return list;
    }

    for (const d of defs) {
      const group = venues.filter((v) => v.riskTier === d.tier);
      if (group.length === 0) continue;
      const sum = group.reduce((acc, v) => acc + v.realAssets, 0);
      list.push({
        label: d.label,
        pct: (sum / totalAssets) * 100,
        usd: sum,
      });
    }
    list.push({
      label: "Idle Buffer",
      pct: (idleAssets / totalAssets) * 100,
      usd: idleAssets,
    });
    return list;
  }, [venues, totalAssets, idleAssets, onSimAmountChange, waterFill]);

  const bucketGridCols =
    tierBuckets.length <= 2
      ? "sm:grid-cols-2"
      : tierBuckets.length === 3
        ? "sm:grid-cols-3"
        : "sm:grid-cols-4";

  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
        <CardTitle className="text-lg">
          Where your deposit goes
        </CardTitle>
        <Badge variant="outline" className="font-mono text-[11px]">
          Automatic cap-aware split
        </Badge>
      </CardHeader>

      <CardContent className="p-0">
        {/* Interactive Deposit Simulator Control Bar */}
        {onSimAmountChange && (
          <div className="grid grid-cols-1 items-center gap-6 border-b border-[var(--border)] bg-[var(--bg-2)]/60 px-5 py-4 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
                <span>Simulated Deposit ({activeVault.assetSymbol})</span>
                <div className="flex gap-1.5">
                  {[
                    { label: `${activeVault.unitPrefix}1K`, value: 1000 },
                    { label: `${activeVault.unitPrefix}10K`, value: 10000 },
                    { label: `${activeVault.unitPrefix}100K`, value: 100000 },
                    { label: `${activeVault.unitPrefix}500K`, value: 500000 },
                  ].map((p) => (
                    <motion.div key={p.value} whileTap={{ scale: 0.94 }}>
                      <Button
                        type="button"
                        size="sm"
                        variant={
                          Number(simAmountStr ?? simAmount) === p.value
                            ? "accent"
                            : "secondary"
                        }
                        onClick={() => onSimAmountChange(String(p.value))}
                        className="h-6 px-2 font-mono text-xs"
                      >
                        {p.label}
                      </Button>
                    </motion.div>
                  ))}
                </div>
              </div>

              <div className="mt-2.5 flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="relative flex items-center sm:w-52 shrink-0">
                  {activeVault.unitPrefix && (
                    <span className="pointer-events-none absolute left-3 font-mono text-sm font-semibold text-[var(--muted)]">
                      {activeVault.unitPrefix}
                    </span>
                  )}
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label={`Simulated deposit amount in ${activeVault.assetSymbol}`}
                    value={simAmountStr ?? String(simAmount)}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/,/g, ".").replace(/[^0-9.]/g, "");
                      const [head, ...rest] = cleaned.split(".");
                      onSimAmountChange(rest.length > 0 ? `${head}.${rest.join("")}` : head);
                    }}
                    className={`h-9 ${activeVault.unitPrefix ? "pl-6" : "pl-3"} pr-14 font-mono text-base`}
                  />
                  <span className="pointer-events-none absolute right-3 font-mono text-[11px] font-medium text-[var(--muted)]">
                    {activeVault.assetSymbol}
                  </span>
                </div>

                <div className="flex-1 px-1">
                  <Slider
                    aria-label="Deposit amount slider"
                    min={1000}
                    max={500000}
                    step={1000}
                    value={[Math.min(500000, Math.max(1000, simAmount))]}
                    onValueChange={([v]) => onSimAmountChange(String(v))}
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 lg:col-span-5">
              <div>
                <div className="text-[11px] text-[var(--muted)]">Projected Annual Yield</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-[var(--accent)] tabular-nums">
                  <Skeleton loading={venues.length === 0}>
                    {venues.length === 0 ? (
                      <span>+$653.00</span>
                    ) : (
                      <NumberTicker
                        value={projectedAnnualUsd ?? 0}
                        decimals={2}
                        prefix={activeVault.unitPrefix ? `+${activeVault.unitPrefix}` : "+"}
                        suffix={activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`}
                        locale="en-US"
                        startOnView={false}
                      />
                    )}
                  </Skeleton>
                </div>
              </div>
              <div className="border-l border-[var(--border)] pl-4">
                <div className="text-[11px] text-[var(--muted)]">Estimated Monthly</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-[var(--fg)] tabular-nums">
                  <Skeleton loading={venues.length === 0}>
                    {venues.length === 0 ? (
                      <span>+$54.42</span>
                    ) : (
                      <NumberTicker
                        value={projectedMonthlyUsd ?? 0}
                        decimals={2}
                        prefix={activeVault.unitPrefix ? `+${activeVault.unitPrefix}` : "+"}
                        suffix={activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`}
                        locale="en-US"
                        startOnView={false}
                      />
                    )}
                  </Skeleton>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Dynamic Risk Budget Summary Strip */}
        <div
          className={`grid grid-cols-2 divide-y divide-[var(--border)] border-b border-[var(--border)] ${
            venues.length === 0 ? "sm:grid-cols-3" : bucketGridCols
          } sm:divide-x sm:divide-y-0`}
        >
          {venues.length === 0
            ? [0, 1, 2].map((i) => (
                <div key={i} className="px-4 py-3">
                  <Skeleton loading={true}>
                    <div>
                      <div className="text-[11px] text-[var(--muted)]">Tier A Core Venues</div>
                      <div className="mt-0.5 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                        <span className="text-sm font-semibold">45.0%</span>
                        <span className="text-xs">$1,200.00</span>
                      </div>
                    </div>
                  </Skeleton>
                </div>
              ))
            : tierBuckets.map((b) => (
                <div key={b.label} className="px-4 py-3">
                  <div className="text-[11px] text-[var(--muted)]">{b.label}</div>
                  <div className="mt-0.5 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                    <span className="text-sm font-semibold text-[var(--fg)]">
                      {b.pct.toFixed(1)}%
                    </span>
                    <span className="text-xs text-[var(--muted)]">
                      {formatVaultAmount(b.usd, {
                        unitPrefix: activeVault.unitPrefix,
                        assetSymbol: activeVault.assetSymbol,
                      })}
                    </span>
                  </div>
                </div>
              ))}
        </div>

        <ScrollArea className="w-full min-h-[260px]">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-3">Queue</TableHead>
                <TableHead className="px-3">Protocol</TableHead>
                <TableHead className="px-3">Pool TVL</TableHead>
                <TableHead className="px-3">Tier-Adj -&gt; Marginal</TableHead>
                <TableHead className="px-3">On-Chain / Cap</TableHead>
                <TableHead className="px-3 text-right">
                  Water-Fill (
                  {formatVaultAmount(Math.round(simAmount * 10_000_000), {
                    unitPrefix: activeVault.unitPrefix,
                    assetSymbol: activeVault.assetSymbol,
                    compact: true,
                  })}
                  )
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {waterFill.ordered.length === 0 ? (
                [0, 1, 2, 3].map((idx) => (
                  <TableRow key={idx}>
                    <TableCell colSpan={6} className="px-4 py-3">
                      <Skeleton loading={true}>
                        <div className="flex items-center justify-between gap-4 font-mono text-xs">
                          <span>#0{idx + 1}</span>
                          <span>Soroswap Liquidity Pool</span>
                          <span>$125,000</span>
                          <span>6.85% APY</span>
                          <span>35% / 45%</span>
                          <span>$3,500.00</span>
                        </div>
                      </Skeleton>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                waterFill.ordered.map((entry) => {
                const v = entry.venue;
                const risk = evaluateVenueRisk(v);
                const livePct = (v.realAssets / totalAssets) * 100;
                const capPct = v.maxAllocationBps / 100;
                const badgeVariant =
                  risk.tierLabel === "TIER A"
                    ? "positive"
                    : risk.tierLabel === "TIER B"
                      ? "warning"
                      : "danger";

                return (
                  <TableRow key={v.id}>
                    <TableCell className="px-3 py-2.5 font-mono text-xs whitespace-nowrap">
                      <span className="font-semibold text-[var(--fg)]">
                        #{entry.supplyQueueRank}
                      </span>
                      <span className="ml-1.5 text-[var(--muted)]">
                        Exit #{entry.withdrawQueueRank}
                      </span>
                    </TableCell>

                    <TableCell className="px-3 py-2.5">
                      <div className="flex items-center gap-2 whitespace-nowrap">
                        <ProtocolLogo
                          src={getVenueLogoPath(v.name)}
                          alt={v.name}
                          size={18}
                        />
                        <span className="text-xs font-semibold text-[var(--fg)]">
                          {v.name}
                        </span>
                        <Badge variant={badgeVariant}>{`Tier ${risk.tierLabel.slice(-1)}`}</Badge>
                        {v.status !== "Active" && (
                          <Badge variant="danger">{v.status}</Badge>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="px-3 py-2.5 font-mono text-xs text-[var(--fg)] tabular-nums whitespace-nowrap">
                      {entry.poolTvlUsd !== null ? formatCompactUsd(entry.poolTvlUsd) : "Unindexed"}
                    </TableCell>

                    <TableCell className="px-3 py-2.5 font-mono text-xs tabular-nums whitespace-nowrap">
                      <span className="text-[var(--muted)]">
                        {formatApy(entry.baseRiskAdjApyBps)}
                      </span>
                      <span className="mx-1 text-[var(--muted)]">-&gt;</span>
                      <span className="font-semibold text-[var(--accent)]">
                        {formatApy(entry.marginalApyBps)}
                      </span>
                    </TableCell>

                    <TableCell className="px-3 py-2.5 font-mono text-xs tabular-nums whitespace-nowrap">
                      <span className="font-semibold text-[var(--fg)]">
                        {livePct.toFixed(1)}%
                      </span>
                      <span className="text-[var(--muted)]">
                        {" "}
                        / {capPct.toFixed(0)}%
                      </span>
                      {capPct > 0 && livePct > capPct + 0.05 && (
                        <Badge
                          variant="warning"
                          className="ml-1.5 text-[10px]"
                          title="Allocation drifted above cap from yield accrual; rebalance eligible"
                        >
                          Drift &gt; cap
                        </Badge>
                      )}
                    </TableCell>

                    <TableCell className="px-3 py-2.5 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-2">
                        {entry.capHit && (
                          <Badge variant="outline" className="text-[10px]">
                            At Cap
                          </Badge>
                        )}
                        <div className="hidden h-1.5 w-12 overflow-hidden rounded-xs bg-[var(--surface-subtle)] xl:block">
                          <div
                            className="h-full bg-[var(--accent)] transition-[width] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]"
                            style={{ width: `${Math.min(100, entry.allocatedPct * 3.5)}%` }}
                          />
                        </div>
                        <span className="font-semibold text-[var(--fg)]">
                          {formatVaultAmount(Math.round(entry.allocatedUsd * 10_000_000), {
                            unitPrefix: activeVault.unitPrefix,
                            assetSymbol: activeVault.assetSymbol,
                          })}
                        </span>
                        <span className="text-[var(--muted)] w-11 text-right">
                          {entry.allocatedPct.toFixed(1)}%
                        </span>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
              )}
            </TableBody>
          </Table>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      </CardContent>
    </Card>
  );
}
