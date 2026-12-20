import { useState } from "react";
import { ArrowUpRight, ChevronDown, RefreshCw } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { NumberTicker } from "@/components/motion/number-ticker";
import { StatusIcon } from "@/components/motion/status-icon";
import { TextMorph } from "@/components/motion/text-morph";
import { SPRING_SWAP } from "@/lib/ease";
import type { NetworkMode } from "../lib/config";
import {
  formatApy,
  formatUsd,
  shortAddr,
} from "../lib/risk";
import type { LiveVaultState } from "../lib/stellar";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader } from "./ui/card";
import { Input } from "./ui/input";
import { Separator } from "./ui/separator";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";

export type ActionTab = "deposit" | "withdraw" | "transfer";

interface VaultActionPanelProps {
  network: NetworkMode;
  vault: LiveVaultState | null;
  blendedApyBps?: number;
  walletAddr: string;
  userShares: number;
  userAssetBal: number;
  pendingRedeem?: number;
  tab: ActionTab;
  setTab: (t: ActionTab) => void;
  amountInput: string;
  setAmountInput: (v: string) => void;
  transferTo?: string;
  setTransferTo?: (v: string) => void;
  submitting: boolean;
  loading: boolean;
  errorMsg: string;
  txHash: string;
  explorerTxBase: string;
  onSync: () => void;
  onSubmit: () => void;
  onRequestRedeem?: () => void;
  onFulfillRedeem?: () => void;
  onCancelRedeem?: () => void;
  onTransferShares?: () => void;
  onHarvest: () => void;
  slippageBps?: number;
  setSlippageBps?: (bps: number) => void;
  partnerId?: number;
  onConnect?: () => void;
  onSwitchWallet?: () => void;
  onFundTestnet?: () => void;
  hideBalances?: boolean;
  instantFreeLiquidityUsd?: number;
}

export function VaultActionPanel({
  network,
  vault,
  blendedApyBps = 683,
  walletAddr,
  userShares,
  userAssetBal,
  pendingRedeem = 0,
  tab,
  setTab,
  amountInput,
  setAmountInput,
  transferTo = "",
  setTransferTo,
  submitting,
  loading,
  errorMsg,
  txHash,
  explorerTxBase,
  onSync,
  onSubmit,
  onRequestRedeem,
  onFulfillRedeem,
  onCancelRedeem,
  onTransferShares,
  onHarvest,
  slippageBps = 50,
  setSlippageBps,
  partnerId = 0,
  onConnect,
  onSwitchWallet,
  onFundTestnet,
  hideBalances = false,
  instantFreeLiquidityUsd,
}: VaultActionPanelProps) {
  const [showDetails, setShowDetails] = useState(partnerId > 0);
  function applyPercent(pct: number) {
    const raw = tab === "deposit" ? userAssetBal : userShares;
    const val = ((raw / 10_000_000) * pct) / 100;
    setAmountInput(val > 0 ? val.toFixed(2) : "0");
  }

  const parsedAmount = parseFloat(amountInput);
  const amountUsd = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;
  const sharePriceRatio = vault && vault.sharePrice > 0 ? vault.sharePrice / 10_000_000 : 1;
  const estSharesOut = sharePriceRatio > 0 ? amountUsd / sharePriceRatio : amountUsd;
  const estAnnualYieldUsd = (amountUsd * blendedApyBps) / 10_000;

  const idleUsd = (vault?.idleAssets ?? 0) / 10_000_000;
  const freeLiquidityUsd =
    instantFreeLiquidityUsd !== undefined ? Math.max(idleUsd, instantFreeLiquidityUsd) : idleUsd;
  const isSyncWithdraw = amountUsd <= freeLiquidityUsd;
  const isIdleOnlyWithdraw = amountUsd <= idleUsd;
  const slipFactor = 1 - slippageBps / 10_000;
  const minSharesOut = estSharesOut * slipFactor;
  const minAssetsOut = amountUsd * sharePriceRatio * slipFactor;
  const maxAvailable = (tab === "deposit" ? userAssetBal : userShares) / 10_000_000;
  const exceedsBalance = Boolean(walletAddr && amountUsd > maxAvailable);

  function handleWithdrawClick() {
    if (isSyncWithdraw || !onRequestRedeem) {
      onSubmit();
    } else {
      onRequestRedeem();
    }
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-[var(--border)] pb-4">
        <Tabs value={tab} onValueChange={(v) => setTab(v as ActionTab)}>
          <TabsList>
            <TabsTrigger value="deposit">Deposit</TabsTrigger>
            <TabsTrigger value="withdraw">Withdraw</TabsTrigger>
            <TabsTrigger value="transfer">Transfer</TabsTrigger>
          </TabsList>
        </Tabs>

        <motion.button
          type="button"
          aria-label="Refresh vault balances"
          whileTap={{ rotate: -45, scale: 0.92 }}
          onClick={onSync}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--fg)]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </motion.button>
      </CardHeader>

      <CardContent className="pt-5">
        {walletAddr && (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">
            <div className="font-mono text-[var(--fg-body)]">
              Account: <span className="font-semibold text-[var(--fg)]">{shortAddr(walletAddr)}</span>
            </div>
            {onSwitchWallet && (
              <button
                type="button"
                onClick={onSwitchWallet}
                className="font-mono text-[11px] font-medium text-[var(--accent)] hover:underline"
              >
                Switch
              </button>
            )}
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-[var(--muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span>{tab === "deposit" ? "Amount" : "Shares"}</span>
            {network === "testnet" && tab === "deposit" && (
              <span className="rounded border border-[var(--border)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                Testnet XLM SAC
              </span>
            )}
          </span>
          <span
            title={
              walletAddr
                ? tab === "deposit"
                  ? formatUsd(userAssetBal)
                  : `${(userShares / 10_000_000).toFixed(2)} vUSDC`
                : undefined
            }
            className="font-mono tabular-nums whitespace-nowrap"
          >
            {!walletAddr
              ? "Wallet not connected"
              : hideBalances
                ? "Balance: ••••••"
                : tab === "deposit"
                  ? `Balance: ${formatUsd(userAssetBal)}`
                  : `Balance: ${(userShares / 10_000_000).toFixed(2)} vUSDC`}
          </span>
        </div>

        <div className="relative mt-2 flex items-center">
          {tab === "deposit" && (
            <span className="pointer-events-none absolute left-3.5 font-mono text-base font-semibold text-[var(--muted)]">
              $
            </span>
          )}
          <Input
            type="number"
            min="0"
            step="any"
            aria-label={tab === "deposit" ? "Deposit amount in USDC" : "Shares amount in vUSDC"}
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            className={`${tab === "deposit" ? "pl-7" : "pl-3.5"} pr-16 h-12 text-xl ${
              exceedsBalance ? "border-[var(--danger)] focus-visible:ring-[var(--danger)]" : ""
            }`}
            placeholder="0.00"
          />
          <span className="pointer-events-none absolute right-3.5 font-mono text-xs font-medium text-[var(--muted)]">
            {tab === "deposit" ? "USDC" : "vUSDC"}
          </span>
        </div>

        <AnimatePresence>
          {exceedsBalance && (
            <motion.div
              initial={{ opacity: 0, y: -4, height: 0 }}
              animate={{ opacity: 1, y: 0, height: "auto" }}
              exit={{ opacity: 0, y: -4, height: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="t-input is-error is-shaking mt-1.5 overflow-hidden text-[11px] font-medium text-[var(--danger)]"
            >
              Exceeds your connected wallet balance. Lower the amount to continue.
            </motion.div>
          )}
        </AnimatePresence>

        <div className="mt-2.5 grid grid-cols-5 gap-1.5">
          {[
            { pct: 10, label: "10%" },
            { pct: 25, label: "25%" },
            { pct: 50, label: "50%" },
            { pct: 75, label: "75%" },
            { pct: 100, label: "Max" },
          ].map((item) => (
            <motion.div key={item.pct} whileTap={{ scale: 0.94 }}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!walletAddr}
                onClick={() => applyPercent(item.pct)}
                className="h-7 w-full px-1 font-mono text-[11px]"
              >
                {item.label}
              </Button>
            </motion.div>
          ))}
        </div>

        <AnimatePresence initial={false}>
          {tab === "transfer" && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="mt-4">
                <label
                  htmlFor="vusdc-transfer-to"
                  className="block text-xs text-[var(--muted)] mb-1.5"
                >
                  Recipient Address
                </label>
                <Input
                  id="vusdc-transfer-to"
                  type="text"
                  value={transferTo}
                  onChange={(e) => setTransferTo?.(e.target.value)}
                  placeholder="G..."
                  className="h-10 font-mono text-xs"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <Separator className="my-5" />

        <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 6, filter: "blur(2px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -4, filter: "blur(2px)" }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-2.5 text-xs"
        >
          {tab === "deposit" && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Est. Shares</span>
                <span className="font-mono font-medium text-[var(--fg)] tabular-nums">
                  <NumberTicker
                    value={estSharesOut}
                    decimals={4}
                    suffix=" vUSDC"
                    startOnView={false}
                  />
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Est. Annual Yield ({formatApy(blendedApyBps)})</span>
                <span className="font-mono font-semibold text-[var(--accent)] tabular-nums">
                  <NumberTicker
                    value={estAnnualYieldUsd}
                    decimals={2}
                    prefix="+$"
                    suffix=" / yr"
                    startOnView={false}
                  />
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Projected (1D / 30D)</span>
                <span className="font-mono text-[var(--fg-body)] tabular-nums">
                  +${(estAnnualYieldUsd / 365).toFixed(2)} / +${(estAnnualYieldUsd / 12).toFixed(2)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Fee</span>
                <span className="font-mono font-medium text-[var(--fg)]">0%</span>
              </div>
            </>
          )}

          {tab === "withdraw" && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Settlement</span>
                <span
                  className={`font-mono font-semibold ${
                    isSyncWithdraw ? "text-[var(--positive)]" : "text-[var(--warning)]"
                  }`}
                >
                  {isIdleOnlyWithdraw
                    ? "Instant (Idle Buffer)"
                    : isSyncWithdraw
                      ? "Instant (Buffer + Liquid Venues)"
                      : "Async Queue"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Instant Free Liquidity</span>
                <span className="font-mono font-medium text-[var(--fg)] tabular-nums">
                  {formatUsd(freeLiquidityUsd * 10_000_000)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Vault Idle Buffer</span>
                <span className="font-mono font-medium text-[var(--fg-body)] tabular-nums">
                  {formatUsd(vault?.idleAssets ?? 0)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Fee</span>
                <span className="font-mono font-medium text-[var(--fg)]">0%</span>
              </div>
            </>
          )}

          {tab === "transfer" && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Token</span>
                <span className="font-mono font-medium text-[var(--fg)]">vUSDC (SEP-41)</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Est. Value</span>
                <span className="font-mono font-medium text-[var(--fg)] tabular-nums">
                  <NumberTicker
                    value={amountUsd * sharePriceRatio}
                    decimals={2}
                    prefix="$"
                    startOnView={false}
                  />
                </span>
              </div>
            </>
          )}

          {tab !== "transfer" && (
            <div className="t-acc pt-1" data-open={showDetails ? "true" : "false"}>
              <button
                type="button"
                aria-expanded={showDetails}
                onClick={() => setShowDetails((v) => !v)}
                className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--muted)] transition-colors hover:text-[var(--fg)]"
              >
                {showDetails ? "Show less" : "Show more"}
                <span className="t-acc-chevron">
                  <ChevronDown className="h-3 w-3" />
                </span>
              </button>

              <div className="t-acc-panel">
                <div className="t-acc-panel-inner">
                  <div className="mt-2.5 space-y-2.5 border-t border-[var(--border)] pt-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--muted)]">Exchange Rate</span>
                      <span className="font-mono text-[var(--fg)] tabular-nums">
                        1 vUSDC = ${sharePriceRatio.toFixed(4)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--muted)]">Max Slippage</span>
                      <div className="flex items-center gap-1">
                        {[10, 50, 100].map((bps) => (
                          <button
                            key={bps}
                            type="button"
                            onClick={() => setSlippageBps?.(bps)}
                            className={`relative rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                              slippageBps === bps
                                ? "border-[var(--accent)] font-semibold text-[var(--fg)]"
                                : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--fg)]"
                            }`}
                          >
                            {slippageBps === bps && (
                              <motion.span
                                layoutId="slippage-active-pill"
                                transition={SPRING_SWAP}
                                className="absolute inset-0 rounded-[5px] bg-[var(--accent-soft)]"
                                aria-hidden="true"
                              />
                            )}
                            <span className="relative z-10">{(bps / 100).toFixed(1)}%</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--muted)]">Min. Received</span>
                      <span className="font-mono font-medium text-[var(--fg)] tabular-nums">
                        {tab === "deposit"
                          ? `${minSharesOut.toFixed(4)} vUSDC`
                          : `$${minAssetsOut.toFixed(2)} USDC`}
                      </span>
                    </div>
                    {partnerId > 0 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[var(--muted)]">Partner Attribution</span>
                        <span className="font-mono font-medium text-[var(--accent)]">
                          #{partnerId}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </motion.div>
        </AnimatePresence>

        <Button
          type="button"
          size="lg"
          disabled={submitting || network === "mainnet" || exceedsBalance}
          onClick={
            !walletAddr
              ? onConnect ?? onSubmit
              : tab === "transfer"
                ? onTransferShares ?? onSubmit
                : tab === "withdraw"
                  ? handleWithdrawClick
                  : onSubmit
          }
          className="mt-5 w-full"
        >
          <TextMorph>
            {network === "mainnet"
              ? "Mainnet Read-Only"
              : submitting
                ? "Confirming..."
                : !walletAddr
                  ? tab === "deposit"
                    ? "Connect Wallet to Deposit"
                    : tab === "withdraw"
                      ? "Connect Wallet to Withdraw"
                      : "Connect Wallet to Transfer"
                  : tab === "deposit"
                    ? "Deposit USDC"
                    : tab === "withdraw"
                      ? isSyncWithdraw
                        ? "Withdraw USDC"
                        : "Request Async Redeem"
                      : "Transfer vUSDC"}
          </TextMorph>
        </Button>

        {tab === "withdraw" && walletAddr && pendingRedeem > 0 && network === "testnet" && (
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            {onFulfillRedeem && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={submitting}
                onClick={onFulfillRedeem}
                className="font-mono text-xs"
              >
                Fulfill ({(pendingRedeem / 10_000_000).toFixed(2)})
              </Button>
            )}
            {onCancelRedeem && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={submitting}
                onClick={onCancelRedeem}
                className="font-mono text-xs"
              >
                Cancel Queue
              </Button>
            )}
          </div>
        )}

        {walletAddr && network === "testnet" && tab === "deposit" && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={onHarvest}
              className="font-mono text-xs text-[var(--muted)] hover:text-[var(--fg)] transition-colors"
            >
              Harvest Yield
            </button>
            {onFundTestnet && userAssetBal < 50_0000000 && (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onFundTestnet}
                  className="font-mono text-xs text-[var(--accent)] hover:underline"
                >
                  Fund Testnet Account
                </button>
                <a
                  href="https://faucet.circle.com/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 font-mono text-xs text-[var(--muted)] hover:text-[var(--fg)] underline"
                >
                  USDC Faucet <ArrowUpRight className="h-3 w-3" />
                </a>
              </>
            )}
          </div>
        )}

        <AnimatePresence>
          {errorMsg && (
            <motion.div
              key={errorMsg}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2 }}
              className="t-input is-error is-shaking mt-3 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger)]"
            >
              {errorMsg}
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {txHash && (
            <motion.div
              key={txHash}
              initial={{ opacity: 0, y: 6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="mt-3 rounded-lg border border-[var(--positive)]/30 bg-[var(--positive-soft)] p-3 text-xs"
            >
              <div className="flex items-center gap-1.5 font-semibold text-[var(--positive)]">
                <StatusIcon status="success" size={16} decorative />
                Confirmed
              </div>
              <a
                href={`${explorerTxBase}${txHash}`}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1 font-mono text-[var(--fg)] underline"
              >
                {shortAddr(txHash)} <ArrowUpRight className="h-3 w-3" />
              </a>
            </motion.div>
          )}
        </AnimatePresence>
      </CardContent>
    </Card>
  );
}
