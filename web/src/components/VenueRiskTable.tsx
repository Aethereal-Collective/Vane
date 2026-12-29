import { Fragment, useState } from "react";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { StatusIcon } from "@/components/motion/status-icon";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { ScrollArea, ScrollBar } from "./ui/scroll-area";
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
  computeDynamicCapBps,
  evaluateVenueRisk,
  formatApy,
  formatCompactUsd,
  formatVaultAmount,
  getPoolTvlUsd,
  getVenueYieldSplit,
  hasLiveRate,
  isLpVenue,
  measuredResultPct,
  type VenueRiskInput,
} from "../lib/risk";
import type { LiveVaultState } from "../lib/stellar";
import { ProtocolLogo, getVenueLogoPath } from "./ProtocolLogo";

function RateSource({ venue }: { venue: VenueRiskInput }) {
  const result = measuredResultPct(venue);
  return (
    <>
      <div className="text-[10px] text-[var(--muted)]">
        {hasLiveRate(venue) ? "Live pool rate" : "Curator estimate"}
      </div>
      {result !== null && (
        <div
          className={`text-[10px] ${result < -0.05 ? "font-semibold text-[var(--danger)]" : "text-[var(--muted)]"}`}
          title="Position value now compared with what the vault put in"
        >
          Actual {result >= 0 ? "+" : ""}
          {result.toFixed(2)}%
        </div>
      )}
    </>
  );
}

interface VenueRiskTableProps {
  activeVault?: VaultRegistryEntry;
  vault: LiveVaultState | null;
  venues: VenueRiskInput[];
  explorerContractBase: string;
  compact?: boolean;
}

export function VenueRiskTable({
  activeVault = VAULTS.usdc,
  vault,
  venues,
  explorerContractBase,
  compact = false,
}: VenueRiskTableProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const colSpan = compact ? 5 : 8;

  return (
    <Card className="overflow-hidden">
      {/* Mobile Card List (< 768px) */}
      <div className="divide-y divide-[var(--border)] md:hidden">
        {venues.map((venue) => {
          const risk = evaluateVenueRisk(venue);
          const sharePct =
            vault && vault.totalAssets > 0
              ? (venue.realAssets / vault.totalAssets) * 100
              : 0;
          const dynamicCapBps = computeDynamicCapBps(venue);
          const capPct = dynamicCapBps / 100;
          const isTapered =
            venue.status === "Active" &&
            venue.maxAllocationBps > 0 &&
            dynamicCapBps < venue.maxAllocationBps;
          const utilPct = venue.utilizationBps / 100;
          const isSelected = selectedId === venue.id;
          const tierText = `Tier ${risk.tierLabel.slice(-1)}`;
          const badgeVariant =
            risk.tierLabel === "TIER A"
              ? "positive"
              : risk.tierLabel === "TIER B"
                ? "warning"
                : "danger";
          const hasKink = venue.utilizationBps > 9500;
          const isDriftOverCap = capPct > 0 && sharePct > capPct + 0.5;
          const yieldSplit = getVenueYieldSplit(venue);

          return (
            <div key={venue.id} className="p-4">
              <div
                onClick={() => setSelectedId(isSelected ? null : venue.id)}
                className="flex cursor-pointer items-start justify-between gap-3"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <ProtocolLogo src={getVenueLogoPath(venue.name)} alt={venue.name} size={22} />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-[var(--fg)]">{venue.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <Badge variant={badgeVariant}>{tierText}</Badge>
                      {venue.status !== "Active" && <Badge variant="danger">{venue.status}</Badge>}
                      {hasKink && <Badge variant="warning">Kink &gt;95%</Badge>}
                      {isDriftOverCap && (
                        <Badge
                          variant="warning"
                          title="Above its limit because withdrawals made the vault smaller. It gets no new money."
                        >
                          Over cap
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label={`Inspect risk breakdown for ${venue.name}`}
                  className="h-7 w-7 shrink-0"
                >
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isSelected ? "rotate-180" : ""}`} />
                </Button>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                <div>
                  <div className="text-[10px] text-[var(--muted)]">APY / Adj</div>
                  <div className="font-semibold text-[var(--positive)]">{formatApy(venue.apyBps)}</div>
                  <RateSource venue={venue} />
                </div>
                <div>
                  <div className="text-[10px] text-[var(--muted)]">Alloc / Cap</div>
                  <div className="font-medium text-[var(--fg)]">
                    {formatVaultAmount(venue.realAssets, {
                      unitPrefix: activeVault.unitPrefix,
                      assetSymbol: activeVault.assetSymbol,
                    })}
                  </div>
                  <div className="text-[10px] text-[var(--muted)]">
                    {sharePct.toFixed(1)}% / {capPct.toFixed(0)}%{isTapered ? " dyn" : ""}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--muted)]">Util / Score</div>
                  <div className={risk.utilizationHealthy ? "text-[var(--fg)]" : "font-semibold text-[var(--danger)]"}>
                    {hasLiveRate(venue) ? `${utilPct.toFixed(1)}%` : "n/a"}
                  </div>
                  <div className="text-[10px] text-[var(--muted)]">{risk.score}/100</div>
                </div>
              </div>

              <AnimatePresence initial={false}>
                {isSelected && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden"
                  >
                    <div className="mt-3 grid grid-cols-2 gap-3 border-t border-[var(--border)] pt-3">
                      {risk.factors.map((f) => (
                        <div key={f.label}>
                          <div className="text-[11px] text-[var(--muted)]">{f.label}</div>
                          <div className={`mt-0.5 font-mono text-xs font-semibold ${f.ok ? "text-[var(--fg)]" : "text-[var(--warning)]"}`}>
                            {f.value}
                          </div>
                        </div>
                      ))}
                      <div>
                        <div className="text-[11px] text-[var(--muted)]">Base / Reward APY</div>
                        <div className="mt-0.5 font-mono text-xs font-semibold text-[var(--fg)]">
                          {formatApy(yieldSplit.baseApyBps)} / {formatApy(yieldSplit.rewardApyBps)}
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>

      {/* Desktop Table (>= 768px) */}
      <ScrollArea className="hidden w-full md:block">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="px-3.5">Yield Venue</TableHead>
              <TableHead className="px-3">Risk Tier</TableHead>
              <TableHead className="px-3">{compact ? "APY" : "APY / Adj."}</TableHead>
              <TableHead className="px-3">Allocation / Cap</TableHead>
              {!compact && <TableHead className="px-3">Utilization</TableHead>}
              {!compact && <TableHead className="px-3">Backstop</TableHead>}
              {!compact && <TableHead className="px-3">Status</TableHead>}
              <TableHead className="px-3.5 text-right">Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {venues.map((venue) => {
              const risk = evaluateVenueRisk(venue);
              const sharePct =
                vault && vault.totalAssets > 0
                  ? (venue.realAssets / vault.totalAssets) * 100
                  : 0;
              const dynamicCapBps = computeDynamicCapBps(venue);
              const capPct = dynamicCapBps / 100;
              const isTapered =
                venue.status === "Active" &&
                venue.maxAllocationBps > 0 &&
                dynamicCapBps < venue.maxAllocationBps;
              const utilPct = venue.utilizationBps / 100;
              const maxUtilPct = venue.maxUtilBps / 100;
              const isSelected = selectedId === venue.id;
              const isDriftOverCap = capPct > 0 && sharePct > capPct + 0.5;
              const yieldSplit = getVenueYieldSplit(venue);

              const badgeVariant =
                risk.tierLabel === "TIER A"
                  ? "positive"
                  : risk.tierLabel === "TIER B"
                    ? "warning"
                    : "danger";

              return (
                <Fragment key={venue.id}>
                  <TableRow
                    onClick={() => setSelectedId(isSelected ? null : venue.id)}
                    className="cursor-pointer"
                  >
                    <TableCell className="px-3.5 py-2.5">
                      <div className="flex items-center gap-2">
                        <ProtocolLogo src={getVenueLogoPath(venue.name)} alt={venue.name} size={20} />
                        <div>
                          <div className="text-xs font-semibold text-[var(--fg)]">{venue.name}</div>
                          <div className="mt-0.5 font-mono text-[11px] text-[var(--muted)]">
                            {venue.protocolTag === "blend"
                              ? "Live Blend V2 CPI"
                              : venue.protocolTag === "defindex"
                                ? "Live DeFindex CPI"
                                : venue.protocolTag === "aquarius"
                                  ? "Live Aquarius CPI"
                                  : "Live Soroswap CPI"}{" "}
                            / {venue.exitProfile}
                            {(() => {
                              const tvl = getPoolTvlUsd(venue.protocolTag);
                              return tvl !== null ? ` / ${formatCompactUsd(tvl)} TVL` : "";
                            })()}
                          </div>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell className="px-3 py-2.5">
                      <div className="inline-flex flex-wrap items-center gap-1.5 whitespace-nowrap">
                        <Badge variant={badgeVariant}>{`Tier ${risk.tierLabel.slice(-1)}`}</Badge>
                        {venue.status !== "Active" && <Badge variant="danger">{venue.status}</Badge>}
                        {isDriftOverCap && (
                          <Badge
                            variant="warning"
                            title="Above its limit because withdrawals made the vault smaller. It gets no new money."
                          >
                            Over cap
                          </Badge>
                        )}
                        <span className="font-mono text-xs text-[var(--muted)] tabular-nums">
                          {risk.score}/100
                        </span>
                      </div>
                    </TableCell>

                    <TableCell className="px-3 py-2.5 font-mono text-xs tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-[var(--positive)]">
                        {formatApy(venue.apyBps)}
                      </div>
                      <div className="text-[11px] text-[var(--muted)]">
                        Adj {formatApy(risk.riskAdjustedApyBps)}
                        {venue.utilizationBps > 9500 ? " / Kink >95%" : ""}
                      </div>
                      <RateSource venue={venue} />
                    </TableCell>

                    <TableCell className="px-3 py-2.5 font-mono text-xs tabular-nums">
                      <div className="font-medium text-[var(--fg)] whitespace-nowrap">
                        {formatVaultAmount(venue.realAssets, {
                          unitPrefix: activeVault.unitPrefix,
                          assetSymbol: activeVault.assetSymbol,
                        })}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <div className="h-1.5 w-12 overflow-hidden rounded-xs bg-[var(--surface-subtle)]">
                          <div
                            className="h-full bg-[var(--accent)]"
                            style={{
                              width: `${capPct > 0 ? Math.min(100, (sharePct / capPct) * 100) : 0}%`,
                            }}
                          />
                        </div>
                        <span
                          className="text-[11px] text-[var(--muted)] whitespace-nowrap"
                          title={
                            isTapered
                              ? `Utilization-tapered dynamic cap (ceiling ${(venue.maxAllocationBps / 100).toFixed(0)}%)`
                              : undefined
                          }
                        >
                          {sharePct.toFixed(1)}% / {capPct.toFixed(0)}%{isTapered ? " dyn" : ""}
                        </span>
                      </div>
                    </TableCell>

                    {!compact && !hasLiveRate(venue) && (
                      <TableCell className="px-3 py-2.5 font-mono text-xs text-[var(--muted)]">
                        {isLpVenue(venue) ? "n/a, two-asset pool" : "n/a"}
                      </TableCell>
                    )}
                    {!compact && hasLiveRate(venue) && (
                      <TableCell className="px-3 py-2.5 font-mono text-xs tabular-nums">
                        <div
                          className={
                            risk.utilizationHealthy
                              ? "text-[var(--fg)]"
                              : "font-semibold text-[var(--danger)]"
                          }
                        >
                          {utilPct.toFixed(1)}%
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <div className="h-1.5 w-11 overflow-hidden rounded-xs bg-[var(--surface-subtle)]">
                            <div
                              className="h-full"
                              style={{
                                width: `${Math.min(100, utilPct)}%`,
                                backgroundColor: risk.utilizationHealthy
                                  ? "var(--positive)"
                                  : "var(--danger)",
                              }}
                            />
                          </div>
                          <span className="text-[11px] text-[var(--muted)] whitespace-nowrap">
                            Max {maxUtilPct.toFixed(0)}%
                          </span>
                        </div>
                      </TableCell>
                    )}

                    {!compact && (
                      <TableCell className="px-3 py-2.5 font-mono text-xs tabular-nums text-[var(--fg)] whitespace-nowrap">
                        {hasLiveRate(venue) ? `${(venue.backstopBps / 100).toFixed(1)}%` : "n/a"}
                      </TableCell>
                    )}

                    {!compact && (
                      <TableCell className="px-3 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1.5 font-mono text-xs font-medium whitespace-nowrap ${
                            venue.status === "Active"
                              ? "text-[var(--positive)]"
                              : "text-[var(--danger)]"
                          }`}
                        >
                          <StatusIcon
                            size={15}
                            decorative
                            status={venue.status === "Active" ? "success" : "warning"}
                          />
                          {venue.status}
                        </span>
                      </TableCell>
                    )}

                    <TableCell className="px-3.5 py-2.5 text-right">
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        aria-label={`Inspect risk breakdown for ${venue.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedId(isSelected ? null : venue.id);
                        }}
                        className="h-7 w-7"
                      >
                        <motion.span
                          animate={{ rotate: isSelected ? 180 : 0 }}
                          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                          className="inline-flex"
                        >
                          <ChevronDown className="h-3.5 w-3.5" />
                        </motion.span>
                      </Button>
                    </TableCell>
                  </TableRow>

                  <tr className="bg-[var(--surface-subtle)] border-0">
                    <td colSpan={colSpan} className="p-0 border-0">
                      <AnimatePresence initial={false}>
                        {isSelected && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                            className="overflow-hidden"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] px-5 py-4">
                              <div className="grid grid-cols-2 gap-6 sm:grid-cols-5">
                                {risk.factors.map((f) => (
                                  <div key={f.label}>
                                    <div className="text-xs text-[var(--muted)]">{f.label}</div>
                                    <div
                                      className={`mt-0.5 font-mono text-xs font-semibold ${
                                        f.ok ? "text-[var(--fg)]" : "text-[var(--warning)]"
                                      }`}
                                    >
                                      {f.value}
                                    </div>
                                  </div>
                                ))}
                                <div>
                                  <div className="text-xs text-[var(--muted)]">Base / Reward APY</div>
                                  <div className="mt-0.5 font-mono text-xs font-semibold text-[var(--fg)]">
                                    {formatApy(yieldSplit.baseApyBps)} / {formatApy(yieldSplit.rewardApyBps)}
                                  </div>
                                </div>
                              </div>

                              {venue.id.startsWith("C") && (
                                <Button asChild size="sm" variant="outline">
                                  <a
                                    href={`${explorerContractBase}${venue.id}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="font-mono text-[var(--accent)]"
                                  >
                                    Verify Contract
                                    <ArrowUpRight className="h-3.5 w-3.5" />
                                  </a>
                                </Button>
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
    </Card>
  );
}
