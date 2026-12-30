import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { NumberTicker } from "@/components/motion/number-ticker";
import { SPRING_SWAP } from "@/lib/ease";
import { VAULTS, type VaultRegistryEntry } from "../lib/config";
import {
  formatApy,
  formatVaultAmount,
  getVenueYieldSplit,
  shortVenueName,
  type VenueRiskInput,
} from "../lib/risk";
import type { LiveVaultState } from "../lib/stellar";
import { VenueRiskTable } from "./VenueRiskTable";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

interface VaultBreakdownPanelProps {
  activeVault?: VaultRegistryEntry;
  vault: LiveVaultState | null;
  venues: VenueRiskInput[];
  blendedApyBps: number;
  explorerContractBase: string;
  compactNumbers: boolean;
}

type BreakdownGroup = "venue" | "tier" | "exit";

const SLICE_COLORS = [
  "#E4F222",
  "#556200",
  "#7C8A1A",
  "#8F8A83",
  "#4B4845",
  "#2A2622",
];

export function VaultBreakdownPanel({
  activeVault = VAULTS.usdc,
  vault,
  venues,
  blendedApyBps,
  explorerContractBase,
  compactNumbers,
}: VaultBreakdownPanelProps) {
  const [groupBy, setGroupBy] = useState<BreakdownGroup>("venue");
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);

  const totalAssets = vault?.totalAssets ?? 0;

  const slices = useMemo(() => {
    const active = venues.filter((v) => v.realAssets > 0);
    if (groupBy === "venue") {
      const sorted = [...active].sort((a, b) => b.realAssets - a.realAssets);
      const top = sorted.slice(0, 5).map((v) => ({
        label: shortVenueName(v.name),
        assets: v.realAssets,
        apyBps: v.apyBps,
      }));
      const rest = sorted.slice(5);
      if (rest.length > 0) {
        const restAssets = rest.reduce((acc, v) => acc + v.realAssets, 0);
        const restWeightedApy =
          restAssets > 0
            ? Math.round(rest.reduce((acc, v) => acc + v.apyBps * v.realAssets, 0) / restAssets)
            : 0;
        top.push({
          label: `Other ${rest.length} Venues`,
          assets: restAssets,
          apyBps: restWeightedApy,
        });
      }
      if ((vault?.idleAssets ?? 0) > 0) {
        top.push({
          label: "Idle Buffer",
          assets: vault!.idleAssets,
          apyBps: 0,
        });
      }
      return top;
    }

    if (groupBy === "tier") {
      const tiers = [1, 2, 3].map((t) => {
        const list = active.filter((v) => v.riskTier === t);
        const assets = list.reduce((acc, v) => acc + v.realAssets, 0);
        const apyBps =
          assets > 0
            ? Math.round(list.reduce((acc, v) => acc + v.apyBps * v.realAssets, 0) / assets)
            : 0;
        const label =
          t === 1 ? "Tier A Lending" : t === 2 ? "Tier B Lending" : "Tier C Two-asset";
        return { label, assets, apyBps };
      });
      if ((vault?.idleAssets ?? 0) > 0) {
        tiers.push({ label: "Idle Buffer", assets: vault!.idleAssets, apyBps: 0 });
      }
      return tiers.filter((s) => s.assets > 0);
    }

    const profiles: Array<"Instant" | "Fixed-Term" | "Queued"> = [
      "Instant",
      "Fixed-Term",
      "Queued",
    ];
    const items: Array<{ label: string; assets: number; apyBps: number }> = profiles.map((p) => {
      const list = active.filter((v) => v.exitProfile === p);
      const assets = list.reduce((acc, v) => acc + v.realAssets, 0);
      const apyBps =
        assets > 0
          ? Math.round(list.reduce((acc, v) => acc + v.apyBps * v.realAssets, 0) / assets)
          : 0;
      return { label: p, assets, apyBps };
    });
    if ((vault?.idleAssets ?? 0) > 0) {
      items.push({ label: "Idle Buffer", assets: vault!.idleAssets, apyBps: 0 });
    }
    return items.filter((s) => s.assets > 0);
  }, [groupBy, venues, vault]);

  const fmtAmt = (raw: number) =>
    formatVaultAmount(raw, {
      unitPrefix: activeVault.unitPrefix,
      assetSymbol: activeVault.assetSymbol,
      compact: compactNumbers,
    });

  const yieldSplitSummary = useMemo(() => {
    if (totalAssets <= 0) return { baseApyBps: 0, rewardApyBps: 0 };
    let baseWeighted = 0;
    let rewardWeighted = 0;
    for (const v of venues) {
      if (v.realAssets <= 0) continue;
      const split = getVenueYieldSplit(v);
      baseWeighted += split.baseApyBps * v.realAssets;
      rewardWeighted += split.rewardApyBps * v.realAssets;
    }
    return {
      baseApyBps: Math.round(baseWeighted / totalAssets),
      rewardApyBps: Math.round(rewardWeighted / totalAssets),
    };
  }, [venues, totalAssets]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div>
            <CardTitle className="text-base">Capital Breakdown</CardTitle>
            <div className="mt-0.5 text-xs text-[var(--fg-body)]">
              Live allocation grouped by protocol venue, risk tier, or exit profile.
            </div>
          </div>

          <div className="inline-flex max-w-full flex-nowrap overflow-x-auto scrollbar-hide whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5 font-mono text-xs">
            {(
              [
                { id: "venue", label: "By Venue" },
                { id: "tier", label: "By Risk Tier" },
                { id: "exit", label: "By Exit Profile" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setGroupBy(opt.id)}
                className={`relative shrink-0 rounded-md px-2.5 py-1 transition-colors ${
                  groupBy === opt.id
                    ? "font-semibold text-[var(--fg)]"
                    : "text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
              >
                {groupBy === opt.id && (
                  <motion.span
                    layoutId="breakdown-group-pill"
                    transition={SPRING_SWAP}
                    className="absolute inset-0 rounded-md bg-[var(--surface)] shadow-xs"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{opt.label}</span>
              </button>
            ))}
          </div>
        </CardHeader>

        <CardContent className="p-5">
          <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-12">
            <div className="relative h-[200px] md:col-span-4">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={slices}
                    dataKey="assets"
                    nameKey="label"
                    innerRadius={62}
                    outerRadius={88}
                    paddingAngle={2}
                    stroke="none"
                    isAnimationActive={true}
                    animationDuration={360}
                    animationEasing="ease-out"
                    onMouseEnter={(_, idx) => setHoveredLabel(slices[idx]?.label ?? null)}
                    onMouseLeave={() => setHoveredLabel(null)}
                  >
                    {slices.map((s, idx) => {
                      const dimmed = hoveredLabel !== null && hoveredLabel !== s.label;
                      return (
                        <Cell
                          key={s.label}
                          fill={SLICE_COLORS[idx % SLICE_COLORS.length]}
                          fillOpacity={dimmed ? 0.35 : 1}
                          style={{ transition: "fill-opacity 180ms ease" }}
                        />
                      );
                    })}
                  </Pie>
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
                    formatter={(value: unknown) => [fmtAmt(Number(value)), "Allocated"]}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 leading-none">
                <div className="font-mono text-[10px] tracking-wider text-[var(--muted)]">
                  Est. Net APY
                </div>
                <div className="font-mono text-base font-semibold text-[var(--fg)]">
                  <NumberTicker
                    value={blendedApyBps / 100}
                    decimals={2}
                    suffix="%"
                    startOnView={false}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2 md:col-span-8">
              <AnimatePresence mode="popLayout" initial={false}>
                {slices.map((s, idx) => {
                  const sharePct = totalAssets > 0 ? (s.assets / totalAssets) * 100 : 0;
                  const contribApyPct =
                    totalAssets > 0 ? (s.apyBps / 100) * (s.assets / totalAssets) : 0;
                  const isDimmed = hoveredLabel !== null && hoveredLabel !== s.label;
                  return (
                    <motion.div
                      key={`${groupBy}-${s.label}`}
                      layout
                      initial={{ opacity: 0, y: 6, scale: 0.985 }}
                      animate={{ opacity: isDimmed ? 0.45 : 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.985 }}
                      transition={{
                        duration: 0.22,
                        delay: idx * 0.025,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                      whileHover={{ x: 2 }}
                      onMouseEnter={() => setHoveredLabel(s.label)}
                      onMouseLeave={() => setHoveredLabel(null)}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-xs transition-colors hover:border-[var(--border-strong)]"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="font-mono text-[11px] text-[var(--muted)]">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-sm"
                          style={{ backgroundColor: SLICE_COLORS[idx % SLICE_COLORS.length] }}
                        />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[var(--fg)]">{s.label}</div>
                          <div className="font-mono text-[10px] text-[var(--accent)] tabular-nums">
                            +{contribApyPct.toFixed(2)}% net contrib
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 font-mono tabular-nums whitespace-nowrap">
                        <span className="text-[var(--muted)]">{formatApy(s.apyBps)}</span>
                        <span className="text-[var(--fg)]">{fmtAmt(s.assets)}</span>
                        <span className="w-11 text-right font-semibold text-[var(--fg)]">
                          {sharePct.toFixed(1)}%
                        </span>
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 font-mono text-xs">
            <span className="text-[var(--muted)]">Yield Attribution</span>
            <div className="flex flex-wrap items-center gap-4 tabular-nums">
              <span>
                <span className="text-[var(--muted)]">Base APY </span>
                <span className="font-semibold text-[var(--fg)]">
                  {formatApy(yieldSplitSummary.baseApyBps)}
                </span>
              </span>
              <span>
                <span className="text-[var(--muted)]">Reward APY </span>
                <span className="font-semibold text-[var(--accent)]">
                  {formatApy(yieldSplitSummary.rewardApyBps)}
                </span>
              </span>
              <span>
                <span className="text-[var(--muted)]">Net </span>
                <span className="font-semibold text-[var(--positive)]">
                  {formatApy(blendedApyBps)}
                </span>
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      <VenueRiskTable
        activeVault={activeVault}
        vault={vault}
        venues={venues}
        explorerContractBase={explorerContractBase}
        compact
      />
    </div>
  );
}
