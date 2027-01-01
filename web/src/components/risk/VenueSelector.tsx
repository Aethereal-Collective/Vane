import { SPRING_SWAP } from "@/lib/ease";
import { motion } from "motion/react";
import type { Dispatch, SetStateAction } from "react";
import { Skeleton } from "skullet/react";
import { getPoolTvlUsd, shortVenueName, type VenueRiskInput } from "../../lib/risk";
import { getRiskProfile } from "../../lib/riskGraph";
import { getVenueLogoPath, ProtocolLogo } from "../ProtocolLogo";
import { gradeBadgeVariant } from "../../lib/riskGraph";
import { Badge } from "../ui/badge";

interface VenueSelectorProps {
  venues: VenueRiskInput[];
  selectedId: string;
  setSelectedId: Dispatch<SetStateAction<string>>;
}

export function VenueSelector({ venues, selectedId, setSelectedId }: VenueSelectorProps) {
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-[repeat(auto-fit,minmax(190px,1fr))]">
      {venues.length === 0
        ? [0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} loading={true}>
              <div className="flex h-[88px] items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold">Soroswap LP</div>
                  <div className="text-[11px] text-[var(--muted)]">Grade A · 92/100</div>
                </div>
                <span className="font-mono text-sm font-semibold">8.10%</span>
              </div>
            </Skeleton>
          ))
        : venues.map((v) => {
            const p = getRiskProfile(v.protocolTag, {
              protocolTag: v.protocolTag,
              name: v.name,
              riskTier: v.riskTier,
              utilizationBps: v.utilizationBps,
              maxUtilBps: v.maxUtilBps,
              backstopBps: v.backstopBps,
              maxAllocationBps: v.maxAllocationBps,
              status: v.status,
              poolTvlUsd: getPoolTvlUsd(v.protocolTag),
            });
            const active = v.id === selectedId;
            return (
              <motion.button
                key={v.id}
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => setSelectedId(v.id)}
                className={`relative flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors duration-150 ${
                  active
                    ? "border-[var(--accent)] bg-[var(--surface)]"
                    : "border-[var(--border)] bg-[var(--bg-2)] hover:bg-[var(--surface)]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="risk-selector-ring"
                    transition={SPRING_SWAP}
                    className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-[var(--accent)]/60"
                    aria-hidden="true"
                  />
                )}
                <div className="flex items-center gap-2 min-w-0">
                  <ProtocolLogo src={getVenueLogoPath(v.name)} alt={v.name} size={20} />
                  <span className="truncate text-xs font-semibold text-[var(--fg)]">
                    {shortVenueName(v.name)}
                  </span>
                </div>
                <Badge variant={gradeBadgeVariant(p.grade)}>{p.grade}</Badge>
              </motion.button>
            );
          })}
    </div>
  );
}
