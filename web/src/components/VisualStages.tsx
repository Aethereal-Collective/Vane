import { useState } from "react";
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
import { Activity, Lock, ShieldAlert, ShieldCheck } from "lucide-react";
import { Badge } from "./ui/badge";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import {
  evaluateVenueRisk,
  formatApy,
  formatUsd,
  type VenueRiskInput,
} from "../lib/risk";
import type { LiveVaultState } from "../lib/stellar";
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
  const idlePct = vault && vault.totalAssets > 0 ? (vault.idleAssets / vault.totalAssets) * 100 : 10;

  return (
    <div>
      <div className="border-b border-[var(--border)] px-4 pt-4 pb-4 sm:px-6">
        <HeroCircuitSvg venues={venues} totalAssets={total} idlePct={idlePct} />
      </div>

      <div className="space-y-4 px-4 py-5 sm:px-6">
        {/* Compact Vault Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <ProtocolLogo src={PROTOCOL_LOGOS.usdc} alt="USDC" size={24} />
            <span className="font-display text-sm font-semibold text-[var(--fg)]">
              Vane USDC Vault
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
                {vault ? ((vault.idleAssets / total) * 100).toFixed(1) : "10.0"}%)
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

        {/* Dense 2-Column Grid of All 10 Live Venues */}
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

const APY_DATA = [
  { name: "DeFindex", apy: 5.8, accent: false },
  { name: "Curve", apy: 6.4, accent: false },
  { name: "Blend V2", apy: 7.2, accent: true },
  { name: "Templar", apy: 7.5, accent: true },
  { name: "Spectra", apy: 8.4, accent: true },
  { name: "Zenex", apy: 11.2, accent: true },
];

export function ApySpreadChart() {
  return (
    <div className="h-[175px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={APY_DATA} margin={{ top: 14, right: 12, left: -18, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="name"
            tick={{ fill: "var(--muted)", fontSize: 11, fontFamily: "JetBrains Mono" }}
            axisLine={{ stroke: "var(--border)" }}
            tickLine={false}
          />
          <YAxis
            unit="%"
            domain={[0, 12]}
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
            {APY_DATA.map((entry) => (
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

const UTIL_ROWS = [
  { name: "Curve Stable Pool", util: 48.0, cap: 90 },
  { name: "Templar Precept", util: 58.0, cap: 90 },
  { name: "Blend FixedV2", util: 64.0, cap: 90 },
  { name: "Zenex Perps Vault", util: 71.0, cap: 80 },
];

export function UtilizationCeilingMonitor() {
  return (
    <div className="space-y-3 py-1">
      {UTIL_ROWS.map((row) => (
        <div key={row.name}>
          <div className="flex items-center justify-between font-mono text-xs">
            <span className="font-medium text-[var(--fg)]">{row.name}</span>
            <span className="text-[var(--muted)] tabular-nums">
              <span className="text-[var(--accent)] font-semibold">
                {row.util.toFixed(1)}%
              </span>{" "}
              / {row.cap}% cap
            </span>
          </div>
          <div className="relative mt-1.5 h-2.5 w-full overflow-hidden rounded-xs bg-[var(--surface-subtle)]">
            <div
              className="h-full bg-[var(--accent)]"
              style={{ width: `${row.util}%` }}
            />
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-[var(--warning)]"
              style={{ left: `${row.cap}%` }}
              title={`On-chain ceiling ${row.cap}%`}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

const FEE_DRAG_DATA = [
  { month: "M1", hwm: 1006, flat: 1004 },
  { month: "M3", hwm: 1018, flat: 1011 },
  { month: "M6", hwm: 1034, flat: 1020 },
  { month: "M9", hwm: 1051, flat: 1031 },
  { month: "M12", hwm: 1068, flat: 1043 },
];

export function FeeDragAreaChart() {
  return (
    <div className="h-[175px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={FEE_DRAG_DATA} margin={{ top: 14, right: 12, left: -10, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="month"
            tick={{ fill: "var(--muted)", fontSize: 11, fontFamily: "JetBrains Mono" }}
            axisLine={{ stroke: "var(--border)" }}
            tickLine={false}
          />
          <YAxis
            domain={[1000, 1080]}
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
  const current = SCENARIO_DATA[scenario];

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

        <Badge variant={current.variant}>{current.verdict}</Badge>
      </div>

      <SecurityGateSvg scenario={scenario} />

      <div
        key={scenario}
        className="animate-panel-enter grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        {current.steps.map((step) => {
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
            <div
              key={`${scenario}-${step.label}`}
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
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function StrategyAllocationChart({
  variant,
}: {
  variant: "conservative" | "balanced" | "treasury";
}) {
  const rows =
    variant === "conservative"
      ? [
          { name: "Templar + Blend + XOXNO", pct: 60, apy: "7.20%" },
          { name: "Curve + DeFindex", pct: 30, apy: "6.10%" },
          { name: "Idle Buffer", pct: 10, apy: "Instant" },
        ]
      : variant === "balanced"
        ? [
            { name: "Templar + Blend + Curve + XOXNO", pct: 55, apy: "7.15%" },
            { name: "Spectra + Aquarius + Soroswap", pct: 25, apy: "8.10%" },
            { name: "Zenex + AXIS + Idle Buffer", pct: 20, apy: "10.40%" },
          ]
        : [
            { name: "Spectra RWA + Curve Stable", pct: 50, apy: "7.40%" },
            { name: "Templar + Blend Institutional", pct: 35, apy: "7.35%" },
            { name: "Idle Buffer", pct: 15, apy: "Instant" },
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
