import { ShieldCheck } from "lucide-react";
import { Card, CardHeader, CardTitle } from "../ui/card";
import { ScrollArea, ScrollBar } from "../ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

export function SecurityChapter() {
  return (
    <>
      <Card className="overflow-hidden">
        <CardHeader className="border-b border-[var(--border)] pb-4">
          <CardTitle className="text-base">Four-Role Isolation Matrix</CardTitle>
        </CardHeader>
        <ScrollArea className="w-full">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-4">Role</TableHead>
                <TableHead>Allowed On-Chain Actions</TableHead>
                <TableHead className="px-4">Explicitly Prohibited</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[
                {
                  role: "Owner",
                  allowed: "set_roles, submit_fee_increase, submit_upgrade, set_timelock",
                  blocked: "Cannot bypass closed-loop adapter receiver checks",
                },
                {
                  role: "Curator",
                  allowed:
                    "add_adapter, set_adapter_caps, set_supply_queue, set_min_exit_bps, set_max_price_deviation_bps",
                  blocked: "Cannot withdraw user funds or mint fee shares arbitrarily",
                },
                {
                  role: "Allocator",
                  allowed:
                    "rebalance, route_to and force_deallocate between approved adapters, within caps",
                  blocked: "Cannot add adapters, raise caps, or change fee recipient",
                },
                {
                  role: "Guardian",
                  allowed:
                    "emergency_pause, mark_impaired_and_unwind, revoke_pending_cap, revoke_pending_upgrade",
                  blocked: "Cannot deploy idle funds into new strategies",
                },
              ].map((row) => (
                <TableRow key={row.role}>
                  <TableCell className="px-4 font-mono text-xs font-semibold text-[var(--fg)] whitespace-nowrap">
                    {row.role}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-[var(--fg-body)]">
                    {row.allowed}
                  </TableCell>
                  <TableCell className="px-4 text-xs text-[var(--muted)]">{row.blocked}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      </Card>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--fg)]">
            <ShieldCheck className="h-4 w-4 text-[var(--positive)]" />
            Rolling Price Anchor (+/-5%)
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[var(--fg-body)]">
            Every state-changing lifecycle call validates share price against the stored rolling
            anchor. Deviations above 500 bps or zero-value reads trigger CircuitBreakerTripped and
            auto-pause the vault.
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--fg)]">
            <ShieldCheck className="h-4 w-4 text-[var(--positive)]" />
            Closed-Loop Adapter Invariants
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[var(--fg-body)]">
            Each adapter locks its withdrawal receiver strictly to VaneRouter, rejects arbitrary
            external calls, and resets token approvals to zero immediately after execution.
          </p>
        </Card>
      </div>
    </>
  );
}
