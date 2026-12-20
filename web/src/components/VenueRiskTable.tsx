import { Fragment, useState } from "react";
import { ArrowUpRight, ChevronDown, ChevronUp } from "lucide-react";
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
import {
  evaluateVenueRisk,
  formatApy,
  formatCompactUsd,
  formatUsd,
  getPoolTvlUsd,
  type VenueRiskInput,
} from "../lib/risk";
import type { LiveVaultState } from "../lib/stellar";
import { ProtocolLogo, getVenueLogoPath } from "./ProtocolLogo";

interface VenueRiskTableProps {
  vault: LiveVaultState | null;
  venues: VenueRiskInput[];
  explorerContractBase: string;
  compact?: boolean;
}

export function VenueRiskTable({
  vault,
  venues,
  explorerContractBase,
  compact = false,
}: VenueRiskTableProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const colSpan = compact ? 5 : 8;

  return (
    <Card className="overflow-hidden">
      <ScrollArea className="w-full">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="px-5">Yield Venue</TableHead>
              <TableHead>Risk Tier</TableHead>
              <TableHead>{compact ? "APY" : "APY / Adj."}</TableHead>
              <TableHead>Allocation / Cap</TableHead>
              {!compact && <TableHead>Utilization</TableHead>}
              {!compact && <TableHead>Backstop</TableHead>}
              {!compact && <TableHead>Status</TableHead>}
              <TableHead className="text-right">Audit</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {venues.map((venue) => {
              const risk = evaluateVenueRisk(venue);
              const sharePct =
                vault && vault.totalAssets > 0
                  ? (venue.realAssets / vault.totalAssets) * 100
                  : 0;
              const capPct = venue.maxAllocationBps / 100;
              const utilPct = venue.utilizationBps / 100;
              const maxUtilPct = venue.maxUtilBps / 100;
              const isSelected = selectedId === venue.id;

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
                    <TableCell className="px-5">
                      <div className="flex items-center gap-2.5">
                        <ProtocolLogo src={getVenueLogoPath(venue.name)} alt={venue.name} size={22} />
                        <div>
                          <div className="font-semibold text-[var(--fg)]">{venue.name}</div>
                          <div className="mt-0.5 font-mono text-xs text-[var(--muted)]">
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

                    <TableCell>
                      <div className="inline-flex items-center gap-2 whitespace-nowrap">
                        <Badge variant={badgeVariant}>{risk.tierLabel}</Badge>
                        <span className="font-mono text-xs text-[var(--muted)] tabular-nums">
                          {risk.score}/100
                        </span>
                      </div>
                    </TableCell>

                    <TableCell className="font-mono tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-[var(--positive)]">
                        {formatApy(venue.apyBps)}
                      </div>
                      <div className="text-xs text-[var(--muted)]">
                        Adj {formatApy(risk.riskAdjustedApyBps)}
                        {venue.utilizationBps > 9500 ? " / Kink >95% util" : ""}
                      </div>
                    </TableCell>

                    <TableCell className="font-mono tabular-nums">
                      <div className="font-medium text-[var(--fg)] whitespace-nowrap">
                        {formatUsd(venue.realAssets)}
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-xs bg-[var(--surface-subtle)]">
                          <div
                            className="h-full bg-[var(--accent)]"
                            style={{
                              width: `${capPct > 0 ? Math.min(100, (sharePct / capPct) * 100) : 0}%`,
                            }}
                          />
                        </div>
                        <span className="text-xs text-[var(--muted)] whitespace-nowrap">
                          {sharePct.toFixed(1)}% / {capPct.toFixed(0)}%
                        </span>
                      </div>
                    </TableCell>

                    {!compact && (
                      <TableCell className="font-mono tabular-nums">
                        <div
                          className={
                            risk.utilizationHealthy
                              ? "text-[var(--fg)]"
                              : "font-semibold text-[var(--danger)]"
                          }
                        >
                          {utilPct.toFixed(1)}%
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <div className="h-1.5 w-14 overflow-hidden rounded-xs bg-[var(--surface-subtle)]">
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
                          <span className="text-xs text-[var(--muted)] whitespace-nowrap">
                            Max {maxUtilPct.toFixed(0)}%
                          </span>
                        </div>
                      </TableCell>
                    )}

                    {!compact && (
                      <TableCell className="font-mono tabular-nums text-[var(--fg)] whitespace-nowrap">
                        {(venue.backstopBps / 100).toFixed(1)}%
                      </TableCell>
                    )}

                    {!compact && (
                      <TableCell>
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

                    <TableCell className="text-right">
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
                        {isSelected ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </TableCell>
                  </TableRow>

                  {isSelected && (
                    <tr className="bg-[var(--surface-subtle)]">
                      <td colSpan={colSpan} className="p-0">
                        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                          <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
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
                      </td>
                    </tr>
                  )}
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
