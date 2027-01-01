import { getActiveVault, type LiveVaultState } from "../../lib/stellar";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";

interface OverviewChapterProps {
  vault: LiveVaultState | null;
}

export function OverviewChapter({ vault }: OverviewChapterProps) {
  return (
    <>
      <Card>
        <CardHeader className="border-b border-[var(--border)] pb-4">
          <CardTitle className="text-base">Protocol Architecture</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5 p-5 text-sm leading-relaxed text-[var(--fg-body)]">
          <p>
            Vane earns yield on one deposit, so you do not have to choose or watch the pools
            yourself. A keeper compares the approved pools every 30 minutes and moves money when
            another one is clearly better. The contract caps each pool and tests the exit before
            funding it. There is one vault per asset (vXLM, vUSDC and vEUR), each with its own share
            token on Stellar Soroban.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            {[
              {
                step: "01. Deposit",
                detail:
                  "User deposits USDC, XLM, or EURC into its isolated VaneRouter and receives virtual-offset vault shares.",
              },
              {
                step: "02. Buffer",
                detail: `${vault ? `${(vault.idleBufferBps / 100).toFixed(0)}%` : "A set share"} is the cash target. Withdrawals are paid from it first.`,
              },
              {
                step: "03. Route",
                detail: `${vault ? `${(100 - vault.idleBufferBps / 100).toFixed(0)}%` : "The rest"} goes to venues through the Supply Queue, within each cap.`,
              },
              {
                step: "04. Guard",
                detail: "Rolling Price Anchor (+/-5%) and isolated adapters protect principal.",
              },
            ].map((node) => (
              <div
                key={node.step}
                className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-3.5"
              >
                <div className="font-mono text-xs font-semibold text-[var(--accent)]">
                  {node.step}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--fg-body)]">
                  {node.detail}
                </p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-[var(--border)] pb-4">
          <CardTitle className="text-base">Live Vault Parameters</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4 p-5 font-mono text-xs sm:grid-cols-4">
          <div>
            <div className="text-[var(--muted)]">Total Assets</div>
            <div className="mt-1 text-base font-semibold text-[var(--fg)] tabular-nums">
              {vault
                ? `${getActiveVault().unitPrefix}${(vault.totalAssets / 10_000_000).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${getActiveVault().unitPrefix ? "" : ` ${getActiveVault().assetSymbol}`}`
                : "Syncing RPC..."}
            </div>
          </div>
          <div>
            <div className="text-[var(--muted)]">Active Adapters</div>
            <div className="mt-1 text-base font-semibold text-[var(--fg)] tabular-nums">
              {vault
                ? `${vault.adapterCount} ${vault.adapterCount === 1 ? "venue" : "venues"}`
                : "--"}
            </div>
          </div>
          <div>
            <div className="text-[var(--muted)]">Idle Buffer</div>
            <div className="mt-1 text-base font-semibold text-[var(--fg)] tabular-nums">
              {vault ? `${(vault.idleBufferBps / 100).toFixed(0)}%` : "--"}
            </div>
          </div>
          <div>
            <div className="text-[var(--muted)]">Price Anchor Band</div>
            <div className="mt-1 text-base font-semibold text-[var(--accent)] tabular-nums">
              +/-5.0% (500 bps)
            </div>
          </div>
        </CardContent>
      </Card>
    </>
  );
}
