import { extractErrorMessage } from "../lib/utils";
import { StrKey } from "@stellar/stellar-sdk";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { ToastItem } from "../components/ToastStack";
import type { ActionTab } from "../components/VaultActionPanel";
import {
  type NetworkMode,
  VANE_CONTRACTS,
  type VaultId,
  type VaultRegistryEntry,
  VAULTS,
} from "../lib/config";
import { getRouteTopology, type SmartRouteCandidate } from "../lib/smartRouter";
import {
  ensureVaultAssetTrustline,
  executeCancelRedeem,
  executeDepositWithPartner,
  executeFulfillRedeem,
  executeHarvest,
  executeRequestRedeem,
  executeSdexSwapAndDeposit,
  executeTransferShares,
  executeWithdrawAssets,
  executeWithdrawMin,
  executeZapDeposit,
  executeZapDepositMultiHop,
  executeZapDepositSplit,
  fetchLiveQuote,
  fundTestnetAccount,
  type LiveVaultState,
  UNCONFIRMED,
} from "../lib/stellar";

interface CreateVaultTransactionsDeps {
  submittingRef: RefObject<boolean>;
  setSubmitting: Dispatch<SetStateAction<boolean>>;
  updateToast: (id: string, patch: Partial<Omit<ToastItem, "id">>, autoCloseMs?: number) => void;
  loadSnapshot: (silent?: boolean) => Promise<void>;
  walletAddr: string;
  handleConnect: () => Promise<void>;
  activeVault: VaultRegistryEntry;
  setErrorMsg: Dispatch<SetStateAction<string>>;
  setTxHash: Dispatch<SetStateAction<string>>;
  pushToast: (item: Omit<ToastItem, "id">, autoCloseMs?: number) => string;
  setAmountInput: Dispatch<SetStateAction<string>>;
  loadActivity: () => Promise<void>;
  amountInput: string;
  tab: ActionTab;
  userAssetBal: number;
  userShares: number;
  withdrawUnit: "assets" | "shares";
  vault: LiveVaultState | null;
  slippageBps: number;
  partnerId: number;
  vaultId: VaultId;
  userVaultMap: Partial<
    Record<
      VaultId,
      {
        vaultShares: number;
        assetBalance: number;
        pendingRedeem: number;
        costBasisUsd: number | null;
        loaded: boolean;
      }
    >
  >;
  transferTo: string;
  network: NetworkMode;
}

/** Everything a signed-in user can send. Each handler shows its own progress and refreshes the vault after. */
export function createVaultTransactions({
  submittingRef,
  setSubmitting,
  updateToast,
  loadSnapshot,
  walletAddr,
  handleConnect,
  activeVault,
  setErrorMsg,
  setTxHash,
  pushToast,
  setAmountInput,
  loadActivity,
  amountInput,
  tab,
  userAssetBal,
  userShares,
  withdrawUnit,
  vault,
  slippageBps,
  partnerId,
  vaultId,
  userVaultMap,
  transferTo,
  network,
}: CreateVaultTransactionsDeps) {
  // State updates a render late, so a fast double click needs a synchronous lock.
  function beginSubmit(): boolean {
    if (submittingRef.current) return false;
    submittingRef.current = true;
    setSubmitting(true);
    return true;
  }

  function endSubmit() {
    submittingRef.current = false;
    setSubmitting(false);
  }

  /** A transaction nobody has confirmed may still land, so it is not shown as failed. */
  function reportFailure(toastId: string, title: string, msg: string) {
    const unknown = msg.startsWith(UNCONFIRMED);
    updateToast(
      toastId,
      {
        status: unknown ? "warning" : "error",
        title: unknown ? "Not confirmed yet" : title,
        detail: msg,
      },
      unknown ? 20_000 : undefined,
    );
    if (unknown) void loadSnapshot(true);
  }

  async function handleZapDeposit(params: {
    payVaultId: VaultId;
    amountStroops: number;
    route: SmartRouteCandidate;
    minSwappedOut: number;
    minSharesOut: number;
  }) {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    const payVault = VAULTS[params.payVaultId];
    const topology = getRouteTopology(params.payVaultId, activeVault.id);
    if (!payVault || !topology) {
      setErrorMsg("Cross-asset route is unavailable.");
      return;
    }
    if (!Number.isSafeInteger(params.amountStroops)) {
      setErrorMsg("Amount is too large.");
      return;
    }
    if (params.amountStroops <= 0) {
      setErrorMsg("Amount is below the minimum 0.0000001 Stellar unit.");
      return;
    }
    if (!beginSubmit()) return;
    setErrorMsg("");
    setTxHash("");
    const amtNum = params.amountStroops / 10_000_000;
    const amtLabel = amtNum < 0.01 ? amtNum.toFixed(4) : amtNum.toFixed(2);
    const toastId = pushToast({
      status: "syncing",
      title: `Routing ${amtLabel} ${payVault.assetSymbol} -> ${activeVault.shareSymbol}`,
      detail:
        params.route.kind === "sdex"
          ? `Step 1/2: Approve Stellar SDEX swap in your wallet...`
          : `Approve atomic ${params.route.label} + Vault Zap in your wallet...`,
    });
    try {
      const midAssetId = VAULTS[topology.midVaultId].assetId;
      let hash: string;
      if (params.route.kind === "sdex") {
        hash = await executeSdexSwapAndDeposit({
          userAddress: walletAddr,
          fromVaultId: params.payVaultId,
          toVaultId: activeVault.id,
          amountStroops: params.amountStroops,
          minSwappedOut: params.minSwappedOut,
          pathAssets: params.route.sdexPathAssets ?? [],
          onProgress: (stepMsg) => {
            updateToast(toastId, {
              status: "syncing",
              title: `Routing ${amtLabel} ${payVault.assetSymbol} -> ${activeVault.shareSymbol}`,
              detail: stepMsg,
            });
          },
        });
      } else if (params.route.kind === "multi_hop") {
        hash = await executeZapDepositMultiHop(
          walletAddr,
          payVault.assetId,
          params.amountStroops,
          activeVault.routerId,
          topology.pairA,
          midAssetId,
          topology.pairB,
          params.minSwappedOut,
          params.minSharesOut,
        );
      } else if (params.route.kind === "split") {
        hash = await executeZapDepositSplit(
          walletAddr,
          payVault.assetId,
          params.amountStroops,
          params.route.directBps,
          activeVault.routerId,
          topology.directPair,
          topology.pairA,
          midAssetId,
          topology.pairB,
          params.minSwappedOut,
          params.minSharesOut,
        );
      } else {
        hash = await executeZapDeposit(
          walletAddr,
          payVault.assetId,
          params.amountStroops,
          activeVault.routerId,
          topology.directPair,
          params.minSwappedOut,
          params.minSharesOut,
        );
      }
      setTxHash(hash);
      setAmountInput("");
      updateToast(toastId, {
        status: "success",
        title: "Swap & Deposit confirmed",
        detail: `${amtLabel} ${payVault.assetSymbol} routed (${params.route.label}) into ${activeVault.shareSymbol}`,
        txHash: hash,
      });
      await loadSnapshot();
      await loadActivity();
    } catch (e) {
      const msg = extractErrorMessage(e, "Zap deposit failed");
      setErrorMsg(msg);
      reportFailure(toastId, "Swap & Deposit failed", msg);
      void loadSnapshot(true);
    } finally {
      endSubmit();
    }
  }

  async function handleSubmitAction(opts?: { isMax?: boolean }) {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    if (!VANE_CONTRACTS.routerId) {
      setErrorMsg("Router contract ID is not configured.");
      return;
    }
    const val = parseFloat(amountInput);
    if (!Number.isFinite(val) || val <= 0) {
      setErrorMsg("Enter a valid positive amount.");
      return;
    }
    const rawStroops = Math.round(val * 10_000_000);
    if (!Number.isSafeInteger(rawStroops)) {
      setErrorMsg("Amount is too large.");
      return;
    }
    if (!opts?.isMax && rawStroops <= 0) {
      setErrorMsg("Amount is below the minimum 0.0000001 Stellar unit.");
      return;
    }
    if (
      opts?.isMax &&
      tab === "deposit" &&
      activeVault.id === "xlm" &&
      userAssetBal <= 20_000_000
    ) {
      setErrorMsg("Keep at least 2 XLM in your wallet for Stellar network reserve.");
      return;
    }
    if (opts?.isMax && tab === "deposit" && userAssetBal <= 0) {
      setErrorMsg("Wallet balance is empty.");
      return;
    }
    if (opts?.isMax && tab === "withdraw" && userShares <= 0) {
      setErrorMsg("No vault shares available to withdraw.");
      return;
    }

    const fmtActionAmt = (n: number) => (n < 0.01 ? n.toFixed(4) : n.toFixed(2));
    if (!beginSubmit()) return;
    setErrorMsg("");
    setTxHash("");
    const actionLabel =
      tab === "deposit"
        ? `Depositing ${fmtActionAmt(val)} ${activeVault.assetSymbol}`
        : withdrawUnit === "assets"
          ? `Withdrawing ${fmtActionAmt(val)} ${activeVault.assetSymbol}`
          : `Withdrawing ${fmtActionAmt(val)} ${activeVault.shareSymbol}`;
    const toastId = pushToast({
      status: "syncing",
      title: actionLabel,
      detail: "Approve transaction in your Stellar wallet...",
    });
    try {
      if (tab === "withdraw") {
        await ensureVaultAssetTrustline(walletAddr, activeVault.id, (stepMsg) => {
          updateToast(toastId, {
            status: "syncing",
            title: actionLabel,
            detail: stepMsg,
          });
        });
      }
      const spRatio = vault && vault.sharePrice > 0 ? vault.sharePrice / 10_000_000 : 1;
      const slipFactor = 1 - slippageBps / 10_000;
      let hash: string;
      if (tab === "deposit") {
        const depositStroops = opts?.isMax
          ? activeVault.id === "xlm"
            ? Math.max(0, userAssetBal - 20_000_000)
            : userAssetBal
          : userAssetBal > 0
            ? Math.min(userAssetBal, Math.round(val * 10_000_000))
            : Math.round(val * 10_000_000);
        const expectedShares =
          (await fetchLiveQuote("testnet", "deposit", depositStroops, activeVault.id).catch(
            () => null,
          )) ?? depositStroops / spRatio;
        const minSharesOut = Math.max(1, Math.floor(expectedShares * slipFactor));
        hash = await executeDepositWithPartner(
          walletAddr,
          depositStroops,
          minSharesOut,
          partnerId,
          activeVault.id,
        );
      } else {
        const isFullWithdraw =
          userShares > 0 &&
          (opts?.isMax ||
            (withdrawUnit === "assets" && val * 10_000_000 >= userShares * spRatio * 0.999));
        if (isFullWithdraw) {
          const expectedAssets =
            (await fetchLiveQuote("testnet", "redeem_shares", userShares, activeVault.id).catch(
              () => null,
            )) ?? userShares * spRatio;
          const minAssetsOut = Math.max(1, Math.floor(expectedAssets * slipFactor));
          hash = await executeWithdrawMin(
            walletAddr,
            userShares,
            minAssetsOut,
            partnerId,
            activeVault.id,
          );
        } else if (withdrawUnit === "assets") {
          const assetsStroops = Math.round(val * 10_000_000);
          const expectedShares =
            (await fetchLiveQuote(
              "testnet",
              "withdraw_assets",
              assetsStroops,
              activeVault.id,
            ).catch(() => null)) ?? assetsStroops / spRatio;
          const maxSharesIn = Math.max(1, Math.ceil(expectedShares * (1 + slippageBps / 10_000)));
          hash = await executeWithdrawAssets(
            walletAddr,
            assetsStroops,
            maxSharesIn,
            activeVault.id,
          );
        } else {
          const sharesStroops =
            userShares > 0
              ? Math.min(userShares, Math.round(val * 10_000_000))
              : Math.round(val * 10_000_000);
          const expectedAssets =
            (await fetchLiveQuote("testnet", "redeem_shares", sharesStroops, activeVault.id).catch(
              () => null,
            )) ?? sharesStroops * spRatio;
          const minAssetsOut = Math.max(1, Math.floor(expectedAssets * slipFactor));
          hash = await executeWithdrawMin(
            walletAddr,
            sharesStroops,
            minAssetsOut,
            partnerId,
            activeVault.id,
          );
        }
      }
      setTxHash(hash);
      setAmountInput("");
      updateToast(toastId, {
        status: "success",
        title: tab === "deposit" ? "Deposit confirmed" : "Withdrawal confirmed",
        detail: `${fmtActionAmt(val)} ${tab === "deposit" || withdrawUnit === "assets" ? activeVault.assetSymbol : activeVault.shareSymbol} settled on Stellar`,
        txHash: hash,
      });
      await loadSnapshot();
      await loadActivity();
    } catch (e) {
      const msg = extractErrorMessage(e, "Transaction failed");
      setErrorMsg(msg);
      reportFailure(toastId, "Transaction failed", msg);
    } finally {
      endSubmit();
    }
  }

  async function handleRequestRedeem(ask?: { shares: string; vaultId: VaultId }) {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    const targetVault = ask?.vaultId ?? vaultId;
    const val = parseFloat(ask?.shares ?? amountInput);
    if (!Number.isFinite(val) || val <= 0) {
      setErrorMsg("Enter a valid positive share amount.");
      return;
    }
    const spRatio = vault && vault.sharePrice > 0 ? vault.sharePrice / 10_000_000 : 1;
    const inAssets = !ask && withdrawUnit === "assets";
    const rawQueueStroops = Math.round((inAssets ? val / spRatio : val) * 10_000_000);
    const held = userVaultMap[targetVault]?.vaultShares ?? 0;
    const sharesStroops = held > 0 ? Math.min(held, rawQueueStroops) : rawQueueStroops;
    if (!Number.isSafeInteger(sharesStroops)) {
      setErrorMsg("Amount is too large.");
      return;
    }
    if (sharesStroops <= 0) {
      setErrorMsg("Amount is below the minimum 0.0000001 Stellar unit.");
      return;
    }
    if (!beginSubmit()) return;
    setErrorMsg("");
    setTxHash("");
    const toastId = pushToast({
      status: "syncing",
      title: "Queueing async redemption",
      detail: "Approve transaction in your Stellar wallet...",
    });
    try {
      const hash = await executeRequestRedeem(walletAddr, sharesStroops, targetVault);
      setTxHash(hash);
      setAmountInput("");
      updateToast(toastId, {
        status: "success",
        title: "Redemption queued",
        txHash: hash,
      });
      await loadSnapshot();
      await loadActivity();
    } catch (e) {
      const msg = extractErrorMessage(e, "Async redeem request failed");
      setErrorMsg(msg);
      reportFailure(toastId, "Redeem request failed", msg);
    } finally {
      endSubmit();
    }
  }

  async function handleFulfillRedeem() {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    if (!beginSubmit()) return;
    setErrorMsg("");
    setTxHash("");
    const toastId = pushToast({
      status: "syncing",
      title: "Fulfilling redemption",
      detail: "Approve transaction in your Stellar wallet...",
    });
    try {
      await ensureVaultAssetTrustline(walletAddr, activeVault.id, (stepMsg) => {
        updateToast(toastId, {
          status: "syncing",
          title: "Fulfilling redemption",
          detail: stepMsg,
        });
      });
      const hash = await executeFulfillRedeem(walletAddr, activeVault.id);
      setTxHash(hash);
      updateToast(toastId, { status: "success", title: "Redemption fulfilled", txHash: hash });
      await loadSnapshot();
      await loadActivity();
    } catch (e) {
      const msg = extractErrorMessage(e, "Fulfill redeem failed");
      setErrorMsg(msg);
      reportFailure(toastId, "Fulfill failed", msg);
    } finally {
      endSubmit();
    }
  }

  async function handleCancelRedeem(targetVault: VaultId = vaultId) {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    if (!beginSubmit()) return;
    setErrorMsg("");
    setTxHash("");
    const toastId = pushToast({
      status: "syncing",
      title: "Canceling redemption queue",
      detail: "Approve transaction in your Stellar wallet...",
    });
    try {
      const hash = await executeCancelRedeem(walletAddr, targetVault);
      setTxHash(hash);
      updateToast(toastId, { status: "success", title: "Queue canceled", txHash: hash });
      await loadSnapshot();
      await loadActivity();
    } catch (e) {
      const msg = extractErrorMessage(e, "Cancel redeem failed");
      setErrorMsg(msg);
      reportFailure(toastId, "Cancel failed", msg);
    } finally {
      endSubmit();
    }
  }

  async function handleTransferShares(opts?: { isMax?: boolean }) {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    const val = parseFloat(amountInput);
    if (!Number.isFinite(val) || val <= 0) {
      setErrorMsg(`Enter a valid positive ${activeVault.shareSymbol} share amount.`);
      return;
    }
    const dest = transferTo.trim();
    if (!StrKey.isValidEd25519PublicKey(dest)) {
      setErrorMsg("Enter a valid 56-character Stellar address (G...).");
      return;
    }
    if (dest === walletAddr) {
      setErrorMsg("Recipient address must be different from your connected wallet.");
      return;
    }
    const sharesStroops =
      opts?.isMax && userShares > 0
        ? userShares
        : userShares > 0
          ? Math.min(userShares, Math.round(val * 10_000_000))
          : Math.round(val * 10_000_000);
    if (!Number.isSafeInteger(sharesStroops)) {
      setErrorMsg("Amount is too large.");
      return;
    }
    if (sharesStroops <= 0) {
      setErrorMsg("Amount is below the minimum 0.0000001 Stellar unit.");
      return;
    }
    const fmtAmt = val < 0.01 ? val.toFixed(4) : val.toFixed(2);
    if (!beginSubmit()) return;
    setErrorMsg("");
    setTxHash("");
    const toastId = pushToast({
      status: "syncing",
      title: `Transferring ${fmtAmt} ${activeVault.shareSymbol}`,
      detail: "Approve transaction in your Stellar wallet...",
    });
    try {
      const hash = await executeTransferShares(walletAddr, dest, sharesStroops, activeVault.id);
      setTxHash(hash);
      setAmountInput("");
      updateToast(toastId, { status: "success", title: "Transfer confirmed", txHash: hash });
      await loadSnapshot();
      await loadActivity();
    } catch (e) {
      const msg = extractErrorMessage(e, `Transfer ${activeVault.shareSymbol} failed`);
      setErrorMsg(msg);
      reportFailure(toastId, "Transfer failed", msg);
    } finally {
      endSubmit();
    }
  }

  async function handleHarvest(targetVault: VaultId = vaultId) {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    if (!beginSubmit()) return;
    setErrorMsg("");
    setTxHash("");
    const toastId = pushToast({
      status: "syncing",
      title: "Harvesting live yield",
      detail: "Approve transaction in your Stellar wallet...",
    });
    try {
      const hash = await executeHarvest(walletAddr, targetVault);
      setTxHash(hash);
      updateToast(toastId, { status: "success", title: "Yield harvested", txHash: hash });
      await loadSnapshot();
      await loadActivity();
    } catch (e) {
      const msg = extractErrorMessage(e, "Harvest failed");
      setErrorMsg(msg);
      reportFailure(toastId, "Harvest failed", msg);
    } finally {
      endSubmit();
    }
  }

  async function handleFundTestnet(): Promise<boolean> {
    if (!walletAddr || network !== "testnet") return false;
    if (!beginSubmit()) return false;
    setErrorMsg("");
    try {
      const res = await fundTestnetAccount(walletAddr);
      if (!res.ok) {
        setErrorMsg(res.message);
        pushToast({ status: "error", title: "Account funding failed", detail: res.message });
        return false;
      }
      setErrorMsg("");
      await loadSnapshot();
      pushToast({
        status: "success",
        title: "10,000 XLM ready",
        detail: res.message.includes("already initialized")
          ? "Account already funded. Use XLM directly or Zap-In to any vault."
          : "Funded via Friendbot. Deposit on vXLM or Zap-In to vUSDC / vEUR.",
      });
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Account funding failed";
      setErrorMsg(msg);
      pushToast({ status: "error", title: "Account funding failed", detail: msg });
      return false;
    } finally {
      endSubmit();
    }
  }

  return {
    handleZapDeposit,
    handleSubmitAction,
    handleRequestRedeem,
    handleFulfillRedeem,
    handleCancelRedeem,
    handleTransferShares,
    handleHarvest,
    handleFundTestnet,
  };
}
