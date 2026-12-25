import { useMemo } from "react";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Input } from "./ui/input";
import { Separator } from "./ui/separator";
import { Slider } from "./ui/slider";
import { formatApy, formatUsd, type VenueRiskInput } from "../lib/risk";
import type { LiveVaultState } from "../lib/stellar";

interface RoutingSimulatorProps {
  vault: LiveVaultState | null;
  venues: VenueRiskInput[];
  blendedApyBps: number;
  simAmount: string;
  onSimAmountChange: (v: string) => void;
  onOpenVaults: () => void;
}

const PRESETS = [
  { label: "$100", value: 100 },
  { label: "$1K", value: 1000 },
  { label: "$10K", value: 10000 },
  { label: "$50K", value: 50000 },
];

const SEGMENT_COLORS = [
  "var(--accent)",
  "var(--positive)",
  "var(--warning)",
  "var(--muted)",
];

export function RoutingSimulator({
  vault,
  venues,
  blendedApyBps,
  simAmount,
  onSimAmountChange,
  onOpenVaults,
}: RoutingSimulatorProps) {
  const parsedAmount = useMemo(() => {
    const n = parseFloat(simAmount);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [simAmount]);

  const annualYield = (parsedAmount * blendedApyBps) / 10_000;
  const monthlyYield = annualYield / 12;

  const segments = useMemo(() => {
    const total = vault?.totalAssets || 0;
    if (total <= 0 || venues.length === 0) {
      return [];
    }
    const list = venues.map((v, idx) => {
      const pct = (v.realAssets / total) * 100;
      const allocated = (parsedAmount * v.realAssets) / total;
      return {
        id: v.id,
        name: v.name,
        pct,
        allocated,
        color: SEGMENT_COLORS[idx % SEGMENT_COLORS.length],
      };
    });

    const idleAssets = vault?.idleAssets || 0;
    const idlePct = (idleAssets / total) * 100;
    list.push({
      id: "idle-buffer",
      name: "Idle Liquidity Buffer",
      pct: idlePct,
      allocated: (parsedAmount * idleAssets) / total,
      color: "var(--border-strong)",
    });

    return list;
  }, [vault, venues, parsedAmount]);

  return (
    <Card style={{ boxShadow: "var(--shadow-md)" }}>
      <CardHeader className="flex flex-row items-center justify-between border-b border-[var(--border)] pb-4">
        <CardTitle className="text-sm">Routing &amp; Yield Simulator</CardTitle>
        <Badge variant="positive">Net {formatApy(blendedApyBps)} APY</Badge>
      </CardHeader>

      <CardContent className="pt-5">
        <div className="flex items-center justify-between text-xs text-[var(--muted)]">
          <span>Simulated Deposit (USD)</span>
          <div className="flex gap-1.5">
            {PRESETS.map((p) => (
              <Button
                key={p.value}
                type="button"
                size="sm"
                variant={Number(simAmount) === p.value ? "default" : "secondary"}
                onClick={() => onSimAmountChange(String(p.value))}
                className="h-6 px-2 font-mono text-xs"
              >
                {p.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="relative mt-2.5 flex items-center">
          <span className="pointer-events-none absolute left-3.5 font-mono text-base font-semibold text-[var(--muted)]">
            $
          </span>
          <Input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            aria-label="Simulated deposit amount in USD"
            value={simAmount}
            onChange={(e) => {
              const cleaned = e.target.value.replace(/,/g, ".").replace(/[^0-9.]/g, "");
              const [head, ...rest] = cleaned.split(".");
              onSimAmountChange(rest.length > 0 ? `${head}.${rest.join("")}` : head);
            }}
            className="pl-7 pr-16 text-xl"
            placeholder="1000"
          />
          <span className="pointer-events-none absolute right-3.5 font-mono text-xs font-medium text-[var(--muted)]">
            USDC
          </span>
        </div>

        <div className="mt-4 px-0.5">
          <Slider
            aria-label="Deposit amount slider"
            min={100}
            max={100000}
            step={100}
            value={[Math.min(100000, Math.max(100, parsedAmount || 100))]}
            onValueChange={([v]) => onSimAmountChange(String(v))}
          />
        </div>

        <div className="mt-4 grid grid-cols-2 gap-4 rounded-lg bg-[var(--surface-subtle)] p-3.5">
          <div>
            <div className="text-xs text-[var(--muted)]">Projected Annual Yield</div>
            <div className="mt-1 font-mono text-lg font-semibold text-[var(--positive)] tabular-nums whitespace-nowrap">
              +{formatUsd(Math.round(annualYield * 10_000_000))}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--muted)]">Estimated Monthly</div>
            <div className="mt-1 font-mono text-lg font-semibold text-[var(--fg)] tabular-nums whitespace-nowrap">
              +{formatUsd(Math.round(monthlyYield * 10_000_000))}
            </div>
          </div>
        </div>

        <Separator className="my-4" />

        <div>
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span>Live On-Chain Allocation Split</span>
            <span className="font-mono">100.0%</span>
          </div>

          <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-sm bg-[var(--surface-subtle)]">
            {segments.map((seg) => (
              <motion.div
                key={seg.id}
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  width: `${Math.max(seg.pct, 0)}%`,
                  backgroundColor: seg.color,
                  transformOrigin: "left center",
                }}
                title={`${seg.name}: ${seg.pct.toFixed(1)}%`}
              />
            ))}
          </div>

          <div className="mt-3.5 space-y-2">
            {segments.map((seg) => (
              <div
                key={seg.id}
                className="flex items-center justify-between text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-xs"
                    style={{ backgroundColor: seg.color }}
                  />
                  <span className="truncate text-[var(--fg-body)] font-medium">
                    {seg.name}
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                  <span className="text-[var(--muted)]">{seg.pct.toFixed(1)}%</span>
                  <span className="text-[var(--fg)] font-medium w-24 text-right">
                    {formatUsd(Math.round(seg.allocated * 10_000_000))}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <Button
          type="button"
          onClick={onOpenVaults}
          className="mt-5 w-full"
          size="lg"
        >
          Deposit Into Curated Vault
          <ArrowRight className="h-4 w-4" />
        </Button>
      </CardContent>
    </Card>
  );
}
