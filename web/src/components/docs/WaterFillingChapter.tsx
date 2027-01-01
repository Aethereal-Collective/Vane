import { formatApy, formatCompactUsd, getPoolTvlUsd, type VenueRiskInput } from "../../lib/risk";
import { getVenueLogoPath, ProtocolLogo } from "../ProtocolLogo";
import { Badge } from "../ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { ScrollArea, ScrollBar } from "../ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

interface WaterFillingChapterProps {
  venues: VenueRiskInput[];
}

export function WaterFillingChapter({ venues }: WaterFillingChapterProps) {
  return (
    <>
      <Card>
        <CardHeader className="border-b border-[var(--border)] pb-4">
          <CardTitle className="text-base">Marginal Risk-Adjusted APY Formula</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 p-5">
          <p className="text-sm leading-relaxed text-[var(--fg-body)]">
            Large inflows dilute pool yields. Vane models yield dilution and risk tiering
            simultaneously using an iterative Water-Filling loop in 25 bps allocation slices:
          </p>
          <div className="rounded-xl border border-[var(--border)] bg-[#0C0A08] p-4 font-mono text-xs text-[#E4F222]">
            Marginal_APY(v) = (Base_APY(v) * Tier_Weight(v)) * Pool_TVL(v) / (Pool_TVL(v) +
            Allocated_Flow(v))
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              {
                tier: "Tier A (Core)",
                weight: "1.00x",
                cap: "On-chain per-venue cap",
                desc: "Over-collateralized lending pools and lending vaults.",
              },
              {
                tier: "Tier B (Lending)",
                weight: "0.85x",
                cap: "On-chain per-venue cap",
                desc: "Lending pools with thinner backstops or higher utilization.",
              },
              {
                tier: "Tier C (Two-asset)",
                weight: "0.70x",
                cap: "On-chain per-venue cap",
                desc: "Two-asset pools, whose value can fall with the other asset.",
              },
            ].map((t) => (
              <div
                key={t.tier}
                className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-3.5"
              >
                <div className="flex items-center justify-between font-mono text-xs">
                  <span className="font-semibold text-[var(--fg)]">{t.tier}</span>
                  <span className="text-[var(--accent)]">{t.weight}</span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-[var(--muted)]">{t.cap}</div>
                <p className="mt-1.5 text-xs text-[var(--fg-body)]">{t.desc}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="border-b border-[var(--border)] pb-4">
          <CardTitle className="text-base">Live Venue Depth, APY &amp; Hard Caps</CardTitle>
        </CardHeader>
        <ScrollArea className="w-full">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-4">Protocol</TableHead>
                <TableHead>Tier</TableHead>
                <TableHead>Base APY</TableHead>
                <TableHead>Pool TVL</TableHead>
                <TableHead>Hard Cap</TableHead>
                <TableHead className="px-4 text-right">Exit Profile</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {venues.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="px-4">
                    <div className="flex items-center gap-2 whitespace-nowrap">
                      <ProtocolLogo src={getVenueLogoPath(v.name)} alt={v.name} size={18} />
                      <span className="text-xs font-semibold text-[var(--fg)]">{v.name}</span>
                      {v.status !== "Active" && <Badge variant="danger">{v.status}</Badge>}
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    Tier {v.riskTier === 1 ? "A" : v.riskTier === 2 ? "B" : "C"}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-[var(--positive)] tabular-nums">
                    {formatApy(v.apyBps)}
                  </TableCell>
                  <TableCell className="font-mono text-xs tabular-nums">
                    {(() => {
                      const tvl = getPoolTvlUsd(v.protocolTag);
                      return tvl !== null ? formatCompactUsd(tvl) : "n/a";
                    })()}
                  </TableCell>
                  <TableCell className="font-mono text-xs tabular-nums">
                    {(v.maxAllocationBps / 100).toFixed(0)}%
                  </TableCell>
                  <TableCell className="px-4 text-right font-mono text-xs text-[var(--muted)]">
                    {v.exitProfile}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      </Card>
    </>
  );
}
