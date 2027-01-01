import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Skeleton } from "skullet/react";
import { NumberTicker } from "@/components/motion/number-ticker";
import {
  NETWORK_CONFIG,
  VAULT_LIST,
  VAULTS,
  type NetworkMode,
  type VaultId,
  type VaultRegistryEntry,
} from "../lib/config";
import { getDisplayCurrency } from "../lib/currency";
import { cashWaitingForPools } from "../lib/risk";
import type { SmartRouteCandidate } from "../lib/smartRouter";
import { formatApy, formatVaultAmount, type VenueRiskInput } from "../lib/risk";
import {
  fetchPendingGovernance,
  type LiveVaultState,
  type PendingGovernanceAlert,
  type VaultActivityEvent,
  type VaultSummaryItem,
} from "../lib/stellar";
import type { VaultTabId } from "../lib/router";
import type { DocChapterId } from "./DocsPortal";
import { PROTOCOL_LOGOS, ProtocolLogo } from "./ProtocolLogo";
import { VaultActionPanel, type ActionTab } from "./VaultActionPanel";
import { VaultActivityPanel } from "./VaultActivityPanel";
import { VaultBreakdownPanel } from "./VaultBreakdownPanel";
import { VaultRebalancingPanel } from "./VaultRebalancingPanel";
import { WalletPnlPanel } from "./WalletPnlPanel";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import { VaultOverviewTab } from "./vault/VaultOverviewTab";
import { VaultMarketsTab } from "./vault/VaultMarketsTab";

interface VaultsDashboardProps {
  network: NetworkMode;
  activeVault?: VaultRegistryEntry;
  allVaultSummaries?: VaultSummaryItem[];
  onSelectVault?: (id: VaultId) => void;
  vault: LiveVaultState | null;
  venues: VenueRiskInput[];
  blendedApyBps: number;
  walletAddr: string;
  userShares: number;
  userAssetBal: number;
  pendingRedeem: number;
  onCopy: (text: string) => void;
  tab: ActionTab;
  setTab: (t: ActionTab) => void;
  amountInput: string;
  setAmountInput: (v: string) => void;
  transferTo: string;
  setTransferTo: (v: string) => void;
  submitting: boolean;
  loading: boolean;
  userLoading?: boolean;
  summariesLoading?: boolean;
  historyLoading?: boolean;
  errorMsg: string;
  explorerContractBase: string;
  explorerTxBase: string;
  onSync: () => void;
  onSubmit: (opts?: { isMax?: boolean }) => void;
  onZapSubmit?: (params: {
    payVaultId: VaultId;
    amountStroops: number;
    route: SmartRouteCandidate;
    minSwappedOut: number;
    minSharesOut: number;
  }) => Promise<void>;
  onRequestRedeem: () => void;
  onFulfillRedeem?: () => void;
  onCancelRedeem: () => void;
  onTransferShares: (opts?: { isMax?: boolean }) => void;
  activityEvents: VaultActivityEvent[];
  activityLoading: boolean;
  onRefreshActivity: () => void;
  userCostBasisUsd?: number | null;
  historyPoints?: { ts: number; day: string; price: number; hwm: number }[] | null;
  historyDays?: number;
  onSelectHistoryDays?: (days: number) => void;
  slippageBps: number;
  setSlippageBps: (bps: number) => void;
  withdrawUnit: "assets" | "shares";
  setWithdrawUnit: (u: "assets" | "shares") => void;
  partnerId: number;
  onConnect: () => void;
  walletNetworkMismatch?: boolean;
  walletNetworkName?: string;
  prefillSignal?: {
    targetVault: VaultId;
    tab: ActionTab;
    payAsset?: VaultId;
    amount?: string;
    percent?: 10 | 25 | 50 | 75 | 100;
    nonce: number;
  } | null;
  onFundTestnet?: () => void | Promise<boolean | void>;
  hideBalances: boolean;
  compactNumbers: boolean;
  onOpenDocs?: (chapter: DocChapterId) => void;
  activeTab: VaultTabId;
  onSelectTab: (tab: VaultTabId) => void;
}

export function VaultsDashboard({
  network,
  activeVault = VAULTS.xlm,
  allVaultSummaries = [],
  onSelectVault,
  vault,
  venues,
  blendedApyBps,
  walletAddr,
  userShares,
  userAssetBal,
  pendingRedeem,
  onCopy,
  tab,
  setTab,
  amountInput,
  setAmountInput,
  transferTo,
  setTransferTo,
  submitting,
  loading,
  userLoading = false,
  summariesLoading = false,
  historyLoading = false,
  errorMsg,
  explorerContractBase,
  explorerTxBase,
  onSync,
  onSubmit,
  onZapSubmit,
  onRequestRedeem,
  onFulfillRedeem,
  onCancelRedeem,
  onTransferShares,
  activityEvents,
  activityLoading,
  onRefreshActivity,
  userCostBasisUsd,
  historyPoints,
  historyDays = 30,
  onSelectHistoryDays,
  slippageBps,
  setSlippageBps,
  withdrawUnit,
  setWithdrawUnit,
  partnerId,
  onConnect,
  walletNetworkMismatch = false,
  walletNetworkName = "",
  prefillSignal = null,
  onFundTestnet,
  hideBalances,
  compactNumbers,
  onOpenDocs,
  activeTab,
  onSelectTab,
}: VaultsDashboardProps) {
  const leftTab = activeTab;
  const setLeftTab = onSelectTab;
  const sharePrice = vault && vault.sharePrice > 0 ? vault.sharePrice / 10_000_000 : 1;
  const explorerContractBaseWithDefault = explorerContractBase;
  void explorerContractBaseWithDefault;
  const fmtUsd = (raw: number) =>
    formatVaultAmount(raw, {
      unitPrefix: activeVault.unitPrefix,
      assetSymbol: activeVault.assetSymbol,
      compact: compactNumbers,
    });
  const instantFreeLiquidityUsd =
    ((vault?.idleAssets ?? 0) +
      venues
        .filter(
          (v) =>
            (v.status === "Active" || v.status === "WindDown") &&
            v.utilizationBps <= v.maxUtilBps
        )
        .reduce((s, v) => s + v.realAssets, 0)) /
    10_000_000;

  const waitingCash = vault ? cashWaitingForPools(venues, vault) : 0;

  const [pendingAlerts, setPendingAlerts] = useState<PendingGovernanceAlert[]>([]);
  const venueIdsKey = venues.map((v) => v.id).join(",");
  useEffect(() => {
    let cancelled = false;
    setPendingAlerts([]);
    const ids = venueIdsKey ? venueIdsKey.split(",") : [];
    void fetchPendingGovernance(network, ids, activeVault.id).then((alerts) => {
      if (!cancelled) setPendingAlerts(alerts);
    });
    return () => {
      cancelled = true;
    };
  }, [network, venueIdsKey, activeVault.id]);

  return (
    <main className="animate-panel-enter mx-auto max-w-[1200px] px-4 py-8 sm:px-6">
      <AnimatePresence>
        {walletAddr && pendingRedeem > 0 && network === "testnet" && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22 }}
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-4 py-3 text-xs"
          >
            <div className="flex items-center gap-2 text-[var(--fg)]">
              <Clock className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span className="font-semibold">Pending Async Redemption:</span>
              <span className="font-mono text-[var(--fg-body)]">
                {(pendingRedeem / 10_000_000).toFixed(2)} {activeVault.shareSymbol} (~{fmtUsd(pendingRedeem * sharePrice)})
              </span>
            </div>
            <div className="flex items-center gap-2">
              {onFulfillRedeem && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onFulfillRedeem}
                  className="rounded-lg bg-[var(--btn)] px-3 py-1.5 font-mono text-xs font-semibold text-[var(--btn-ink)] transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  Fulfill Redeem
                </button>
              )}
              <button
                type="button"
                disabled={submitting}
                onClick={onCancelRedeem}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 font-mono text-xs font-medium text-[var(--fg)] transition-colors hover:bg-[var(--surface-subtle)] disabled:opacity-50"
              >
                Cancel Queue
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {VAULT_LIST.map((v) => {
          const isCurrent = v.id === activeVault.id;
          const summary = allVaultSummaries.find((s) => s.id === v.id);
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => onSelectVault?.(v.id)}
              className={`inline-flex items-center gap-2.5 rounded-xl border px-3.5 py-2 text-xs transition-colors ${
                isCurrent
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--fg)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--fg-body)] hover:border-[var(--border-strong)]"
              }`}
            >
              <ProtocolLogo src={PROTOCOL_LOGOS[v.logoKey]} alt={v.assetSymbol} size={20} />
              <span className="font-semibold">{v.shareSymbol}</span>
              <Skeleton loading={Boolean(summariesLoading && !summary)}>
                <span className="font-mono text-[11px] text-[var(--muted)]">
                  {summary ? formatApy(summary.blendedApyBps) : "..."}
                </span>
              </Skeleton>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-6 border-b border-[var(--border)] pb-6">
        {vault && !vault.paused && waitingCash > vault.totalAssets * 0.05 && (
          <p className="order-last w-full text-xs text-[var(--fg-body)]">
            {formatVaultAmount(waitingCash, {
              unitPrefix: activeVault.unitPrefix,
              assetSymbol: activeVault.assetSymbol,
              preserveNative: true,
            })}{" "}
            of new deposits is waiting to enter the pools, usually within 30 minutes. APY is lower until then.
          </p>
        )}
        <div className="flex items-center gap-3.5">
          <ProtocolLogo
            src={PROTOCOL_LOGOS[activeVault.logoKey]}
            alt={activeVault.assetSymbol}
            size={36}
          />
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight text-[var(--fg)] sm:text-3xl">
                {activeVault.vaultName}
              </h1>
              <span className="font-mono text-xs text-[var(--muted)]">{activeVault.shareSymbol}</span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--fg-body)]">
              <span>{NETWORK_CONFIG[network].name}</span>
            </div>
            {activeVault.riskNotice && (
              <p className="mt-2 max-w-xl text-xs leading-relaxed text-[var(--warning)]">
                {activeVault.riskNotice}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-8 font-mono tabular-nums">
          <div>
            <div className="text-[11px] text-[var(--muted)]">Est. Net APY</div>
            <div className="mt-0.5 text-xl font-semibold text-[var(--accent)]">
              <Skeleton loading={Boolean(loading && !vault)}>
                {loading && !vault ? (
                  <span>...</span>
                ) : (
                  <NumberTicker
                    value={blendedApyBps / 100}
                    decimals={2}
                    suffix="%"
                    startOnView={false}
                  />
                )}
              </Skeleton>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--muted)]">TVL</div>
            <div className="mt-0.5 text-xl font-semibold text-[var(--fg)]">
              <Skeleton loading={Boolean(loading && !vault)}>
                {loading && !vault ? (
                  <span>...</span>
                ) : vault &&
                  getDisplayCurrency() === "USD" &&
                  !compactNumbers &&
                  vault.totalAssets / 10_000_000 < 1_000_000 ? (
                  <NumberTicker
                    value={vault.totalAssets / 10_000_000}
                    decimals={2}
                    prefix={activeVault.unitPrefix}
                    suffix={activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`}
                    locale="en-US"
                    startOnView={false}
                  />
                ) : vault ? (
                  fmtUsd(vault.totalAssets)
                ) : (
                  formatVaultAmount(0, {
                    unitPrefix: activeVault.unitPrefix,
                    assetSymbol: activeVault.assetSymbol,
                  })
                )}
              </Skeleton>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--muted)]">Share Price</div>
            <div className="mt-0.5 text-xl font-semibold text-[var(--fg)]">
              <Skeleton loading={Boolean(loading && !vault)}>
                {loading && !vault ? (
                  <span>...</span>
                ) : (
                  <NumberTicker
                    value={sharePrice}
                    decimals={4}
                    prefix={activeVault.unitPrefix}
                    suffix={activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`}
                    startOnView={false}
                  />
                )}
              </Skeleton>
            </div>
          </div>
          {walletAddr && (
            <div title={hideBalances ? fmtUsd((userShares + pendingRedeem) * sharePrice) : undefined}>
              <div className="text-[11px] text-[var(--muted)]">Your Position</div>
              <div className="mt-0.5 text-xl font-semibold text-[var(--accent)]">
                <Skeleton loading={Boolean(userLoading)}>
                  <span>
                    {userLoading
                      ? formatVaultAmount(1_000_000_000, {
                          unitPrefix: activeVault.unitPrefix,
                          assetSymbol: activeVault.assetSymbol,
                        })
                      : hideBalances
                        ? "••••••"
                        : fmtUsd((userShares + pendingRedeem) * sharePrice)}
                  </span>
                </Skeleton>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Clean 2-Column Workspace */}
      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left 7 Cols: 5 Sub-Tabs */}
        <div className="order-2 min-w-0 space-y-4 lg:order-1 lg:col-span-7">
          <Tabs value={leftTab} onValueChange={(v) => setLeftTab(v as VaultTabId)}>
            <TabsList className="max-w-full flex-nowrap justify-start overflow-x-auto scrollbar-hide">
              <TabsTrigger value="overview" className="shrink-0">Overview</TabsTrigger>
              <TabsTrigger value="markets" className="shrink-0">Markets</TabsTrigger>
              <TabsTrigger value="breakdown" className="shrink-0">Breakdown</TabsTrigger>
              <TabsTrigger value="position" className="shrink-0">Position &amp; P&amp;L</TabsTrigger>
              <TabsTrigger value="rebalancing" className="shrink-0">Rebalancing</TabsTrigger>
              <TabsTrigger value="activity" className="shrink-0">Activity</TabsTrigger>
            </TabsList>
          </Tabs>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={leftTab}
              initial={{ opacity: 0, y: 8, filter: "blur(2px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -6, filter: "blur(2px)" }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            >
            {leftTab === "overview" ? (
              <VaultOverviewTab
                loading={loading}
                vault={vault}
                venues={venues}
                fmtUsd={fmtUsd}
                sharePrice={sharePrice}
                activeVault={activeVault}
                onOpenDocs={onOpenDocs}
                onCopy={onCopy}
                explorerContractBase={explorerContractBase}
              />
            ) : leftTab === "markets" ? (
              <VaultMarketsTab
                allVaultSummaries={allVaultSummaries}
                blendedApyBps={blendedApyBps}
                venues={venues}
                walletAddr={walletAddr}
                activeVault={activeVault}
                vault={vault}
                compactNumbers={compactNumbers}
                setLeftTab={setLeftTab}
                onSelectVault={onSelectVault}
              />
            ) : leftTab === "breakdown" ? (
              <VaultBreakdownPanel
                activeVault={activeVault}
                vault={vault}
                venues={venues}
                blendedApyBps={blendedApyBps}
                explorerContractBase={explorerContractBase}
                compactNumbers={compactNumbers}
              />
            ) : leftTab === "position" ? (
              <WalletPnlPanel
                activeVault={activeVault}
                walletAddr={walletAddr}
                userShares={userShares}
                pendingRedeem={pendingRedeem}
                sharePrice={sharePrice}
                highWaterMark={
                  vault && vault.highWaterMark > 0 ? vault.highWaterMark / 10_000_000 : 1
                }
                blendedApyBps={blendedApyBps}
                venues={venues}
                costBasisUsd={userCostBasisUsd}
                historyPoints={historyPoints}
                historyDays={historyDays}
                onSelectHistoryDays={onSelectHistoryDays}
                onConnect={onConnect}
                userLoading={userLoading}
                historyLoading={historyLoading}
                hideBalances={hideBalances}
              />
            ) : leftTab === "rebalancing" ? (
              <VaultRebalancingPanel
                vault={vault}
                venues={venues}
                activityEvents={activityEvents}
                explorerTxBase={explorerTxBase}
              />
            ) : (
              <VaultActivityPanel
                events={activityEvents}
                loading={activityLoading}
                explorerTxBase={explorerTxBase}
                walletAddr={walletAddr}
                onRefresh={onRefreshActivity}
              />
            )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Right 5 Cols: Sticky Action Panel */}
        <div className="order-1 min-w-0 lg:order-2 lg:col-span-5">
          <div className="lg:sticky lg:top-20">
            <VaultActionPanel
              network={network}
              activeVault={activeVault}
              vault={vault}
              blendedApyBps={blendedApyBps}
              walletAddr={walletAddr}
              userShares={userShares}
              userAssetBal={userAssetBal}
              pendingRedeem={pendingRedeem}
              tab={tab}
              setTab={setTab}
              amountInput={amountInput}
              setAmountInput={setAmountInput}
              transferTo={transferTo}
              setTransferTo={setTransferTo}
              submitting={submitting}
              loading={loading}
              userLoading={userLoading}
              errorMsg={errorMsg}
              onSync={onSync}
              onSubmit={onSubmit}
              onZapSubmit={onZapSubmit}
              onRequestRedeem={onRequestRedeem}
              onFulfillRedeem={onFulfillRedeem}
              onCancelRedeem={onCancelRedeem}
              onTransferShares={onTransferShares}
              slippageBps={slippageBps}
              setSlippageBps={setSlippageBps}
              withdrawUnit={withdrawUnit}
              setWithdrawUnit={setWithdrawUnit}
              partnerId={partnerId}
              onConnect={onConnect}
              walletNetworkMismatch={walletNetworkMismatch}
              walletNetworkName={walletNetworkName}
              prefillSignal={prefillSignal}
              onFundTestnet={onFundTestnet}
              hideBalances={hideBalances}
              instantFreeLiquidityUsd={instantFreeLiquidityUsd}
              venues={venues}
            />
          </div>
        </div>
      </div>

      {pendingAlerts.length > 0 && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--warning)]/35 bg-[var(--bg-2)] px-4 py-3 text-xs">
          <div className="flex items-center gap-2 text-[var(--fg)]">
            <Clock className="h-4 w-4 shrink-0 text-[var(--warning)]" />
            <span className="font-semibold">Pending Timelock Change:</span>
            <span className="font-mono text-[var(--fg-body)]">
              {pendingAlerts.map((a) => {
                if (!a.executableAt) return a.label;
                const remSec = Math.max(0, a.executableAt - Math.floor(Date.now() / 1000));
                const hrs = Math.floor(remSec / 3600);
                const mins = Math.floor((remSec % 3600) / 60);
                return `${a.label} (${remSec === 0 ? "Executable now" : `${hrs}h ${mins}m`})`;
              }).join(" / ")}
            </span>
          </div>
          <span className="font-mono text-[11px] text-[var(--muted)]">
            24h Rage-Quit Window
          </span>
        </div>
      )}
    </main>
  );
}
