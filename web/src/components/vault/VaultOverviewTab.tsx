import { CopyButton } from "@/components/motion/copy-button";
import { ArrowUpRight } from "lucide-react";
import { Skeleton } from "skullet/react";
import { VANE_CONTRACTS, type VaultRegistryEntry } from "../../lib/config";
import { shortAddr, type VenueRiskInput } from "../../lib/risk";
import type { LiveVaultState } from "../../lib/stellar";
import type { DocChapterId } from "../DocsPortal";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";

interface VaultOverviewTabProps {
  loading: boolean;
  vault: LiveVaultState | null;
  venues: VenueRiskInput[];
  fmtUsd: (raw: number) => string;
  sharePrice: number;
  activeVault: VaultRegistryEntry;
  onOpenDocs: ((chapter: DocChapterId) => void) | undefined;
  onCopy: (text: string) => void;
  explorerContractBase: string;
}

export function VaultOverviewTab({
  loading,
  vault,
  venues,
  fmtUsd,
  sharePrice,
  activeVault,
  onOpenDocs,
  onCopy,
  explorerContractBase,
}: VaultOverviewTabProps) {
  const routerId = activeVault.routerId || VANE_CONTRACTS.routerId;

  return (
    <div className="space-y-4">
      {/* 4-Cell Vault Vitals Strip */}
      <Card>
        <CardContent className="p-0">
          <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border)] font-mono tabular-nums sm:grid-cols-4 sm:divide-y-0">
            <div className="p-4">
              <div className="text-[11px] text-[var(--muted)]">Active Venues</div>
              <div className="mt-1 text-lg font-semibold text-[var(--fg)]">
                <Skeleton loading={Boolean(loading && !vault)}>
                  <span>
                    {loading && !vault ? "4" : venues.filter((v) => v.status === "Active").length}
                  </span>
                </Skeleton>
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-[var(--muted)]">Instant Exit Buffer</div>
              <div className="mt-1 text-lg font-semibold text-[var(--positive)]">
                <Skeleton loading={Boolean(loading && !vault)}>
                  <span>
                    {loading && !vault ? "$500.00" : vault ? fmtUsd(vault.idleAssets) : "$0.00"}
                  </span>
                </Skeleton>
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-[var(--muted)]">Performance Fee</div>
              <div className="mt-1 text-lg font-semibold text-[var(--fg)]">
                <Skeleton loading={Boolean(loading && !vault)}>
                  <span>
                    {loading && !vault
                      ? "10% HWM"
                      : vault
                        ? `${(vault.performanceFeeBps / 100).toFixed(0)}% HWM`
                        : "10% HWM"}
                  </span>
                </Skeleton>
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-[var(--muted)]">Return Since Launch</div>
              <div
                className={`mt-1 text-lg font-semibold ${
                  sharePrice < 1 ? "text-[var(--danger)]" : "text-[var(--fg)]"
                }`}
              >
                <Skeleton loading={Boolean(loading && !vault)}>
                  {/* Every vault opened at a share price of exactly 1. */}
                  <span>
                    {vault
                      ? `${sharePrice > 1 ? "+" : ""}${((sharePrice - 1) * 100).toFixed(2)}%`
                      : "--"}
                  </span>
                </Skeleton>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* How Vane Works */}
      <Card>
        <CardHeader className="border-b border-[var(--border)] pb-3">
          <CardTitle className="text-base">How Vane Works</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-3">
          {[
            {
              step: "01",
              title: `Deposit ${activeVault.assetSymbol} once`,
              desc: `Add ${activeVault.assetSymbol} in one step and receive ${activeVault.shareSymbol} shares in your wallet.`,
            },
            {
              step: "02",
              title: "Venues tested first",
              desc: "A venue receives money only after a rehearsed withdrawal returns at least 99%.",
            },
            {
              step: "03",
              title: "Exit anytime",
              desc: "Withdrawals use the vault's cash first, then pull from the venues in the same transaction.",
            },
          ].map((item) => (
            <div
              key={item.step}
              className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4"
            >
              <div className="font-mono text-xs font-semibold text-[var(--accent)]">
                {item.step}
              </div>
              <div className="mt-1.5 text-sm font-semibold text-[var(--fg)]">{item.title}</div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--fg-body)]">{item.desc}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Contract & Token Details */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between border-b border-[var(--border)] pb-3">
          <CardTitle className="text-base">Contract &amp; Safeguard Specs</CardTitle>
          {onOpenDocs && (
            <button
              type="button"
              onClick={() => onOpenDocs("security")}
              className="font-mono text-xs text-[var(--accent)] hover:underline"
            >
              Security Docs
            </button>
          )}
        </CardHeader>
        <CardContent className="divide-y divide-[var(--border)] p-0">
          {[
            { label: "Share Token", value: `${activeVault.shareSymbol} (SEP-41, 7 decimals)` },
            {
              label: "Idle Buffer",
              value: vault
                ? `${(vault.totalAssets > 0 ? (vault.idleAssets / vault.totalAssets) * 100 : 0).toFixed(0)}% now, ${(vault.idleBufferBps / 100).toFixed(0)}% target`
                : "--",
            },
            {
              label: "Performance Fee",
              value: `${vault ? (vault.performanceFeeBps / 100).toFixed(0) : "--"}% above High-Water Mark (0% entry/exit)`,
            },
            { label: "Cap Timelock", value: "24h cap increases / 0s reductions" },
            { label: "Profit Unlocking", value: "6h linear stream" },
            { label: "Price Anchor", value: "+/-5% auto-pause circuit breaker" },
            { label: "Partner Gateway", value: "deposit_with_partner + min_shares_out" },
            { label: "Rebalance Slippage Guard", value: "1.00% max NAV loss" },
          ].map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-4 px-5 py-3 text-xs"
            >
              <span className="text-[var(--muted)]">{row.label}</span>
              <span className="font-mono font-medium text-[var(--fg)] text-right">{row.value}</span>
            </div>
          ))}

          <div className="flex items-center justify-between gap-4 px-5 py-3 text-xs">
            <span className="text-[var(--muted)]">Router Contract</span>
            {routerId ? (
              <div className="flex items-center gap-2 font-mono">
                <span className="text-[var(--fg)]">{shortAddr(routerId)}</span>
                <CopyButton
                  value={routerId}
                  onCopy={() => onCopy(routerId)}
                  aria-label="Copy router contract address"
                  className="h-7 w-7 justify-center rounded-md border-transparent"
                />
                <a
                  aria-label="View router contract on Stellar Expert"
                  href={`${explorerContractBase}${routerId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[var(--accent)] hover:underline"
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              </div>
            ) : (
              <span className="font-mono text-[var(--muted)]">Not set</span>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
