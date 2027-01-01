import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

export function TieringChapter() {
  return (
    <>
      <Card>
        <CardHeader className="border-b border-[var(--border)]">
          <CardTitle className="text-base">Quantitative 100-Point Venue Score</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Dimension</TableHead>
                <TableHead className="text-right">Points Lost</TableHead>
                <TableHead>When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[
                {
                  dim: "1. Utilization",
                  pts: "6 / 15 / 35",
                  desc: "Above 65%, above 80%, or above the venue's own ceiling.",
                },
                {
                  dim: "2. Backstop",
                  pts: "8 / 20",
                  desc: "Below 18%, or below 10%. A venue without a live reading loses 20.",
                },
                {
                  dim: "3. Two-asset pool",
                  pts: "20",
                  desc: "The position holds a second asset, so it can return less than was put in even when nothing breaks.",
                },
                {
                  dim: "4. Exit",
                  pts: "6 / 12",
                  desc: "Withdrawals are queued, or locked for a fixed term.",
                },
                {
                  dim: "5. Issuer",
                  pts: "10",
                  desc: "The issuer of the asset can claw it back.",
                },
              ].map((row) => (
                <TableRow key={row.dim}>
                  <TableCell className="font-medium text-[var(--fg)]">{row.dim}</TableCell>
                  <TableCell className="text-right font-mono text-[var(--accent)]">
                    {row.pts}
                  </TableCell>
                  <TableCell className="text-xs text-[var(--fg-body)]">{row.desc}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-[var(--border)]">
          <CardTitle className="text-base">Tier Weights & Hard Caps</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tier</TableHead>
                <TableHead className="text-right">Holds</TableHead>
                <TableHead className="text-right">APY Weight</TableHead>
                <TableHead className="text-right">Venue Cap</TableHead>
                <TableHead className="text-right">Max Util</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="font-semibold text-[var(--fg)]">Tier A</TableCell>
                <TableCell className="text-right font-mono">Lending</TableCell>
                <TableCell className="text-right font-mono text-[var(--accent)]">100%</TableCell>
                <TableCell className="text-right font-mono">20% to 40%</TableCell>
                <TableCell className="text-right font-mono">90.0%</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-semibold text-[var(--fg)]">Tier B</TableCell>
                <TableCell className="text-right font-mono">Lending, higher risk</TableCell>
                <TableCell className="text-right font-mono">85%</TableCell>
                <TableCell className="text-right font-mono">35%</TableCell>
                <TableCell className="text-right font-mono">90.0%</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-semibold text-[var(--fg)]">Tier C</TableCell>
                <TableCell className="text-right font-mono">Two-asset pools</TableCell>
                <TableCell className="text-right font-mono">70%</TableCell>
                <TableCell className="text-right font-mono">10% to 35%</TableCell>
                <TableCell className="text-right font-mono">85.0% to 90.0%</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-semibold text-[#F87171]">Impaired</TableCell>
                <TableCell className="text-right font-mono">Isolated venues</TableCell>
                <TableCell className="text-right font-mono">0%</TableCell>
                <TableCell className="text-right font-mono">0%</TableCell>
                <TableCell className="text-right font-mono">Unwind</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 p-5 text-sm leading-relaxed text-[var(--fg-body)]">
          <div className="font-semibold text-[var(--fg)]">When a Venue Goes Wrong</div>
          <p>
            The curator assigns the tier when a venue is added. If a venue's utilization passes its
            ceiling, the contract stops sending it new money. If something goes wrong at a venue,
            the Guardian sets the adapter to{" "}
            <span className="font-mono text-[var(--fg)]">Impaired</span> and triggers{" "}
            <span className="font-mono text-[var(--fg)]">emergency_unwind</span> with zero delay.
          </p>
        </CardContent>
      </Card>
    </>
  );
}
