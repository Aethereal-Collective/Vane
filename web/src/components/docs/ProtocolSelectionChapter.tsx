import type { VenueRiskInput } from "../../lib/risk";
import { getRiskProfile } from "../../lib/riskGraph";
import { getVenueLogoPath, ProtocolLogo } from "../ProtocolLogo";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

interface ProtocolSelectionChapterProps {
  venues: VenueRiskInput[];
}

export function ProtocolSelectionChapter({ venues }: ProtocolSelectionChapterProps) {
  return (
    <>
      <Card>
        <CardHeader className="border-b border-[var(--border)]">
          <CardTitle className="text-base">5-Gate Onboarding Framework</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
          {[
            {
              gate: "Gate 1 · Closed-Loop Adapter",
              text: "Adapter must only accept deposits from and return funds to VaneRouter. Arbitrary external calls are forbidden.",
            },
            {
              gate: "Gate 2 · Real Yield Source",
              text: "Yield must derive from verifiable borrower interest or swap fees, never inflationary token emissions alone.",
            },
            {
              gate: "Gate 3 · Backstop & Solvency",
              text: "Venue must maintain isolated pool accounting or explicit first-loss backstop reserves against bad debt.",
            },
            {
              gate: "Gate 4 · Price Source",
              text: "Lending pools must use an oracle feed. Two-asset pools are priced from their own reserves, so they get the lowest tier and a deposit is refused when the price has just moved.",
            },
            {
              gate: "Gate 5 · Exit Rehearsal",
              text: "A rehearsed deposit and full withdrawal must return at least 99% before any money goes in.",
            },
          ].map((g) => (
            <div
              key={g.gate}
              className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4"
            >
              <div className="font-mono text-xs font-semibold text-[var(--accent)]">{g.gate}</div>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--fg-body)]">{g.text}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-[var(--border)]">
          <CardTitle className="text-base">Active Venue Due-Diligence Rationale</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Protocol</TableHead>
                <TableHead>Tier</TableHead>
                <TableHead className="text-right">Cap</TableHead>
                <TableHead>Yield Source & Selection Reason</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(() => {
                const RATIONALE_BY_TAG: Record<string, string> = {
                  blend:
                    "Isolated Blend lending pool with a BLND backstop. Its rate is read live, and its cap shrinks as utilization rises and is 0% above 90%.",
                  defindex:
                    "Automated PaltaLabs Soroban vault with liquid reserve shares and instant single-sided redemptions.",
                  soroswap:
                    "Constant-product pool that earns swap fees and exits at once. It holds two assets, so its value can fall.",
                  soroswap_b:
                    "Second constant-product pool with a different pair asset. It holds two assets, so its value can fall.",
                  aquarius:
                    "Low-slippage Stellar stableswap pool with single-coin exit; capped to match pool depth.",
                };
                if (venues.length === 0) {
                  return (
                    <TableRow>
                      <TableCell
                        colSpan={4}
                        className="px-4 py-6 text-center font-mono text-xs text-[var(--muted)]"
                      >
                        Syncing live Stellar adapters...
                      </TableCell>
                    </TableRow>
                  );
                }
                return venues.map((v) => {
                  const profile = getRiskProfile(v.protocolTag);
                  const reason =
                    RATIONALE_BY_TAG[v.protocolTag.toLowerCase()] ??
                    `${profile.stack.map((s) => `${s.layer}: ${s.entity}`).join(" · ")}.`;
                  return (
                    <TableRow key={v.id}>
                      <TableCell className="whitespace-nowrap font-medium text-[var(--fg)]">
                        <div className="flex items-center gap-2">
                          <ProtocolLogo src={getVenueLogoPath(v.name)} alt={v.name} size={20} />
                          <span>{v.name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-xs">
                        Tier {v.riskTier === 1 ? "A" : v.riskTier === 2 ? "B" : "C"}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-[var(--accent)]">
                        {v.status === "Active"
                          ? `${(v.maxAllocationBps / 100).toFixed(0)}%`
                          : v.status}
                      </TableCell>
                      <TableCell className="text-xs leading-relaxed text-[var(--fg-body)]">
                        {reason}
                      </TableCell>
                    </TableRow>
                  );
                });
              })()}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
