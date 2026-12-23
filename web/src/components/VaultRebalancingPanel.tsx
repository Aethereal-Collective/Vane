import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { motion } from "motion/react";
import { formatUsd, type VenueRiskInput } from "../lib/risk";
import type { LiveVaultState, VaultActivityEvent } from "../lib/stellar";
import { Badge } from "./ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

interface VaultRebalancingPanelProps {
  vault: LiveVaultState | null;
  venues?: VenueRiskInput[];
  activityEvents: VaultActivityEvent[];
  explorerTxBase: string;
}

function formatEventTime(iso: string): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toISOString().replace("T", " ").slice(0, 19) + " UTC";
  } catch {
    return iso;
  }
}

export function VaultRebalancingPanel({
  vault,
  venues = [],
  activityEvents,
  explorerTxBase,
}: VaultRebalancingPanelProps) {
  const [logFilter, setLogFilter] = useState<"all" | "rebalance" | "harvest">("all");
  const rebalances = activityEvents.filter((ev) => ev.type.toLowerCase().includes("rebalance"));
  const harvests = activityEvents.filter((ev) => ev.type.toLowerCase().includes("harvest"));
  const opsEvents = activityEvents.filter((ev) => {
    const t = ev.type.toLowerCase();
    if (logFilter === "rebalance") return t.includes("rebalance");
    if (logFilter === "harvest") return t.includes("harvest");
    return t.includes("rebalance") || t.includes("harvest");
  });

  const idlePct = vault ? (vault.idleBufferBps / 100).toFixed(0) : "10";
  const activeCaps = venues
    .filter((v) => v.status === "Active" && v.maxAllocationBps > 0)
    .map((v) => v.maxAllocationBps / 100);
  const isolatedCount = venues.filter((v) => v.status !== "Active").length;
  const capRange =
    activeCaps.length > 0
      ? `${Math.min(...activeCaps).toFixed(0)}% to ${Math.max(...activeCaps).toFixed(0)}% (tapers >75% util)`
      : "Dynamic per-venue";

  const specs = [
    { label: "Dynamic Venue Caps", value: capRange },
    {
      label: "Hard Util Ceiling",
      value: isolatedCount > 0 ? `90% (${isolatedCount} isolated)` : "90% max",
    },
    {
      label: "Idle Liquidity Target",
      value: vault ? `${idlePct}% (${formatUsd(vault.idleAssets)})` : `${idlePct}% USDC`,
    },
    { label: "Max Rebalance Slippage", value: "1.00% (100 bps)" },
    { label: "Asymmetric Timelock", value: "24h hikes / 0s cuts" },
    { label: "Cooldown & Price Anchor", value: "60s / +/-5.0%" },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="border-b border-[var(--border)] pb-3">
          <CardTitle className="text-base">On-Chain Rebalancing Guardrails</CardTitle>
          <div className="mt-0.5 text-xs text-[var(--fg-body)]">
            Every Allocator rebalance executes inside strict Curator caps, utilization ceilings, and NAV slippage bounds.
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border)] font-mono tabular-nums sm:grid-cols-3">
            {specs.map((item) => (
              <div key={item.label} className="p-4">
                <div className="text-[11px] text-[var(--muted)]">{item.label}</div>
                <div className="mt-1 text-sm font-semibold text-[var(--fg)]">{item.value}</div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div>
            <CardTitle className="text-base">Recent Rebalance &amp; Harvest Log</CardTitle>
            <div className="mt-0.5 text-xs text-[var(--fg-body)]">
              Live capital rotations and yield harvests verified on the Stellar ledger.
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5 font-mono text-[11px]">
              {(
                [
                  { id: "all", label: `All (${rebalances.length + harvests.length})` },
                  { id: "rebalance", label: `Rebalances (${rebalances.length})` },
                  { id: "harvest", label: `Harvests (${harvests.length})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLogFilter(f.id)}
                  className={`rounded-md px-2 py-0.5 transition-colors ${
                    logFilter === f.id
                      ? "bg-[var(--surface)] font-semibold text-[var(--fg)]"
                      : "text-[var(--muted)] hover:text-[var(--fg)]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {opsEvents.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-[var(--muted)]">
              No matching rebalance or harvest transactions in the current ledger window.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {opsEvents.map((ev, idx) => {
                const isHarvest = ev.type.toLowerCase().includes("harvest");
                return (
                <motion.div
                  key={ev.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, delay: Math.min(idx, 6) * 0.03 }}
                  whileHover={{ x: 2 }}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Badge variant={isHarvest ? "positive" : "warning"} className="font-mono text-[11px]">
                        {isHarvest ? "Harvested" : "Rebalanced"}
                      </Badge>
                      <span className="font-medium text-[var(--fg)]">{ev.summary}</span>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-[11px] text-[var(--muted)]">
                      <span>Ledger #{ev.ledger.toLocaleString()}</span>
                      {ev.timestamp && <span>{formatEventTime(ev.timestamp)}</span>}
                    </div>
                  </div>
                  {ev.txHash && (
                    <a
                      href={`${explorerTxBase}${ev.txHash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 font-mono text-[11px] text-[var(--fg)] transition-colors hover:border-[var(--accent)]"
                    >
                      {ev.txHash.slice(0, 6)}...{ev.txHash.slice(-4)}
                      <ArrowUpRight className="h-3 w-3 text-[var(--accent)]" />
                    </a>
                  )}
                </motion.div>
              );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
