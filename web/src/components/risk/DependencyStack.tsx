import { TextMorph } from "@/components/motion/text-morph";
import { Lock, ShieldCheck } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { getPoolTvlUsd, type VenueRiskInput } from "../../lib/risk";
import { getRiskProfile, gradeBadgeVariant } from "../../lib/riskGraph";
import { getVenueLogoPath, ProtocolLogo } from "../ProtocolLogo";
import { Badge } from "../ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";

interface DependencyStackProps {
  selectedId: string;
  venues: VenueRiskInput[];
}

export function DependencyStack({ selectedId, venues }: DependencyStackProps) {
  const selectedVenue = venues.find((v) => v.id === selectedId);
  const profile = getRiskProfile(
    selectedVenue?.protocolTag ?? "blend",
    selectedVenue
      ? {
          protocolTag: selectedVenue.protocolTag,
          name: selectedVenue.name,
          riskTier: selectedVenue.riskTier,
          utilizationBps: selectedVenue.utilizationBps,
          maxUtilBps: selectedVenue.maxUtilBps,
          backstopBps: selectedVenue.backstopBps,
          maxAllocationBps: selectedVenue.maxAllocationBps,
          status: selectedVenue.status,
          poolTvlUsd: getPoolTvlUsd(selectedVenue.protocolTag),
        }
      : undefined,
  );

  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
        <div className="flex items-center gap-3">
          <ProtocolLogo src={getVenueLogoPath(profile.name)} alt={profile.name} size={28} />
          <div>
            <CardTitle className="text-lg">
              <TextMorph>{profile.name}</TextMorph>
            </CardTitle>
            <div className="mt-0.5 font-mono text-xs text-[var(--muted)]">
              Graded by Vane, not by an outside agency
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant={gradeBadgeVariant(profile.grade)}>Grade {profile.grade}</Badge>
          <Badge variant="outline" className="font-mono text-xs">
            {(() => {
              const tagMap: Record<string, string> = {
                blend: "Blend v2.1",
                defindex: "DeFindex",
                aquarius: "Aquarius",
                soroswap: "Soroswap",
                soroswap_b: "Soroswap",
              };
              return `Live ${tagMap[profile.protocolTag] ?? "Soroban"} CPI`;
            })()}
          </Badge>
        </div>
      </CardHeader>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={selectedId}
          initial={{ opacity: 0, y: 8, filter: "blur(2px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -6, filter: "blur(2px)" }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          <CardContent className="space-y-5 p-5">
            {/* 5-Layer Dependency Stack */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
              {profile.stack.map((node, idx) => (
                <motion.div
                  key={node.layer}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, delay: idx * 0.035, ease: [0.22, 1, 0.36, 1] }}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-[var(--muted)]">{node.layer}</span>
                    <Badge variant={gradeBadgeVariant(node.grade)}>{node.grade}</Badge>
                  </div>
                  <div className="mt-2 text-xs font-semibold text-[var(--fg)]">{node.entity}</div>
                  <div className="mt-1 text-[11px] leading-snug text-[var(--fg-body)]">
                    {node.detail}
                  </div>
                </motion.div>
              ))}
            </div>

            {/* Contagion Dependencies & Closed-Loop Adapter Guarantees */}
            <div className="grid grid-cols-1 gap-4 border-t border-[var(--border)] pt-4 md:grid-cols-2">
              <div>
                <div className="text-xs font-medium text-[var(--muted)]">
                  Contagion Dependencies
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {profile.dependsOn.map((dep) => (
                    <Badge key={dep} variant="outline" className="font-mono text-xs">
                      {dep}
                    </Badge>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-[var(--muted)]">
                  Closed-Loop Adapter Guarantees
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-xs">
                  <div className="flex items-center gap-1.5 text-[var(--fg)]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[var(--positive)]" />
                    Receiver: Vault Only
                  </div>
                  <div className="flex items-center gap-1.5 text-[var(--fg)]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[var(--positive)]" />
                    Approval Reset: 0
                  </div>
                  <div className="flex items-center gap-1.5 text-[var(--fg)]">
                    <Lock className="h-3.5 w-3.5 text-[var(--positive)]" />
                    Arbitrary Calls: Blocked
                  </div>
                  <div className="flex items-center gap-1.5 text-[var(--fg)]">
                    <Lock className="h-3.5 w-3.5 text-[var(--positive)]" />
                    Rolling Anchor: +-5%
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
        </motion.div>
      </AnimatePresence>
    </Card>
  );
}
