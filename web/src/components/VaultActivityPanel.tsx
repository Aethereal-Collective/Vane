import { useEffect, useState } from "react";
import { ArrowUpRight, Download } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Skeleton } from "skullet/react";
import { RefreshButton } from "@/components/motion/refresh-button";
import { SPRING_SWAP } from "@/lib/ease";
import { shortAddr } from "../lib/risk";
import type { VaultActivityEvent } from "../lib/stellar";
import { Badge } from "./ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

interface VaultActivityPanelProps {
  events: VaultActivityEvent[];
  loading: boolean;
  explorerTxBase: string;
  walletAddr: string;
  onRefresh: () => void;
}

type ActivityFilter = "all" | "deposits" | "withdraws" | "rebalances" | "governance" | "mine";
type TimeWindow = "all" | "24h" | "7d" | "30d";

function eventBadgeVariant(type: string): "positive" | "warning" | "danger" | "outline" {
  const t = type.toLowerCase();
  if (t.includes("impaired") || t.includes("circuit") || t.includes("paused")) return "danger";
  if (t.includes("rebalance") || t.includes("cap")) return "warning";
  if (t.includes("deposit") || t.includes("harvest")) return "positive";
  return "outline";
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

export function VaultActivityPanel({
  events,
  loading,
  explorerTxBase,
  walletAddr,
  onRefresh,
}: VaultActivityPanelProps) {
  const [scope, setScope] = useState<ActivityFilter>("all");
  const [timeWindow, setTimeWindow] = useState<TimeWindow>("all");

  useEffect(() => {
    if (!walletAddr && scope === "mine") {
      setScope("all");
    }
  }, [walletAddr, scope]);

  const nowMs = Date.now();
  const windowMs =
    timeWindow === "24h"
      ? 86_400_000
      : timeWindow === "7d"
        ? 7 * 86_400_000
        : timeWindow === "30d"
          ? 30 * 86_400_000
          : 0;

  const filteredEvents = events.filter((ev) => {
    if (windowMs > 0 && ev.timestamp) {
      const ts = new Date(ev.timestamp).getTime();
      if (Number.isFinite(ts) && nowMs - ts > windowMs) return false;
    }
    const t = ev.type.toLowerCase();
    if (scope === "deposits") return t.includes("deposit");
    if (scope === "withdraws") return t.includes("withdraw") || t.includes("redeem");
    if (scope === "rebalances") return t.includes("rebalance");
    if (scope === "governance") {
      return /upgrade|pq_|queue|cap|adapter|role|timelock|pause|impaired/.test(t);
    }
    if (scope === "mine") {
      return Boolean(walletAddr && (ev.actor === walletAddr || ev.counterparty === walletAddr));
    }
    return true;
  });

  const filters: { id: ActivityFilter; label: string }[] = [
    { id: "all", label: "All Events" },
    { id: "deposits", label: "Deposits" },
    { id: "withdraws", label: "Withdraws" },
    { id: "rebalances", label: "Rebalances" },
    { id: "governance", label: "Governance" },
    ...(walletAddr ? [{ id: "mine" as const, label: "My Wallet" }] : []),
  ];

  const exportCsv = () => {
    const header = "Timestamp,Type,Actor,Summary,TxHash";
    const rows = filteredEvents.map((ev) =>
      [
        formatEventTime(ev.timestamp),
        ev.type,
        ev.actor,
        (ev.summary ?? "").replace(/"/g, '""'),
        ev.txHash,
      ]
        .map((cell) => `"${cell}"`)
        .join(",")
    );
    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "vane-vault-activity.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
        <div>
          <CardTitle className="text-base">Live On-Chain Activity</CardTitle>
          <div className="mt-0.5 text-xs text-[var(--fg-body)]">
            Decoded Soroban contract events directly from the Stellar RPC ledger.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5 font-mono text-xs">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setScope(f.id)}
                className={`relative rounded-md px-2.5 py-1 transition-colors ${
                  scope === f.id
                    ? "font-semibold text-[var(--fg)]"
                    : "text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
              >
                {scope === f.id && (
                  <motion.span
                    layoutId="activity-filter-pill"
                    transition={SPRING_SWAP}
                    className="absolute inset-0 rounded-md bg-[var(--surface)] shadow-xs"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{f.label}</span>
              </button>
            ))}
          </div>
          <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5 font-mono text-[11px]">
            {(["all", "24h", "7d", "30d"] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setTimeWindow(w)}
                className={`rounded-md px-2 py-1 transition-colors ${
                  timeWindow === w
                    ? "bg-[var(--surface)] font-semibold text-[var(--fg)]"
                    : "text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
              >
                {w === "all" ? "All" : w}
              </button>
            ))}
          </div>
          <RefreshButton
            onRefresh={onRefresh}
            disabled={loading}
            className="h-8 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--fg)] hover:bg-[var(--surface-subtle)]"
          />
          {filteredEvents.length > 0 && (
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--fg)] transition-colors hover:bg-[var(--surface-subtle)]"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          )}
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {filteredEvents.length === 0 ? (
          loading ? (
            <Skeleton loading={true} label="Loading vault activity">
              <div className="divide-y divide-[var(--border)]">
                {["Deposit", "Rebalance", "Harvest", "Withdraw"].map((sampleType, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-3 px-5 py-3.5 text-xs">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="font-mono text-[11px]">{sampleType}</Badge>
                        <span className="font-medium">100.00 XLM settled on Stellar</span>
                      </div>
                      <div className="font-mono text-[11px] text-[var(--muted)]">
                        Ledger #1,234,567 · Dec 25, 02:30 PM
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-[var(--muted)]">GAUQM7...OROVEJ</span>
                  </div>
                ))}
              </div>
            </Skeleton>
          ) : (
            <div className="px-5 py-10 text-center text-xs text-[var(--muted)]">
              {walletAddr && scope === "mine"
                ? `No events found for ${shortAddr(walletAddr)} in the current ledger window.`
                : "No matching contract events found in the current ledger window."}
            </div>
          )
        ) : (
          <div className="divide-y divide-[var(--border)]">
            <AnimatePresence mode="popLayout" initial={false}>
              {filteredEvents.map((ev, idx) => {
                const isLargeDeposit =
                  ev.type.toLowerCase().includes("deposit") &&
                  (ev.amountUsd ?? 0) >= 1000;
                return (
                  <motion.div
                    key={ev.id}
                    layout
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{
                      duration: 0.2,
                      delay: Math.min(idx, 6) * 0.025,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs transition-colors hover:bg-[var(--surface-subtle)]/40"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={eventBadgeVariant(ev.type)} className="font-mono text-[11px]">
                          {ev.type}
                        </Badge>
                        {isLargeDeposit && (
                          <Badge variant="outline" className="font-mono text-[10px]">
                            LARGE
                          </Badge>
                        )}
                        <span className="font-medium text-[var(--fg)]">{ev.summary}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--muted)]">
                        <span>Ledger #{ev.ledger.toLocaleString()}</span>
                        {ev.timestamp && <span>{formatEventTime(ev.timestamp)}</span>}
                      </div>
                    </div>

                    {ev.txHash && (
                      <a
                        href={`${explorerTxBase}${ev.txHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 font-mono text-[11px] text-[var(--fg)] transition-colors hover:border-[var(--accent)]"
                      >
                        {ev.txHash.slice(0, 6)}...{ev.txHash.slice(-4)}
                        <ArrowUpRight className="h-3 w-3 text-[var(--accent)]" />
                      </a>
                    )}
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
