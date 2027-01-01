import { VAULT_LIST, type VaultId, type VaultRegistryEntry, VAULTS } from "../../lib/config";
import { getAssetUsdPrice } from "../../lib/currency";
import { formatApy, formatVaultAmount, shortAddr, type VenueRiskInput } from "../../lib/risk";
import type { VaultTabId } from "../../lib/router";
import type { LiveVaultState, VaultSummaryItem } from "../../lib/stellar";
import { PROTOCOL_LOGOS, ProtocolLogo } from "../ProtocolLogo";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";

interface VaultMarketsTabProps {
  allVaultSummaries: VaultSummaryItem[];
  blendedApyBps: number;
  venues: VenueRiskInput[];
  walletAddr: string;
  activeVault: VaultRegistryEntry;
  vault: LiveVaultState | null;
  compactNumbers: boolean;
  setLeftTab: (tab: VaultTabId) => void;
  onSelectVault: ((id: VaultId) => void) | undefined;
}

export function VaultMarketsTab({
  allVaultSummaries,
  blendedApyBps,
  venues,
  walletAddr,
  activeVault,
  vault,
  compactNumbers,
  setLeftTab,
  onSelectVault,
}: VaultMarketsTabProps) {
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="border-b border-[var(--border)] pb-3">
          <CardTitle className="text-base">Aggregate Vaults Summary</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {(() => {
            // The vaults hold different assets, so they are weighted by dollar value.
            const usd = (s: VaultSummaryItem) =>
              s.totalAssets * getAssetUsdPrice(VAULTS[s.id].assetSymbol);
            const totalTvlAll = allVaultSummaries.reduce((acc, s) => acc + usd(s), 0);
            const weightedAllApy =
              allVaultSummaries.length > 0 && totalTvlAll > 0
                ? Math.round(
                    allVaultSummaries.reduce((acc, s) => acc + s.blendedApyBps * usd(s), 0) /
                      totalTvlAll,
                  )
                : blendedApyBps;
            const totalActiveAll =
              allVaultSummaries.length > 0
                ? allVaultSummaries.reduce((acc, s) => acc + s.activeVenues, 0)
                : venues.filter((v) => v.status === "Active").length;
            return (
              <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border)] font-mono tabular-nums sm:grid-cols-4 sm:divide-y-0">
                <div className="p-4">
                  <div className="text-[11px] text-[var(--muted)]">Active Venues (All Vaults)</div>
                  <div className="mt-1 text-lg font-semibold text-[var(--fg)]">
                    {totalActiveAll} Active
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-[var(--muted)]">Weighted est. APY</div>
                  <div className="mt-1 text-lg font-semibold text-[var(--accent)]">
                    {formatApy(weightedAllApy)}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-[var(--muted)]">Live Vaults</div>
                  <div className="mt-1 text-lg font-semibold text-[var(--fg)]">
                    {VAULT_LIST.length}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-[var(--muted)]">Wallet Status</div>
                  <div className="mt-1 text-sm font-semibold text-[var(--fg)]">
                    {walletAddr ? shortAddr(walletAddr) : "Not connected"}
                  </div>
                </div>
              </div>
            );
          })()}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-[var(--border)] pb-3">
          <CardTitle className="text-base">All Vane Vaults (1 Asset : 1 Vault)</CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-[var(--border)] p-0">
          {VAULT_LIST.map((vItem) => {
            const isCurrent = vItem.id === activeVault.id;
            const summary = allVaultSummaries.find((s) => s.id === vItem.id);
            const known = isCurrent ? Boolean(vault ?? summary) : Boolean(summary);
            const tvlRaw = isCurrent
              ? (vault?.totalAssets ?? summary?.totalAssets ?? 0)
              : (summary?.totalAssets ?? 0);
            const apyVal = isCurrent ? blendedApyBps : (summary?.blendedApyBps ?? 0);
            const activeCount = isCurrent
              ? venues.filter((v) => v.status === "Active").length
              : (summary?.activeVenues ?? 0);
            return (
              <div key={vItem.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
                <div className="flex items-center gap-3">
                  <ProtocolLogo
                    src={PROTOCOL_LOGOS[vItem.logoKey]}
                    alt={vItem.assetSymbol}
                    size={30}
                  />
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--fg)]">
                        {vItem.vaultName}
                      </span>
                      <span className="rounded border border-[var(--positive)]/40 bg-[var(--positive-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--positive)]">
                        {vItem.riskNotice ? "Experimental" : "Live"}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-xs text-[var(--muted)]">
                      {vItem.shareSymbol} ·{" "}
                      {known ? `${activeCount} active venues` : "Not readable right now"} ·{" "}
                      {vItem.assetSymbol}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-6 font-mono text-xs tabular-nums">
                  <div>
                    <div className="text-[10px] text-[var(--muted)]">TVL</div>
                    <div className="font-semibold text-[var(--fg)]">
                      {known
                        ? formatVaultAmount(tvlRaw, {
                            unitPrefix: vItem.unitPrefix,
                            assetSymbol: vItem.assetSymbol,
                            compact: compactNumbers,
                          })
                        : "--"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--muted)]">Est. Net APY</div>
                    <div className="font-semibold text-[var(--accent)]">
                      {known ? formatApy(apyVal) : "--"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (isCurrent) {
                        setLeftTab("overview");
                      } else {
                        onSelectVault?.(vItem.id);
                      }
                    }}
                    className="rounded-lg bg-[var(--btn)] px-3 py-1.5 font-mono text-xs font-semibold text-[var(--btn-ink)] transition-opacity hover:opacity-90"
                  >
                    {isCurrent ? "Manage Vault" : `Open ${vItem.shareSymbol}`}
                  </button>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
