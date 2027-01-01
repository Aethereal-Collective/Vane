import type { LegalDocId } from "../LegalPortal";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";

interface GovernanceLegalChapterProps {
  onOpenLegal: ((doc: LegalDocId) => void) | undefined;
}

export function GovernanceLegalChapter({ onOpenLegal }: GovernanceLegalChapterProps) {
  return (
    <>
      <Card>
        <CardHeader className="border-b border-[var(--border)]">
          <CardTitle className="text-base">Role Isolation & On-Chain Exploit Hardening</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 p-5 text-sm leading-relaxed text-[var(--fg-body)]">
          <p>
            Vane separates operational authority across four distinct on-chain roles so no single
            compromised key can drain depositor principal or bypass risk limits:
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              {
                title: "Owner (2-Step Transfer)",
                body: "Manages non-custodial role assignments via propose_owner -> accept_owner and timelock increases. Timelock reductions require waiting the full current delay.",
              },
              {
                title: "Curator (Asymmetric Timelock)",
                body: "Can reduce venue caps immediately in 0 seconds, while cap hikes or reactivating Impaired adapters must wait the 24h timelock.",
              },
              {
                title: "Allocator (1.00% Slippage Guard)",
                body: "Rebalances strictly between whitelisted active adapters. Every rebalance enforces total_assets_after >= 99.00% of total_assets_before.",
              },
              {
                title: "Guardian (Instant Circuit Breaker)",
                body: "Can pause deposits, revoke pending cap or timelock proposals, and mark any adapter Impaired with immediate emergency_unwind.",
              },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4"
              >
                <div className="font-semibold text-[var(--fg)]">{item.title}</div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--fg-body)]">{item.body}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-[var(--border)]">
          <CardTitle className="text-base">Protocol Hardening Invariants</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5 p-5 text-xs leading-relaxed text-[var(--fg-body)]">
          <div>
            <span className="font-mono font-semibold text-[var(--fg)]">TrackedIdleAssets:</span>{" "}
            Internal idle ledger decouples NAV from raw token balance so unsolicited direct token
            donations cannot inflate share price or grief the Rolling Price Anchor.
          </div>
          <div>
            <span className="font-mono font-semibold text-[var(--fg)]">ReentrancyLock:</span>{" "}
            Explicit non-reentrant guard across deposit, withdraw, rebalance, fulfill_redeem, and
            mark_impaired_and_unwind.
          </div>
          <div>
            <span className="font-mono font-semibold text-[var(--fg)]">
              Auto Price Anchor (+/-5%):
            </span>{" "}
            Automatically verified inside deposit and rebalance before any shares are minted or
            capital is moved.
          </div>
          <div>
            <span className="font-mono font-semibold text-[var(--fg)]">
              Linear Profit Unlocking (6h):
            </span>{" "}
            Realized yield streams linearly into share price over 6 hours to neutralize harvest
            sandwich attacks.
          </div>
        </CardContent>
      </Card>

      {onOpenLegal && (
        <Card>
          <CardHeader className="border-b border-[var(--border)]">
            <CardTitle className="text-base">Legal Agreements & Disclosures</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2.5 p-5">
            <Button variant="outline" size="sm" onClick={() => onOpenLegal("terms")}>
              Terms of Use
            </Button>
            <Button variant="outline" size="sm" onClick={() => onOpenLegal("risk")}>
              Risk Disclosure
            </Button>
            <Button variant="outline" size="sm" onClick={() => onOpenLegal("privacy")}>
              Privacy & Cookies
            </Button>
          </CardContent>
        </Card>
      )}
    </>
  );
}
