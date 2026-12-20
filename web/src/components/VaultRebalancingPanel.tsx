import { ArrowUpRight } from "lucide-react";
import { motion } from "motion/react";
import type { LiveVaultState, VaultActivityEvent } from "../lib/stellar";
import { Badge } from "./ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

interface VaultRebalancingPanelProps {
  vault: LiveVaultState | null;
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
  activityEvents,
  explorerTxBase,
}: VaultRebalancingPanelProps) {
  const rebalances = activityEvents.filter((ev) => ev.type.toLowerCase().includes("rebalance"));
  const idlePct = vault ? (vault.idleBufferBps / 100).toFixed(0) : "10";

  const specs = [
    { label: "Max Per Venue", value: "Per-venue on-chain caps" },
    { label: "Idle Buffer Target", value: `${idlePct}% USDC` },
    { label: "Max Rebalance Slippage", value: "0.50% (50 bps)" },
    { label: "Asymmetric Timelock", value: "24h hikes / 0s cuts" },
    { label: "Price Anchor Guard", value: "+/-5.0% auto-pause" },
    { label: "Rebalance Actions", value: `${rebalances.length}` },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="border-b border-[var(--border)] pb-3">
          <CardTitle className="text-base">On-Chain Rebalancing Guardrails</CardTitle>
          <div className="mt-0.5 text-xs text-[var(--fg-body)]">
            Every Allocator rebalance executes inside strict Curator caps and NAV slippage bounds.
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
        <CardHeader className="flex flex-row items-center justify-between border-b border-[var(--border)] pb-3">
          <div>
            <CardTitle className="text-base">Recent Rebalance Executions</CardTitle>
            <div className="mt-0.5 text-xs text-[var(--fg-body)]">
              Live capital rotations verified on the Stellar ledger.
            </div>
          </div>
          <Badge variant="outline" className="font-mono text-xs">
            {rebalances.length} total
          </Badge>
        </CardHeader>
        <CardContent className="p-0">
          {rebalances.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-[var(--muted)]">
              No rebalance transactions in the current ledger window.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {rebalances.map((ev, idx) => (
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
                      <Badge variant="warning" className="font-mono text-[11px]">
                        Rebalanced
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
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
