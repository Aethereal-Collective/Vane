import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import {
  computeWaterFillingAllocation,
  formatApy,
  formatUsd,
  type VenueRiskInput,
} from "../lib/risk";
import type { LiveVaultState } from "../lib/stellar";
import { VaneLogo } from "./VaneLogo";
import { FlowConnectorSvg, SingleRailSvg } from "./SvgAnimations";
import { PROTOCOL_LOGOS, ProtocolLogo, getVenueLogoPath } from "./ProtocolLogo";

interface AnimatedRoutingFlowProps {
  vault: LiveVaultState | null;
  venues: VenueRiskInput[];
  simAmount: number;
}

export function AnimatedRoutingFlow({
  vault,
  venues,
  simAmount,
}: AnimatedRoutingFlowProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const routes = useMemo(() => {
    const wf = computeWaterFillingAllocation(
      venues,
      simAmount,
      vault?.idleBufferBps ?? 1000
    );
    const list = wf.entries.map((e) => ({
      id: e.venue.id,
      name: e.venue.name,
      tag: `#${e.supplyQueueRank} · ${formatApy(e.marginalApyBps)}`,
      pct: e.allocatedPct,
      usd: e.allocatedUsd,
    }));

    list.push({
      id: "idle-buffer",
      name: "Idle Buffer",
      tag: "Instant Exit",
      pct: wf.idlePct,
      usd: wf.idleUsd,
    });

    return list;
  }, [vault?.idleBufferBps, venues, simAmount]);

  const foundIdx = hoveredId ? routes.findIndex((r) => r.id === hoveredId) : -1;
  const hoveredIndex = foundIdx >= 0 ? foundIdx : null;

  return (
    <Card className="overflow-hidden">
      <CardHeader className="border-b border-[var(--border)] pb-4">
        <CardTitle className="text-xl">Water-Filling Routing ({venues.length} Venues)</CardTitle>
      </CardHeader>

      <CardContent className="p-6">
        <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12">
          {/* Left: Deposit Node */}
          <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-2)] p-4 lg:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[var(--muted)]">Deposit</span>
              <ProtocolLogo src={PROTOCOL_LOGOS.usdc} alt="USDC" size={22} />
            </div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-[var(--fg)] tabular-nums">
              {formatUsd(Math.round(simAmount * 10_000_000))}
            </div>
            <div className="mt-1 font-mono text-xs text-[var(--accent)]">USDC</div>
          </div>

          {/* Animated Rail 1 */}
          <div className="hidden items-center justify-center lg:col-span-1 lg:flex">
            <SingleRailSvg />
          </div>

          {/* Center: Vane Router */}
          <div className="rounded-xl border-2 border-[var(--accent)] bg-[var(--accent-soft)] p-4 text-center lg:col-span-2">
            <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--surface)]">
              <VaneLogo className="h-5 w-5" />
            </div>
            <div className="mt-2.5 font-display text-sm font-semibold text-[var(--fg)]">
              Vane Router
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-[var(--accent-ink)]">
              Marginal APY
            </div>
          </div>

          {/* Animated 1-to-N Connector */}
          <div className="hidden items-stretch justify-center lg:col-span-1 lg:flex">
            <FlowConnectorSvg hoveredIndex={hoveredIndex} count={routes.length} />
          </div>

          {/* Right: Live Yield Venues + Idle Buffer in adaptive grid */}
          <div
            className={`grid grid-cols-1 gap-2 lg:col-span-6 ${
              routes.length <= 4 ? "" : "sm:grid-cols-2"
            }`}
          >
            {routes.map((route) => {
              const isDimmed = hoveredId !== null && hoveredId !== route.id;

              return (
                <div
                  key={route.id}
                  onMouseEnter={() => setHoveredId(route.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  style={{ opacity: isDimmed ? 0.45 : 1 }}
                  className="cursor-pointer rounded-xl border border-[var(--border-strong)] bg-[var(--bg-2)] px-3 py-2.5 transition-opacity"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <ProtocolLogo src={getVenueLogoPath(route.name)} alt={route.name} size={20} />
                      <span className="truncate text-xs font-semibold text-[var(--fg)]">
                        {route.name}
                      </span>
                    </div>
                    <span className="font-mono text-xs font-semibold text-[var(--fg)] tabular-nums shrink-0">
                      {formatUsd(Math.round(route.usd * 10_000_000))}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between font-mono text-[11px] text-[var(--muted)]">
                    <span>{route.tag}</span>
                    <span>{route.pct.toFixed(1)}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
