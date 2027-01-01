import type { VenueRiskInput } from "../../lib/risk";
import { getRiskProfile, gradeBadgeVariant, RISK_GRAPH_PROFILES } from "../../lib/riskGraph";
import { getVenueLogoPath, ProtocolLogo } from "../ProtocolLogo";
import { Badge } from "../ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { ScrollArea, ScrollBar } from "../ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

interface RiskGraphChapterProps {
  venues: VenueRiskInput[];
}

export function RiskGraphChapter({ venues }: RiskGraphChapterProps) {
  return (
    <>
      <Card>
        <CardHeader className="border-b border-[var(--border)] pb-4">
          <CardTitle className="text-base">Five-Layer Dependency Framework</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 p-5 text-sm text-[var(--fg-body)]">
          <p>
            Every yield venue inherits risk from every component in its stack. Vane grades five
            layers independently from A+ to C. The grades are Vane's own view, not an outside rating
            or a forecast. Utilization and backstop count only where they are read live, which today
            means Blend:
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
            {[
              {
                layer: "1. Asset",
                desc: "Reserve backing, issuer auditability, and freeze/clawback flags.",
              },
              {
                layer: "2. Protocol",
                desc: "Smart contract audit history, formal invariants, and time in production.",
              },
              {
                layer: "3. Collateral",
                desc: "Over-collateralization ratios, asset quality, and backstop depth.",
              },
              {
                layer: "4. Oracle",
                desc: "Where the venue gets its prices: an oracle feed, or the pool itself.",
              },
              {
                layer: "5. Exit",
                desc: "Pool utilization vs hard ceiling, AMM depth, and epoch unwind latency.",
              },
            ].map((l) => (
              <div
                key={l.layer}
                className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-3"
              >
                <div className="font-mono text-xs font-semibold text-[var(--fg)]">{l.layer}</div>
                <p className="mt-1 text-xs leading-snug text-[var(--fg-body)]">{l.desc}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="border-b border-[var(--border)] pb-4">
          <CardTitle className="text-base">Active Protocol Risk Grade Matrix</CardTitle>
        </CardHeader>
        <ScrollArea className="w-full">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-4">Protocol</TableHead>
                <TableHead>Overall</TableHead>
                <TableHead>Asset / Protocol / Collateral / Oracle / Exit</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(venues.length > 0
                ? venues.map((v) =>
                    getRiskProfile(v.protocolTag, {
                      protocolTag: v.protocolTag,
                      name: v.name,
                      riskTier: v.riskTier,
                      utilizationBps: v.utilizationBps,
                      maxUtilBps: v.maxUtilBps,
                      backstopBps: v.backstopBps,
                      maxAllocationBps: v.maxAllocationBps,
                      status: v.status,
                    }),
                  )
                : Object.values(RISK_GRAPH_PROFILES)
              ).map((p) => (
                <TableRow key={p.name}>
                  <TableCell className="px-4">
                    <div className="flex items-center gap-2 whitespace-nowrap">
                      <ProtocolLogo src={getVenueLogoPath(p.name)} alt={p.name} size={18} />
                      <span className="text-xs font-semibold text-[var(--fg)]">{p.name}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={gradeBadgeVariant(p.grade)}>{p.grade}</Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-[var(--muted)] whitespace-nowrap">
                    {p.stack
                      .map(
                        (s) => `${s.layer === "Asset" ? "Asset" : s.layer.slice(0, 3)}: ${s.grade}`,
                      )
                      .join("  |  ")}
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
