import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity, Lock, Play, ShieldAlert, ShieldCheck } from "lucide-react";
import { VAULT_META } from "../lib/config";
import { TextMorph } from "@/components/motion/text-morph";
import { Badge } from "./ui/badge";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import {
  evaluateVenueRisk,
  formatApy,
  formatUsd,
  shortAddr,
  shortVenueName,
  type VenueRiskInput,
} from "../lib/risk";
import {
  runLiveOnChainAttackLab,
  type LiveAttackProbeResult,
  type LiveVaultState,
} from "../lib/stellar";
import { HeroCircuitSvg, SecurityGateSvg } from "./SvgAnimations";
import { PROTOCOL_LOGOS, ProtocolLogo, getVenueLogoPath } from "./ProtocolLogo";

interface HeroRoutingWorkbenchProps {
  vault: LiveVaultState | null;
  venues: VenueRiskInput[];
  blendedApyBps: number;
}

export function HeroRoutingWorkbench({
  vault,
  venues,
  blendedApyBps,
}: HeroRoutingWorkbenchProps) {
  const total = vault?.totalAssets || 1;
  const idlePct =
    vault && vault.totalAssets > 0
      ? (vault.idleAssets / vault.totalAssets) * 100
      : (vault?.idleBufferBps ?? 0) / 100;

  return (
    <div>
      <div className="border-b border-[var(--border)] px-4 pt-4 pb-4 sm:px-6">
        <HeroCircuitSvg venues={venues} totalAssets={total} idlePct={idlePct} />
      </div>

      <div className="space-y-4 px-4 py-5 sm:px-6">
        {/* Compact Vault Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <ProtocolLogo
              src={VAULT_META.assetSymbol === "XLM" ? PROTOCOL_LOGOS.stellar : PROTOCOL_LOGOS.usdc}
              alt={VAULT_META.assetSymbol}
              size={24}
            />
            <span className="font-display text-sm font-semibold text-[var(--fg)]">
              {VAULT_META.vaultName}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-6 font-mono text-xs tabular-nums">
            <div>
              <span className="text-[var(--muted)]">TVL </span>
              <span className="font-semibold text-[var(--fg)]">
                {vault ? formatUsd(vault.totalAssets) : "$0.00"}
              </span>
            </div>
            <div>
              <span className="text-[var(--muted)]">Net APY </span>
              <span className="font-semibold text-[var(--accent)]">
                {formatApy(blendedApyBps)}
              </span>
            </div>
            <div>
              <span className="text-[var(--muted)]">Share </span>
              <span className="font-semibold text-[var(--fg)]">
                ${vault ? (vault.sharePrice / 10_000_000).toFixed(4) : "1.0000"}
              </span>
            </div>
            <div>
              <span className="text-[var(--muted)]">Idle Buffer </span>
              <span className="font-semibold text-[var(--fg)]">
                {vault ? formatUsd(vault.idleAssets) : "$0.00"} (
                {vault ? ((vault.idleAssets / total) * 100).toFixed(1) : "0.0"}%)
              </span>
            </div>
            <div>
              <span className="text-[var(--muted)]">Ledger </span>
              <span className="font-semibold text-[var(--fg)]">
                #{vault ? vault.latestLedger.toLocaleString() : "..."}
              </span>
            </div>
          </div>
        </div>

        {/* Responsive Grid of Live Venues */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {venues.map((v) => {
            const pct = (v.realAssets / total) * 100;
            const risk = evaluateVenueRisk(v);
            return (
              <div
                key={v.id}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 transition-colors hover:border-[var(--accent)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <ProtocolLogo src={getVenueLogoPath(v.name)} alt={v.name} size={20} />
                    <span className="truncate text-xs font-semibold text-[var(--fg)]">
                      {v.name}
                    </span>
                    <Badge
                      variant={
                        risk.tierLabel === "TIER A"
                          ? "positive"
                          : risk.tierLabel === "TIER B"
                            ? "warning"
                            : "danger"
                      }
                    >
                      {risk.tierLabel}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2.5 font-mono text-xs tabular-nums shrink-0">
                    <span className="text-[var(--accent)] font-semibold">
                      {formatApy(v.apyBps)}
                    </span>
                    <span className="text-[var(--fg)] font-semibold">
                      {formatUsd(v.realAssets)}
                    </span>
                    <span className="text-[var(--muted)] w-10 text-right">
                      {pct.toFixed(1)}%
                    </span>
                  </div>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-xs bg-[var(--surface-subtle)]">
                  <div
                    className="h-full transition-[width] duration-200"
                    style={{
                      width: `${Math.min(100, pct)}%`,
                      backgroundColor:
                        risk.tierLabel === "TIER A"
                          ? "var(--accent)"
                          : risk.tierLabel === "TIER B"
                            ? "var(--positive)"
                            : "var(--warning)",
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function ApySpreadChart({ venues = [] }: { venues?: VenueRiskInput[] }) {
  const data = venues.map((v) => ({
    name: shortVenueName(v.name),
    apy: Number((v.apyBps / 100).toFixed(2)),
    accent: v.status === "Active",
  }));

  if (data.length === 0) {
    return (
      <div className="flex h-[175px] w-full items-center justify-center font-mono text-xs text-[var(--muted)]">
        Syncing live venue APYs...
      </div>
    );
  }

  return (
    <div className="h-[175px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 14, right: 12, left: -18, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="name"
            tick={{ fill: "var(--muted)", fontSize: 11, fontFamily: "JetBrains Mono" }}
            axisLine={{ stroke: "var(--border)" }}
            tickLine={false}
          />
          <YAxis
            unit="%"
            domain={[0, "auto"]}
            tick={{ fill: "var(--muted)", fontSize: 11, fontFamily: "JetBrains Mono" }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            wrapperStyle={{ zIndex: 30 }}
            cursor={{ fill: "var(--surface-hover)" }}
            contentStyle={{
              backgroundColor: "var(--surface)",
              borderColor: "var(--border-strong)",
              borderRadius: 8,
              fontSize: 12,
              fontFamily: "JetBrains Mono",
              color: "var(--fg)",
              boxShadow: "0 10px 30px rgba(0, 0, 0, 0.35)",
            }}
            itemStyle={{ color: "var(--fg)", fontWeight: 600 }}
            labelStyle={{ color: "var(--muted)", marginBottom: 2 }}
            formatter={(val) => [`${Number(val ?? 0).toFixed(2)}%`, "Supply APY"]}
          />
          <Bar dataKey="apy" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false}>
            {data.map((entry) => (
              <Cell
                key={entry.name}
                fill={entry.accent ? "var(--accent)" : "var(--border-strong)"}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function UtilizationCeilingMonitor({ venues = [] }: { venues?: VenueRiskInput[] }) {
  if (venues.length === 0) {
    return (
      <div className="py-4 font-mono text-xs text-[var(--muted)]">
        Syncing live utilization telemetry...
      </div>
    );
  }

  return (
    <div className="space-y-3 py-1">
      {venues.map((v) => {
        const util = v.utilizationBps / 100;
        const cap = v.maxUtilBps / 100;
        return (
          <div key={v.id}>
            <div className="flex items-center justify-between font-mono text-xs">
              <span className="font-medium text-[var(--fg)]">{v.name}</span>
              <span className="text-[var(--muted)] tabular-nums">
                <span
                  className={`font-semibold ${
                    util > cap ? "text-[var(--danger)]" : "text-[var(--accent)]"
                  }`}
                >
                  {util.toFixed(1)}%
                </span>{" "}
                / {cap.toFixed(0)}% cap
              </span>
            </div>
            <div className="relative mt-1.5 h-2.5 w-full overflow-hidden rounded-xs bg-[var(--surface-subtle)]">
              <div
                className="h-full"
                style={{
                  width: `${Math.min(100, util)}%`,
                  backgroundColor: util > cap ? "var(--danger)" : "var(--accent)",
                }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[var(--warning)]"
                style={{ left: `${Math.min(100, cap)}%` }}
                title={`On-chain ceiling ${cap.toFixed(0)}%`}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function FeeDragAreaChart({
  blendedApyBps = 650,
  performanceFeeBps = 1000,
}: {
  blendedApyBps?: number;
  performanceFeeBps?: number;
}) {
  const grossRate = blendedApyBps / 10_000;
  const hwmFee = performanceFeeBps / 10_000;
  const months = [1, 3, 6, 9, 12];
  const data = months.map((m) => {
    const t = m / 12;
    const hwm = Math.round(1000 * (1 + grossRate * (1 - hwmFee) * t));
    const flat = Math.round(1000 * (1 + grossRate * (1 - hwmFee) * t - 0.02 * t));
    return { month: `M${m}`, hwm, flat };
  });

  return (
    <div className="h-[175px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 14, right: 12, left: -10, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="month"
            tick={{ fill: "var(--muted)", fontSize: 11, fontFamily: "JetBrains Mono" }}
            axisLine={{ stroke: "var(--border)" }}
            tickLine={false}
          />
          <YAxis
            domain={[1000, "auto"]}
            tickFormatter={(v: number) => `$${v}`}
            tick={{ fill: "var(--muted)", fontSize: 11, fontFamily: "JetBrains Mono" }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            wrapperStyle={{ zIndex: 30 }}
            contentStyle={{
              backgroundColor: "var(--surface)",
              borderColor: "var(--border-strong)",
              borderRadius: 8,
              fontSize: 12,
              fontFamily: "JetBrains Mono",
              color: "var(--fg)",
              boxShadow: "0 10px 30px rgba(0, 0, 0, 0.35)",
            }}
            itemStyle={{ color: "var(--fg)", fontWeight: 600 }}
            labelStyle={{ color: "var(--muted)", marginBottom: 2 }}
            formatter={(val, name) => [
              `$${Number(val ?? 0).toFixed(2)}`,
              name === "hwm" ? "Vane (HWM Only)" : "Flat Fee Drag",
            ]}
          />
          <Area
            type="monotone"
            dataKey="hwm"
            stroke="var(--accent)"
            strokeWidth={2.5}
            fill="var(--accent-soft)"
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="flat"
            stroke="var(--muted)"
            strokeWidth={1.75}
            strokeDasharray="4 4"
            fill="transparent"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

type SecurityScenario = "normal" | "overcap" | "impaired" | "shock";

const SCENARIO_DATA: Record<
  SecurityScenario,
  {
    verdict: string;
    variant: "positive" | "warning" | "danger";
    steps: { label: string; detail: string; state: "pass" | "block" | "unwind" }[];
  }
> = {
  normal: {
    verdict: "Settled",
    variant: "positive",
    steps: [
      { label: "1. Role Auth", detail: "Allocator signed", state: "pass" },
      { label: "2. Cap & Util Guard", detail: "64% <= 90% max", state: "pass" },
      { label: "3. Virtual Offset", detail: "Share math intact", state: "pass" },
      { label: "4. HWM Accounting", detail: "Share price updated", state: "pass" },
    ],
  },
  overcap: {
    verdict: "Reverted: Cap Exceeded",
    variant: "danger",
    steps: [
      { label: "1. Role Auth", detail: "Allocator signed", state: "pass" },
      { label: "2. Cap & Util Guard", detail: "Exceeds cap limit", state: "block" },
      { label: "3. Virtual Offset", detail: "Tx aborted", state: "block" },
      { label: "4. HWM Accounting", detail: "No state change", state: "block" },
    ],
  },
  shock: {
    verdict: "Auto-Paused: >5% Deviation",
    variant: "danger",
    steps: [
      { label: "1. Role Auth", detail: "Automated monitor", state: "pass" },
      { label: "2. Rolling Price Anchor", detail: "+20% spike > 5% cap", state: "block" },
      { label: "3. Circuit Breaker", detail: "Vault auto-paused", state: "block" },
      { label: "4. Share Mint/Burn", detail: "Blocked atomically", state: "block" },
    ],
  },
  impaired: {
    verdict: "Unwound to Buffer",
    variant: "warning",
    steps: [
      { label: "1. Role Auth", detail: "Guardian invoked", state: "pass" },
      { label: "2. Cap & Util Guard", detail: "Marked Impaired", state: "unwind" },
      { label: "3. Virtual Offset", detail: "Excluded from NAV", state: "unwind" },
      { label: "4. HWM Accounting", detail: "Liquidity returned", state: "pass" },
    ],
  },
};

export function InteractiveSecurityPipeline() {
  const [scenario, setScenario] = useState<SecurityScenario>("normal");
  const [attackResults, setAttackResults] = useState<LiveAttackProbeResult[] | null>(null);
  const [attackRunning, setAttackRunning] = useState(false);
  const current = SCENARIO_DATA[scenario];

  async function handleRunAttackLab() {
    setAttackRunning(true);
    try {
      const res = await runLiveOnChainAttackLab("testnet");
      setAttackResults(res);
    } finally {
      setAttackRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={scenario} onValueChange={(v) => setScenario(v as SecurityScenario)}>
          <TabsList>
            <TabsTrigger value="normal">Normal Rebalance</TabsTrigger>
            <TabsTrigger value="overcap">Over-Cap</TabsTrigger>
            <TabsTrigger value="shock">Price Shock</TabsTrigger>
            <TabsTrigger value="impaired">Impaired Unwind</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={attackRunning}
            onClick={() => void handleRunAttackLab()}
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 font-mono text-xs font-semibold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {attackRunning ? "Probing Live Contracts..." : "Run Live On-Chain Attack Lab"}
          </button>

          <Badge variant={current.variant}>
            <TextMorph>{current.verdict}</TextMorph>
          </Badge>
        </div>
      </div>

      {attackResults && (
        <div className="rounded-xl border border-[var(--band-line)] bg-[#141210] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono text-xs font-semibold text-[#EFEBE5]">
              Live On-Chain Attack Lab ({attackResults.filter((r) => r.passed).length}/{attackResults.length} Blocked On-Chain, No Wallet Required)
            </div>
            <span className="font-mono text-[11px] text-[#ABA398]">
              Direct Soroban RPC simulateTransaction
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
            {attackResults.map((probe) => (
              <div
                key={probe.id}
                className="rounded-lg border border-[var(--band-line)] bg-[#1D1B18] p-3 font-mono text-[11px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#EFEBE5]">{probe.title}</span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      probe.passed
                        ? "bg-[var(--positive-soft)] text-[var(--positive)]"
                        : "bg-[var(--danger)]/20 text-[var(--danger)]"
                    }`}
                  >
                    {probe.passed ? "BLOCKED ON-CHAIN" : "UNEXPECTED"}
                  </span>
                </div>
                <div className="mt-1 text-[#ABA398]">
                  {probe.target} ({shortAddr(probe.contractId)}) · {probe.latencyMs}ms
                </div>
                <div className="mt-1 text-[var(--accent)]">{probe.expectedGuard}</div>
                <div className="mt-1 truncate text-[10px] text-[#8F8A83]" title={probe.rawOutcome}>
                  RPC: {probe.rawOutcome}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <SecurityGateSvg scenario={scenario} />

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={scenario}
          initial={{ opacity: 0, y: 6, filter: "blur(2px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -4, filter: "blur(2px)" }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {current.steps.map((step, idx) => {
            const Icon =
              step.state === "pass"
                ? ShieldCheck
                : step.state === "block"
                  ? ShieldAlert
                  : step.state === "unwind"
                    ? Activity
                    : Lock;
            const color =
              step.state === "pass"
                ? "var(--accent)"
                : step.state === "block"
                  ? "var(--danger)"
                  : "var(--warning)";

            return (
              <motion.div
                key={`${scenario}-${step.label}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: idx * 0.04, ease: [0.22, 1, 0.36, 1] }}
                className="rounded-xl border border-[var(--band-line)] bg-[#1D1B18] p-4 transition-[border-color,background-color] duration-150"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-[#EFEBE5]">
                    {step.label}
                  </span>
                  <Icon className="h-4 w-4" style={{ color }} />
                </div>
                <div
                  className="mt-3 font-mono text-xs font-medium"
                  style={{ color }}
                >
                  {step.detail}
                </div>
              </motion.div>
            );
          })}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

export function StrategyAllocationChart({
  venues = [],
  vault = null,
}: {
  venues?: VenueRiskInput[];
  vault?: LiveVaultState | null;
  variant?: "conservative" | "balanced" | "treasury";
}) {
  const total = vault && vault.totalAssets > 0 ? vault.totalAssets : 1;
  const active = venues.filter((v) => v.status === "Active" && v.realAssets > 0);
  const t1 = active.filter((v) => v.riskTier === 1);
  const t2 = active.filter((v) => v.riskTier !== 1);

  const sumAssets = (list: VenueRiskInput[]) =>
    list.reduce((acc, v) => acc + v.realAssets, 0);
  const weightedApy = (list: VenueRiskInput[]) => {
    const s = sumAssets(list);
    if (s <= 0) return "0.00%";
    const bps = list.reduce((acc, v) => acc + v.apyBps * v.realAssets, 0) / s;
    return `${(bps / 100).toFixed(2)}%`;
  };

  const t1Assets = sumAssets(t1);
  const t2Assets = sumAssets(t2);
  const idleAssets = vault?.idleAssets ?? 0;

  const rows = [
    ...(t1.length > 0
      ? [
          {
            name: t1.map((v) => shortVenueName(v.name)).join(" + "),
            pct: Math.round((t1Assets / total) * 100),
            apy: weightedApy(t1),
          },
        ]
      : []),
    ...(t2.length > 0
      ? [
          {
            name: t2.map((v) => shortVenueName(v.name)).join(" + "),
            pct: Math.round((t2Assets / total) * 100),
            apy: weightedApy(t2),
          },
        ]
      : []),
    {
      name: "Idle Buffer",
      pct: Math.round((idleAssets / total) * 100),
      apy: "Instant",
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
      {rows.map((r, i) => (
        <div
          key={r.name}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 transition-[border-color,background-color] duration-150"
        >
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate font-medium text-[var(--fg)]">{r.name}</span>
            <span className="shrink-0 font-mono text-xs text-[var(--muted)] tabular-nums">
              <span className="font-semibold text-[var(--fg)]">{r.pct}%</span> ({r.apy})
            </span>
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-xs bg-[var(--surface-subtle)]">
            <div
              className="h-full transition-[width] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]"
              style={{
                width: `${r.pct}%`,
                backgroundColor:
                  i === 0 ? "var(--accent)" : i === 1 ? "var(--positive)" : "var(--muted)",
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
