import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";

export function FeesChapter() {
  return (
    <>
      <Card>
        <CardHeader className="border-b border-[var(--border)] pb-4">
          <CardTitle className="text-base">High-Water Mark Performance Fee</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 p-5 text-sm leading-relaxed text-[var(--fg-body)]">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
              <div className="text-xs text-[var(--muted)]">Deposit Fee</div>
              <div className="mt-1 font-mono text-xl font-semibold text-[var(--fg)]">0.00%</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
              <div className="text-xs text-[var(--muted)]">Withdrawal Fee</div>
              <div className="mt-1 font-mono text-xl font-semibold text-[var(--fg)]">0.00%</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
              <div className="text-xs text-[var(--muted)]">Performance Fee</div>
              <div className="mt-1 font-mono text-xl font-semibold text-[var(--accent)]">
                10.00% above HWM
              </div>
            </div>
          </div>
          <p className="text-xs leading-relaxed text-[var(--fg-body)]">
            When harvest_and_accrue() runs, fee shares are minted strictly on the positive delta
            between the current share price and the historical High-Water Mark. If the vault
            experiences a drawdown and later recovers, zero performance fee accrues until share
            price surpasses the prior peak.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-[var(--border)] pb-4">
          <CardTitle className="text-base">How Withdrawals Are Paid</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
            <div className="font-mono text-xs font-semibold text-[var(--positive)]">
              Direct withdrawal
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--fg-body)]">
              withdraw(user, shares) pays from cash, then pulls the rest from venues in Withdraw
              Queue order. Everything happens in one transaction, or nothing does.
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
            <div className="font-mono text-xs font-semibold text-[var(--accent)]">
              Queue, when venues are short of cash
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--fg-body)]">
              request_redeem(user, shares) holds your place, and the Allocator pays it with
              fulfill_redeem(user). You can cancel at any time. withdraw_degraded(user, shares, min)
              skips a broken venue and pays your share of the rest.
            </p>
          </div>
        </CardContent>
      </Card>
    </>
  );
}
