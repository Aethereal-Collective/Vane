import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, RefreshCw } from "lucide-react";
import { cleanAmountInput, compactNumber } from "@/lib/utils";
import { AnimatePresence, motion } from "motion/react";
import { Skeleton } from "skullet/react";
import { NumberTicker } from "@/components/motion/number-ticker";
import { TextMorph } from "@/components/motion/text-morph";
import { SPRING_SWAP } from "@/lib/ease";
import {
  VAULT_LIST,
  VAULTS,
  type NetworkMode,
  type VaultId,
  type VaultRegistryEntry,
} from "../lib/config";
import {
  computeWaterFillingAllocation,
  formatApy,
  formatVaultAmount,
  shortAddr,
  shortVenueName,
  type VenueRiskInput,
} from "../lib/risk";
import { addTokenToWallet } from "../lib/wallet";
import { useDisplayCurrency } from "../lib/currency";
import {
  fetchLiveQuote,
  fetchSacBalance,
  fetchSmartZapRoutes,
  type LiveVaultState,
} from "../lib/stellar";
import { type SmartRouteBundle, type SmartRouteCandidate } from "../lib/smartRouter";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Separator } from "./ui/separator";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";

export type ActionTab = "deposit" | "withdraw" | "transfer";

function AddToWalletButton({ contractId, symbol }: { contractId: string; symbol: string }) {
  const [state, setState] = useState<"idle" | "asking" | "added" | "manual">("idle");
  const [copied, setCopied] = useState(false);

  async function add() {
    setState("asking");
    const result = await addTokenToWallet(contractId).catch(() => "manual" as const);
    setState(result === "declined" ? "idle" : result);
  }

  if (state === "manual") {
    return (
      <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3 text-xs">
        <p className="text-[var(--muted)]">Add {symbol} in your wallet with this token address on Test Net:</p>
        <p className="mt-1.5 select-all break-all font-mono text-[11px] text-[var(--fg)]">{contractId}</p>
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(contractId).then(
              () => setCopied(true),
              () => {}
            )
          }
          className="mt-2 font-mono text-xs text-[var(--accent)] hover:underline"
        >
          {copied ? "Address copied" : "Copy address"}
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      disabled={state === "asking"}
      onClick={() => void add()}
      className="mt-3 block w-full text-center font-mono text-xs text-[var(--accent)] hover:underline disabled:opacity-60"
    >
      {state === "asking"
        ? "Confirm in your wallet"
        : state === "added"
          ? `${symbol} added to wallet`
          : `Add ${symbol} to wallet`}
    </button>
  );
}

interface VaultActionPanelProps {
  network: NetworkMode;
  activeVault?: VaultRegistryEntry;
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
  userLoading?: boolean;
  errorMsg: string;
  onSync: () => void;
  onSubmit: (opts?: { isMax?: boolean }) => void;
  onRequestRedeem?: () => void;
  onFulfillRedeem?: () => void;
  onCancelRedeem?: () => void;
  onTransferShares?: (opts?: { isMax?: boolean }) => void;
  onHarvest: () => void;
  slippageBps?: number;
  setSlippageBps?: (bps: number) => void;
  withdrawUnit?: "assets" | "shares";
  setWithdrawUnit?: (u: "assets" | "shares") => void;
  partnerId?: number;
  onConnect?: () => void;
  walletNetworkMismatch?: boolean;
  walletNetworkName?: string;
  onFundTestnet?: () => void | Promise<boolean | void>;
  hideBalances?: boolean;
  instantFreeLiquidityUsd?: number;
  venues?: VenueRiskInput[];
  prefillSignal?: {
    targetVault: VaultId;
    tab: ActionTab;
    payAsset?: VaultId;
    amount?: string;
    unit?: "assets" | "shares";
    percent?: 10 | 25 | 50 | 75 | 100;
    nonce: number;
  } | null;
  onZapSubmit?: (params: {
    payVaultId: VaultId;
    amountStroops: number;
    route: SmartRouteCandidate;
    minSwappedOut: number;
    minSharesOut: number;
  }) => Promise<void>;
}

export function VaultActionPanel({
  network,
  activeVault = VAULTS.xlm,
  vault,
  blendedApyBps = 0,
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
  userLoading = false,
  errorMsg,
  onSync,
  onSubmit,
  onRequestRedeem,
  onFulfillRedeem,
  onCancelRedeem,
  onTransferShares,
  onHarvest: _onHarvest,
  slippageBps = 50,
  setSlippageBps,
  withdrawUnit: controlledWithdrawUnit,
  setWithdrawUnit: controlledSetWithdrawUnit,
  partnerId = 0,
  onConnect,
  walletNetworkMismatch = false,
  walletNetworkName = "",
  onFundTestnet,
  hideBalances = false,
  instantFreeLiquidityUsd,
  venues = [],
  prefillSignal = null,
  onZapSubmit,
}: VaultActionPanelProps) {
  const [showDetails, setShowDetails] = useState(partnerId > 0);
  const { currency } = useDisplayCurrency();
  const [internalWithdrawUnit, setInternalWithdrawUnit] = useState<"assets" | "shares">("assets");
  const [liveQuoteOut, setLiveQuoteOut] = useState<number | null>(null);
  const [quoteLoading, setQuoteLoading] = useState<boolean>(false);
  const [payVaultId, setPayVaultId] = useState<VaultId>(activeVault.id);
  const [payAssetBalance, setPayAssetBalance] = useState<number>(0);
  const [payBalLoading, setPayBalLoading] = useState<boolean>(false);
  const [routeBundle, setRouteBundle] = useState<SmartRouteBundle | null>(null);
  const [routesLoading, setRoutesLoading] = useState<boolean>(false);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [showRoutes, setShowRoutes] = useState(false);
  const [highImpactConfirmed, setHighImpactConfirmed] = useState(false);
  const [isMaxSelected, setIsMaxSelected] = useState(false);
  const payVault = VAULTS[payVaultId] ?? activeVault;
  const isZapMode = tab === "deposit" && payVault.id !== activeVault.id;
  const activeRoute = useMemo<SmartRouteCandidate | null>(() => {
    if (!routeBundle) return null;
    if (selectedRouteId) {
      const found = routeBundle.routes.find((r) => r.id === selectedRouteId);
      if (found) return found;
    }
    return routeBundle.bestRoute;
  }, [routeBundle, selectedRouteId]);
  const tabDraftsRef = useRef<Record<ActionTab, string>>({
    deposit: amountInput,
    withdraw: "",
    transfer: "",
  });
  const prevTabRef = useRef<ActionTab>(tab);
  const prevVaultIdRef = useRef<VaultId>(activeVault.id);
  const withdrawUnit = controlledWithdrawUnit ?? internalWithdrawUnit;
  const setWithdrawUnit = controlledSetWithdrawUnit ?? setInternalWithdrawUnit;

  useEffect(() => {
    if (prevVaultIdRef.current !== activeVault.id) {
      prevVaultIdRef.current = activeVault.id;
      tabDraftsRef.current = { deposit: "", withdraw: "", transfer: "" };
      setAmountInput("");
    }
  }, [activeVault.id, setAmountInput]);

  useEffect(() => {
    if (prevTabRef.current !== tab) {
      tabDraftsRef.current[prevTabRef.current] = amountInput;
      prevTabRef.current = tab;
      setAmountInput(tabDraftsRef.current[tab] ?? "");
    } else {
      tabDraftsRef.current[tab] = amountInput;
    }
  }, [tab, amountInput, setAmountInput]);

  const parsedAmount = parseFloat(amountInput);
  const amountNum = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;
  const sharePriceRatio = vault && vault.sharePrice > 0 ? vault.sharePrice / 10_000_000 : 1;
  const isAssetInput = tab === "deposit" || (tab === "withdraw" && withdrawUnit === "assets");
  const zapAmountStroops =
    isMaxSelected && isZapMode
      ? payVault.id === "xlm"
        ? Math.max(0, payAssetBalance - 20_000_000)
        : payAssetBalance
      : Math.round(amountNum * 10_000_000);

  useEffect(() => {
    setIsMaxSelected(false);
  }, [tab, withdrawUnit, activeVault.id, payVaultId, walletAddr]);

  useEffect(() => {
    setLiveQuoteOut(null);
    if (tab === "transfer" || network !== "testnet" || amountNum <= 0) {
      setQuoteLoading(false);
      return;
    }
    const mode =
      tab === "deposit"
        ? "deposit"
        : withdrawUnit === "assets"
          ? "withdraw_assets"
          : "redeem_shares";
    const stroops = Math.round(amountNum * 10_000_000);
    if (!Number.isFinite(stroops) || stroops <= 0) {
      setQuoteLoading(false);
      return;
    }
    setQuoteLoading(true);
    let cancelled = false;
    const timer = window.setTimeout(() => {
      fetchLiveQuote(network, mode, stroops, activeVault.id)
        .then((out) => {
          if (!cancelled) {
            if (out > 0) setLiveQuoteOut(out / 10_000_000);
            setQuoteLoading(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setLiveQuoteOut(null);
            setQuoteLoading(false);
          }
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [network, activeVault.id, tab, withdrawUnit, amountNum]);

  const lastAppliedPrefillNonceRef = useRef<number>(0);

  useEffect(() => {
    const nextPayVault =
      prefillSignal &&
      prefillSignal.targetVault === activeVault.id &&
      prefillSignal.tab === "deposit" &&
      prefillSignal.nonce !== lastAppliedPrefillNonceRef.current
        ? (prefillSignal.payAsset ?? activeVault.id)
        : activeVault.id;
    setPayVaultId(nextPayVault);
    setLiveQuoteOut(null);
    setRouteBundle(null);
    setSelectedRouteId(null);
    setShowRoutes(false);
    setHighImpactConfirmed(false);
  }, [activeVault.id, prefillSignal]);

  useEffect(() => {
    if (!prefillSignal || prefillSignal.targetVault !== activeVault.id) return;
    if (prefillSignal.nonce === lastAppliedPrefillNonceRef.current) return;
    lastAppliedPrefillNonceRef.current = prefillSignal.nonce;
    let resolvedAmount = prefillSignal.amount;
    if (prefillSignal.unit) setWithdrawUnit(prefillSignal.unit);
    if (prefillSignal.percent) {
      const pct = prefillSignal.percent;
      if (prefillSignal.tab === "deposit") {
        const payId = prefillSignal.payAsset ?? activeVault.id;
        const rawBal = payId === activeVault.id ? userAssetBal : payAssetBalance;
        const maxStroops =
          pct === 100 && payId === "xlm"
            ? Math.max(0, rawBal - 20_000_000)
            : rawBal;
        if (maxStroops > 0) {
          resolvedAmount = ((maxStroops * pct) / 100 / 10_000_000).toFixed(4).replace(/\.?0+$/, "");
        }
        setIsMaxSelected(pct === 100);
      } else {
        const shareAmt = (userShares / 10_000_000) * (pct / 100);
        const outVal =
          prefillSignal.tab === "withdraw" && withdrawUnit === "assets"
            ? shareAmt * sharePriceRatio
            : shareAmt;
        if (outVal > 0) {
          resolvedAmount = outVal.toFixed(4).replace(/\.?0+$/, "");
        }
        setIsMaxSelected(pct === 100);
      }
    }
    if (resolvedAmount !== undefined) {
      tabDraftsRef.current[prefillSignal.tab] = resolvedAmount;
      setAmountInput(resolvedAmount);
    }
    if (prefillSignal.tab === "deposit") {
      setPayVaultId(prefillSignal.payAsset ?? activeVault.id);
    }
    setTab(prefillSignal.tab);
  }, [
    prefillSignal,
    activeVault.id,
    setAmountInput,
    setWithdrawUnit,
    setTab,
    userAssetBal,
    payAssetBalance,
    userShares,
    withdrawUnit,
    sharePriceRatio,
  ]);

  useEffect(() => {
    if (tab !== "deposit") {
      setPayVaultId(activeVault.id);
      setRouteBundle(null);
      setSelectedRouteId(null);
      setShowRoutes(false);
      setHighImpactConfirmed(false);
    }
  }, [tab, activeVault.id]);

  useEffect(() => {
    setHighImpactConfirmed(false);
  }, [amountNum, payVaultId, selectedRouteId]);

  const prevPayKeyRef = useRef<string>("");

  useEffect(() => {
    if (!walletAddr || !isZapMode) {
      prevPayKeyRef.current = "";
      setPayAssetBalance(0);
      setPayBalLoading(false);
      return;
    }
    const payKey = `${walletAddr}:${payVault.assetId}`;
    if (prevPayKeyRef.current !== payKey) {
      prevPayKeyRef.current = payKey;
      setPayAssetBalance(0);
      setPayBalLoading(true);
    }
    let cancelled = false;
    fetchSacBalance(walletAddr, payVault.assetId)
      .then((bal) => {
        if (!cancelled) {
          setPayAssetBalance(bal);
          setPayBalLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setPayBalLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [walletAddr, isZapMode, payVault.assetId, userShares, userAssetBal, vault?.totalAssets]);

  useEffect(() => {
    setRouteBundle(null);
    if (!isZapMode || network !== "testnet" || zapAmountStroops <= 0) {
      setRoutesLoading(false);
      return;
    }
    if (!Number.isFinite(zapAmountStroops) || zapAmountStroops <= 0) {
      setRoutesLoading(false);
      return;
    }
    setRoutesLoading(true);
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const hasSufficientBalance = payAssetBalance >= zapAmountStroops;
      fetchSmartZapRoutes(
        network,
        payVault.id,
        activeVault.id,
        zapAmountStroops,
        slippageBps,
        walletAddr,
        hasSufficientBalance
      )
        .then((bundle) => {
          if (!cancelled) {
            setRouteBundle(bundle);
            setRoutesLoading(false);
          }
        })
        .catch(() => {
          if (!cancelled) setRoutesLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isZapMode, network, zapAmountStroops, payVault.id, activeVault.id, slippageBps, walletAddr, payAssetBalance]);

  function applyPercent(pct: number) {
    if (!walletAddr) return;
    const rawUsdOrShares =
      tab === "deposit"
        ? (isZapMode ? payAssetBalance : userAssetBal) / 10_000_000
        : tab === "withdraw" && withdrawUnit === "assets"
          ? (userShares / 10_000_000) * sharePriceRatio
          : userShares / 10_000_000;
    const isNativeXlmDeposit =
      tab === "deposit" && (isZapMode ? payVault.id : activeVault.id) === "xlm";
    const usable =
      isNativeXlmDeposit && pct === 100
        ? Math.max(0, rawUsdOrShares - 2)
        : rawUsdOrShares;
    const val = (usable * pct) / 100;
    setIsMaxSelected(pct === 100 && val > 0);
    if (val <= 0) {
      setAmountInput("0");
      return;
    }
    if (val < 0.001) {
      const floored = Math.floor(val * 10_000_000) / 10_000_000;
      setAmountInput(floored.toFixed(7).replace(/\.?0+$/, ""));
      return;
    }
    if (val < 1) {
      const floored = Math.floor(val * 1_000_000) / 1_000_000;
      setAmountInput(floored.toFixed(6).replace(/\.?0+$/, ""));
      return;
    }
    const floored = Math.floor(val * 100) / 100;
    setAmountInput(floored.toFixed(2));
  }

  const withdrawAssetsUsd =
    tab === "withdraw"
      ? withdrawUnit === "assets"
        ? amountNum
        : liveQuoteOut !== null
          ? liveQuoteOut
          : amountNum * sharePriceRatio
      : amountNum;
  const estSharesOut =
    isZapMode && activeRoute
      ? activeRoute.estimatedShares / 10_000_000
      : tab === "deposit" && liveQuoteOut !== null
        ? liveQuoteOut
        : sharePriceRatio > 0
          ? amountNum / sharePriceRatio
          : amountNum;
  const estSharesBurned =
    tab === "withdraw"
      ? withdrawUnit === "shares"
        ? amountNum
        : liveQuoteOut !== null
          ? liveQuoteOut
          : sharePriceRatio > 0
            ? amountNum / sharePriceRatio
            : amountNum
      : 0;
  const effectiveSwappedAssets =
    isZapMode && activeRoute ? activeRoute.amountOut / 10_000_000 : amountNum;
  const estAnnualYieldUsd = (effectiveSwappedAssets * blendedApyBps) / 10_000;

  const withdrawQueueSteps = useMemo(() => {
    const idleUsdVal = (vault?.idleAssets ?? 0) / 10_000_000;
    let remaining = withdrawAssetsUsd;
    const steps: Array<{ label: string; exitProfile: string; drawnUsd: number; availableUsd: number }> = [];
    const idleDraw = Math.min(remaining, idleUsdVal);
    steps.push({
      label: "Idle Buffer",
      exitProfile: "Instant",
      drawnUsd: idleDraw,
      availableUsd: idleUsdVal,
    });
    remaining = Math.max(0, remaining - idleDraw);

    if (venues.length > 0) {
      const wf = computeWaterFillingAllocation(venues, Math.max(1, withdrawAssetsUsd), vault?.idleBufferBps ?? 1000);
      const ordered = [...wf.entries]
        .filter((e) => e.venue.realAssets > 0)
        .sort((a, b) => a.withdrawQueueRank - b.withdrawQueueRank);
      for (const item of ordered) {
        const avail = item.venue.realAssets / 10_000_000;
        const canInstant =
          item.venue.exitProfile === "Instant" &&
          (item.venue.status === "Active" || item.venue.status === "WindDown");
        const draw = canInstant ? Math.min(remaining, avail) : 0;
        steps.push({
          label: shortVenueName(item.venue.name),
          exitProfile: canInstant
            ? item.venue.status === "WindDown"
              ? "WindDown · Instant"
              : "Instant"
            : item.venue.status !== "Active"
              ? item.venue.status
              : item.venue.exitProfile,
          drawnUsd: draw,
          availableUsd: avail,
        });
        remaining = Math.max(0, remaining - draw);
      }
    }
    return { steps, asyncRemainderUsd: remaining };
  }, [vault?.idleAssets, vault?.idleBufferBps, venues, withdrawAssetsUsd]);

  const idleUsd = (vault?.idleAssets ?? 0) / 10_000_000;
  const freeLiquidityUsd =
    instantFreeLiquidityUsd !== undefined ? Math.max(idleUsd, instantFreeLiquidityUsd) : idleUsd;
  const isSyncWithdraw = withdrawAssetsUsd <= freeLiquidityUsd;
  const isIdleOnlyWithdraw = withdrawAssetsUsd <= idleUsd;
  const slipFactor = 1 - slippageBps / 10_000;
  const minSharesOut = estSharesOut * slipFactor;
  const minAssetsOut = withdrawAssetsUsd * slipFactor;
  const maxAvailable =
    tab === "deposit"
      ? (isZapMode ? payAssetBalance : userAssetBal) / 10_000_000
      : tab === "withdraw" && withdrawUnit === "assets"
        ? (userShares / 10_000_000) * sharePriceRatio
        : userShares / 10_000_000;
  const balanceLoading = Boolean(walletAddr && (isZapMode ? payBalLoading : userLoading));
  const exceedsBalance = Boolean(walletAddr && !balanceLoading && amountNum > maxAvailable + 0.0001);
  const depositPaused = Boolean(vault?.paused && tab === "deposit");

  function handleWithdrawClick() {
    if (isSyncWithdraw || !onRequestRedeem) {
      onSubmit({ isMax: isMaxSelected });
    } else {
      onRequestRedeem();
    }
  }

  async function handleFundClick() {
    const res = await onFundTestnet?.();
    if (res !== false && activeVault.id !== "xlm" && userAssetBal === 0) {
      setPayVaultId("xlm");
      if (walletAddr) {
        const bal = await fetchSacBalance(walletAddr, VAULTS.xlm.assetId).catch(() => 0);
        setPayAssetBalance(bal);
      }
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
        <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span>{isAssetInput ? "Amount" : "Shares"}</span>
            {tab === "withdraw" && (
              <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5 font-mono text-[10px]">
                {(["assets", "shares"] as const).map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    onClick={() => setWithdrawUnit(unit)}
                    className={`relative rounded px-1.5 py-0.5 transition-colors ${
                      withdrawUnit === unit
                        ? "font-semibold text-[var(--fg)]"
                        : "text-[var(--muted)] hover:text-[var(--fg)]"
                    }`}
                  >
                    {withdrawUnit === unit && (
                      <motion.span
                        layoutId="withdraw-unit-pill"
                        transition={SPRING_SWAP}
                        className="absolute inset-0 rounded bg-[var(--surface)] shadow-xs"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">{unit === "assets" ? activeVault.assetSymbol : activeVault.shareSymbol}</span>
                  </button>
                ))}
              </div>
            )}
          </span>
          <span
            title={
              walletAddr
                ? tab === "deposit"
                  ? formatVaultAmount(isZapMode ? payAssetBalance : userAssetBal, {
                      unitPrefix: (isZapMode ? payVault : activeVault).unitPrefix,
                      assetSymbol: (isZapMode ? payVault : activeVault).assetSymbol,
                      preserveNative: true,
                    })
                  : `${(userShares / 10_000_000).toFixed(2)} ${activeVault.shareSymbol}`
                : undefined
            }
            className="font-mono tabular-nums whitespace-nowrap"
          >
            {!walletAddr ? (
              "Wallet not connected"
            ) : (
              <Skeleton loading={balanceLoading}>
                <span>
                  {balanceLoading
                    ? "Balance: 1,000.00 XLM"
                    : hideBalances
                      ? "Balance: ••••••"
                      : tab === "deposit"
                        ? `Balance: ${formatVaultAmount(isZapMode ? payAssetBalance : userAssetBal, {
                            unitPrefix: (isZapMode ? payVault : activeVault).unitPrefix,
                            assetSymbol: (isZapMode ? payVault : activeVault).assetSymbol,
                            preserveNative: true,
                          })}`
                        : tab === "withdraw" && withdrawUnit === "assets"
                          ? `Avail: ${formatVaultAmount(userShares * sharePriceRatio, {
                              unitPrefix: activeVault.unitPrefix,
                              assetSymbol: activeVault.assetSymbol,
                              preserveNative: true,
                            })}`
                          : `Balance: ${(userShares / 10_000_000).toFixed(2)} ${activeVault.shareSymbol}`}
                </span>
              </Skeleton>
            )}
          </span>
        </div>

        <div className="relative mt-2 flex items-center">
          {isAssetInput && (isZapMode ? payVault.unitPrefix : activeVault.unitPrefix) && (
            <span className="pointer-events-none absolute left-3.5 font-mono text-base font-semibold text-[var(--muted)]">
              {isZapMode ? payVault.unitPrefix : activeVault.unitPrefix}
            </span>
          )}
          <Input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            aria-label={
              isAssetInput
                ? `Amount in ${(isZapMode ? payVault : activeVault).assetSymbol}`
                : `Shares amount in ${activeVault.shareSymbol}`
            }
            value={amountInput}
            onChange={(e) => {
              setIsMaxSelected(false);
              setAmountInput(cleanAmountInput(e.target.value));
            }}
            className={`${
              isAssetInput && (isZapMode ? payVault.unitPrefix : activeVault.unitPrefix)
                ? "pl-7"
                : "pl-3.5"
            } ${tab === "deposit" ? "pr-24" : "pr-16"} h-12 text-xl ${
              exceedsBalance ? "border-[var(--danger)] focus-visible:ring-[var(--danger)]" : ""
            }`}
            placeholder="0.00"
          />
          {tab === "deposit" ? (
            <Select value={payVaultId} onValueChange={(v) => setPayVaultId(v as VaultId)}>
              <SelectTrigger
                aria-label="Pay with asset"
                className="absolute right-2 h-8 w-auto min-w-[78px] gap-1 rounded-md border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 font-mono text-xs font-semibold text-[var(--fg)] focus:ring-1 focus:ring-[var(--accent)]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                {VAULT_LIST.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.assetSymbol}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <span className="pointer-events-none absolute right-3.5 font-mono text-xs font-medium text-[var(--muted)]">
              {isAssetInput ? activeVault.assetSymbol : activeVault.shareSymbol}
            </span>
          )}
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
                disabled={!walletAddr || (tab === "deposit" && isZapMode && payBalLoading)}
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
              {isZapMode && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--muted)]">Best Route</span>
                    <Skeleton loading={Boolean(routesLoading && !activeRoute)}>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-medium text-[var(--fg)]">
                          {activeRoute ? activeRoute.pathLabel : `${payVault.assetSymbol} -> ${activeVault.assetSymbol}`}
                        </span>
                        {activeRoute?.isBestReturn && (
                          <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent)]">
                            Best Return
                          </span>
                        )}
                        {routeBundle && routeBundle.savingsVsRunnerUpPct >= 0.1 && activeRoute?.isBestReturn && (
                          <span className="rounded bg-[var(--positive-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--positive)]">
                            +{routeBundle.savingsVsRunnerUpPct.toFixed(1)}%
                          </span>
                        )}
                      </div>
                    </Skeleton>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--muted)]">Est. Output</span>
                    <Skeleton loading={Boolean(routesLoading && !activeRoute)}>
                      <span className="font-mono font-medium text-[var(--fg)] tabular-nums">
                        {activeRoute
                          ? formatVaultAmount(activeRoute.amountOut, {
                              unitPrefix: activeVault.unitPrefix,
                              assetSymbol: activeVault.assetSymbol,
                              preserveNative: true,
                            })
                          : amountNum > 0
                            ? formatVaultAmount(1_000_000_000, {
                                unitPrefix: activeVault.unitPrefix,
                                assetSymbol: activeVault.assetSymbol,
                                preserveNative: true,
                              })
                            : formatVaultAmount(0, {
                                unitPrefix: activeVault.unitPrefix,
                                assetSymbol: activeVault.assetSymbol,
                                preserveNative: true,
                              })}
                      </span>
                    </Skeleton>
                  </div>
                  {activeRoute && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--muted)]">Price Impact</span>
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-mono font-medium tabular-nums ${
                            activeRoute.impactSeverity === "critical"
                              ? "text-[var(--danger)]"
                              : activeRoute.impactSeverity === "high"
                                ? "text-[var(--warning)]"
                                : activeRoute.impactSeverity === "low"
                                  ? "text-[var(--positive)]"
                                  : "text-[var(--fg)]"
                          }`}
                        >
                          {activeRoute.impactUnknown ? "Unknown" : `${activeRoute.priceImpactPct.toFixed(2)}%`}
                        </span>
                        {routeBundle && routeBundle.routes.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setShowRoutes((v) => !v)}
                            className="font-mono text-[11px] font-medium text-[var(--accent)] hover:underline"
                          >
                            {showRoutes ? "Hide routes" : `Compare ${routeBundle.routes.length} routes`}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {showRoutes && routeBundle && (
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 space-y-1.5">
                      {routeBundle.routes.map((route) => {
                        const isSelected = activeRoute?.id === route.id;
                        return (
                          <button
                            key={route.id}
                            type="button"
                            onClick={() => setSelectedRouteId(route.id)}
                            className={`w-full rounded-md border p-2 text-left transition-colors ${
                              isSelected
                                ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                                : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--fg)]/30"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] font-semibold text-[var(--fg)]">
                                {route.label}
                              </span>
                              <div className="flex items-center gap-1">
                                {route.tags.slice(0, 2).map((tag) => (
                                  <span
                                    key={tag}
                                    className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                                      tag === "Best Return"
                                        ? "bg-[var(--accent)] text-[var(--btn-ink)]"
                                        : tag === "Lowest Impact"
                                          ? "bg-[var(--positive-soft)] text-[var(--positive)]"
                                          : tag === "Native SDEX"
                                            ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                                            : "bg-[var(--surface-subtle)] text-[var(--muted)]"
                                    }`}
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                              <span className="text-[var(--muted)]">{route.pathLabel}</span>
                              <span className="font-medium text-[var(--fg)]">
                                {formatVaultAmount(route.amountOut, {
                                  unitPrefix: activeVault.unitPrefix,
                                  assetSymbol: activeVault.assetSymbol,
                                  preserveNative: true,
                                })}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--muted)] tabular-nums">
                              <span>Impact: {route.impactUnknown ? "Unknown" : `${route.priceImpactPct.toFixed(2)}%`}</span>
                              <span>
                                {(route.estimatedShares / 10_000_000).toFixed(4)} {activeVault.shareSymbol}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {activeRoute && (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                      <span>Execution</span>
                      <span className="font-mono">
                        {activeRoute.kind === "sdex"
                          ? "2-TX: SDEX swap + vault deposit"
                          : "1-TX atomic"}
                      </span>
                    </div>
                  )}

                  {activeRoute?.impactSeverity === "high" && (
                    <div className="rounded-lg border border-[var(--warning)]/35 bg-[var(--warning)]/10 px-2.5 py-2 text-[11px] text-[var(--warning)]">
                      Moderate-to-high price impact ({activeRoute.priceImpactPct.toFixed(2)}%). Review route output before confirming.
                    </div>
                  )}

                  {activeRoute?.impactSeverity === "critical" && (
                    <div className="rounded-lg border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-2.5 py-2 text-[11px] text-[var(--danger)] space-y-1.5">
                      <div>
                        {activeRoute.impactUnknown
                          ? "The price impact of this route could not be measured. Check the output amount before you confirm."
                          : `High price impact (${activeRoute.priceImpactPct.toFixed(2)}%) due to pool depth. Lower trade size or confirm to proceed.`}
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer font-medium text-[var(--fg)]">
                        <Checkbox
                          checked={highImpactConfirmed}
                          onCheckedChange={(v) => setHighImpactConfirmed(v === true)}
                          className="h-3.5 w-3.5"
                        />
                        <span>I accept the price impact on this route</span>
                      </label>
                    </div>
                  )}
                </>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Est. Shares</span>
                <Skeleton loading={Boolean(quoteLoading || (isZapMode && routesLoading))}>
                  <span className="font-mono font-medium text-[var(--fg)] tabular-nums">
                    {quoteLoading || (isZapMode && routesLoading) ? (
                      `100.0000 ${activeVault.shareSymbol}`
                    ) : estSharesOut >= 1_000_000 ? (
                      `${compactNumber(estSharesOut)} ${activeVault.shareSymbol}`
                    ) : (
                      <NumberTicker
                        value={estSharesOut}
                        decimals={4}
                        suffix={` ${activeVault.shareSymbol}`}
                        startOnView={false}
                      />
                    )}
                  </span>
                </Skeleton>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Est. Annual Yield ({formatApy(blendedApyBps)})</span>
                <span className="font-mono font-semibold text-[var(--accent)] tabular-nums">
                  {currency !== "USD" || estAnnualYieldUsd >= 1_000_000 ? (
                    `+${formatVaultAmount(Math.round(estAnnualYieldUsd * 10_000_000), {
                      unitPrefix: activeVault.unitPrefix,
                      assetSymbol: activeVault.assetSymbol,
                      compact: estAnnualYieldUsd >= 1_000_000,
                    })} / yr`
                  ) : (
                    <NumberTicker
                      value={estAnnualYieldUsd}
                      decimals={2}
                      prefix={activeVault.unitPrefix ? `+${activeVault.unitPrefix}` : "+"}
                      suffix={activeVault.unitPrefix ? " / yr" : ` ${activeVault.assetSymbol} / yr`}
                      startOnView={false}
                    />
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Projected (1D / 30D)</span>
                <span className="font-mono text-[var(--fg-body)] tabular-nums">
                  +{formatVaultAmount(Math.round((estAnnualYieldUsd / 365) * 10_000_000), {
                    unitPrefix: activeVault.unitPrefix,
                    assetSymbol: activeVault.assetSymbol,
                  })} / +{formatVaultAmount(Math.round((estAnnualYieldUsd / 12) * 10_000_000), {
                    unitPrefix: activeVault.unitPrefix,
                    assetSymbol: activeVault.assetSymbol,
                  })}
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
                  {formatVaultAmount(freeLiquidityUsd * 10_000_000, {
                    unitPrefix: activeVault.unitPrefix,
                    assetSymbol: activeVault.assetSymbol,
                  })}
                </span>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--muted)]">Liquidity Depth Coverage</span>
                  <span className="font-mono text-[var(--fg-body)] tabular-nums">
                    {freeLiquidityUsd > 0
                      ? `${Math.min(100, (withdrawAssetsUsd / freeLiquidityUsd) * 100).toFixed(1)}% of instant pool`
                      : "Async Queue"}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                  <div
                    className={`h-full transition-all duration-200 ${
                      isIdleOnlyWithdraw
                        ? "bg-[var(--positive)]"
                        : isSyncWithdraw
                          ? "bg-[var(--accent)]"
                          : "bg-[var(--warning)]"
                    }`}
                    style={{
                      width: `${
                        freeLiquidityUsd > 0
                          ? Math.min(100, Math.max(4, (withdrawAssetsUsd / freeLiquidityUsd) * 100))
                          : 100
                      }%`,
                    }}
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Est. Shares Burned</span>
                <span className="font-mono font-medium text-[var(--fg)] tabular-nums">
                  {estSharesBurned >= 1_000_000
                    ? `${compactNumber(estSharesBurned)} ${activeVault.shareSymbol}`
                    : `${estSharesBurned.toFixed(4)} ${activeVault.shareSymbol}`}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Vault Idle Buffer</span>
                <span className="font-mono font-medium text-[var(--fg-body)] tabular-nums">
                  {formatVaultAmount(vault?.idleAssets ?? 0, {
                    unitPrefix: activeVault.unitPrefix,
                    assetSymbol: activeVault.assetSymbol,
                  })}
                </span>
              </div>
              {withdrawQueueSteps.steps.length > 0 && (
                <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-[var(--fg)]">Withdraw Queue (Unwind Order)</span>
                    <span className="font-mono text-[10px] text-[var(--muted)]">
                      {withdrawQueueSteps.asyncRemainderUsd > 0 ? "Partial Async" : "100% Sync"}
                    </span>
                  </div>
                  {withdrawQueueSteps.steps.slice(0, 4).map((s, idx) => (
                    <div key={s.label} className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                      <span className="truncate text-[var(--fg-body)]">
                        #{idx} {s.label}{" "}
                        <span className="text-[10px] text-[var(--muted)]">({s.exitProfile})</span>
                      </span>
                      <span className={s.drawnUsd > 0 ? "text-[var(--accent)] font-medium" : "text-[var(--muted)]"}>
                        {s.drawnUsd > 0
                          ? `-${activeVault.unitPrefix}${s.drawnUsd.toFixed(2)}${activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`}`
                          : `${activeVault.unitPrefix}${s.availableUsd.toFixed(0)}${activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`} avail`}
                      </span>
                    </div>
                  ))}
                  {withdrawQueueSteps.asyncRemainderUsd > 0 && (
                    <div className="flex items-center justify-between border-t border-[var(--border)] pt-1 font-mono text-[11px] text-[var(--warning)] tabular-nums">
                      <span>Async Queue Remainder</span>
                      <span>
                        {activeVault.unitPrefix}
                        {withdrawQueueSteps.asyncRemainderUsd.toFixed(2)}
                        {activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`}
                      </span>
                    </div>
                  )}
                </div>
              )}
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
                <span className="font-mono font-medium text-[var(--fg)]">{activeVault.shareSymbol} (SEP-41)</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Est. Value</span>
                <span className="font-mono font-medium text-[var(--fg)] tabular-nums">
                  <NumberTicker
                    value={amountNum * sharePriceRatio}
                    decimals={2}
                    prefix={activeVault.unitPrefix}
                    suffix={activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`}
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
                        1 {activeVault.shareSymbol} = {activeVault.unitPrefix}
                        {sharePriceRatio.toFixed(4)}
                        {activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`}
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
                      <span className="text-[var(--muted)]">
                        {tab === "withdraw" && withdrawUnit === "assets"
                          ? "Max Shares Burned"
                          : "Min. Received"}
                      </span>
                      <span className="font-mono font-medium text-[var(--fg)] tabular-nums">
                        {tab === "deposit"
                          ? `${minSharesOut.toFixed(4)} ${activeVault.shareSymbol}`
                          : tab === "withdraw" && withdrawUnit === "assets"
                            ? `${(estSharesBurned * (1 + slippageBps / 10_000)).toFixed(4)} ${activeVault.shareSymbol}`
                            : `${activeVault.unitPrefix}${minAssetsOut.toFixed(2)} ${activeVault.assetSymbol}`}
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

        {walletAddr && walletNetworkMismatch && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-[var(--warning)]/40 bg-[var(--bg-2)] p-3 text-xs text-[var(--warning)]"
          >
            Wallet is on {walletNetworkName || "a different network"}. Select Stellar Test Net in your wallet extension to sign transactions.
          </div>
        )}

        <Button
          type="button"
          size="lg"
          disabled={
            submitting ||
            network === "mainnet" ||
            (Boolean(walletAddr) && walletNetworkMismatch) ||
            exceedsBalance ||
            depositPaused ||
            (isZapMode &&
              Boolean(walletAddr) &&
              (routesLoading ||
                !activeRoute ||
                activeRoute.amountOut <= 0 ||
                (activeRoute.impactSeverity === "critical" && !highImpactConfirmed)))
          }
          onClick={
            !walletAddr
              ? () => (onConnect ? onConnect() : onSubmit())
              : tab === "transfer"
                ? () => (onTransferShares ? onTransferShares({ isMax: isMaxSelected }) : onSubmit({ isMax: isMaxSelected }))
                : tab === "withdraw"
                  ? handleWithdrawClick
                  : isZapMode && onZapSubmit && activeRoute
                    ? () =>
                        void onZapSubmit({
                          payVaultId: payVault.id,
                          amountStroops: zapAmountStroops,
                          route: activeRoute,
                          minSwappedOut: activeRoute.minSwappedOut,
                          minSharesOut: activeRoute.minSharesOut,
                        })
                    : () => onSubmit({ isMax: isMaxSelected })
          }
          className="mt-5 w-full"
        >
          <TextMorph>
            {network === "mainnet"
              ? "Read-Only"
              : Boolean(walletAddr) && walletNetworkMismatch
                ? "Wrong Wallet Network"
                : depositPaused
                  ? "Vault Paused"
                  : submitting
                    ? "Confirming..."
                    : !walletAddr
                      ? tab === "deposit"
                        ? isZapMode
                          ? "Connect Wallet to Swap & Deposit"
                          : "Connect Wallet to Deposit"
                        : tab === "withdraw"
                          ? "Connect Wallet to Withdraw"
                          : "Connect Wallet to Transfer"
                      : tab === "deposit"
                        ? isZapMode
                          ? "Swap & Deposit"
                          : `Deposit ${activeVault.assetSymbol}`
                        : tab === "withdraw"
                          ? isSyncWithdraw
                            ? withdrawUnit === "assets"
                              ? `Withdraw Exact ${activeVault.assetSymbol}`
                              : `Withdraw ${activeVault.assetSymbol}`
                            : "Request Async Redeem"
                          : `Transfer ${activeVault.shareSymbol}`}
          </TextMorph>
        </Button>

        {walletAddr && !walletNetworkMismatch && network === "testnet" && userShares > 0 && (
          <AddToWalletButton
            key={activeVault.id + walletAddr}
            contractId={activeVault.routerId}
            symbol={activeVault.shareSymbol}
          />
        )}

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

        {!walletAddr && network === "testnet" && (
          <p className="mt-3 text-center text-[11px] leading-relaxed text-[var(--muted)]">
            New to Stellar? Connect with{" "}
            <a
              href="https://varialwallet.com/"
              target="_blank"
              rel="noreferrer"
              className="text-[var(--fg)] underline hover:text-[var(--accent)]"
            >
              Varial
            </a>
            {" "}or{" "}
            <a
              href="https://metamask.io/"
              target="_blank"
              rel="noreferrer"
              className="text-[var(--fg)] underline hover:text-[var(--accent)]"
            >
              MetaMask Stellar
            </a>
            {" "}to deposit.
          </p>
        )}

        {walletAddr && network === "testnet" && tab === "deposit" && !balanceLoading && (isZapMode ? payAssetBalance === 0 : userAssetBal === 0) && onFundTestnet && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-3 py-2.5 text-xs">
            <span className="text-[var(--fg)]">
              Need funds to try Vane? Claim 10,000 XLM for vXLM or Zap-In to vUSDC / vEUR.
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleFundClick()}
                className="rounded-md bg-[var(--btn)] px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--btn-ink)] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                Get 10,000 XLM
              </button>
              <a
                href={activeVault.id === "eur" ? "https://faucet.circle.com/" : "https://testnet.blend.capital/"}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 font-mono text-[11px] text-[var(--fg)] hover:border-[var(--accent)]"
              >
                {activeVault.id === "eur" ? "EURC Faucet" : "USDC Faucet"} <ArrowUpRight className="h-3 w-3" />
              </a>
            </div>
          </div>
        )}

        {walletAddr && network === "testnet" && tab === "deposit" && onFundTestnet && userAssetBal < 50_0000000 && (isZapMode ? payAssetBalance : userAssetBal) > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleFundClick()}
              className="font-mono text-xs text-[var(--accent)] hover:underline"
            >
              Get XLM
            </button>
            <a
              href={activeVault.id === "eur" ? "https://faucet.circle.com/" : "https://testnet.blend.capital/"}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 font-mono text-xs text-[var(--muted)] hover:text-[var(--fg)] underline"
            >
              {activeVault.id === "eur" ? "EURC Faucet" : "USDC Faucet"} <ArrowUpRight className="h-3 w-3" />
            </a>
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
      </CardContent>
    </Card>
  );
}
