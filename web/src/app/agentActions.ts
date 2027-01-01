import type { Dispatch, SetStateAction } from "react";
import type { DocChapterId } from "../components/DocsPortal";
import type { LegalDocId } from "../components/LegalPortal";
import type { ToastItem } from "../components/ToastStack";
import type { ActionTab } from "../components/VaultActionPanel";
import type { AgentAction } from "../lib/agentAssist";
import type { VaultId } from "../lib/config";
import type { AppView, ParsedRoute } from "../lib/router";

interface CreateAgentActionHandlerDeps {
  requestConnect: () => void;
  handleDisconnectWallet: () => void;
  setAgentOpen: Dispatch<SetStateAction<boolean>>;
  setCurrency: (code: string) => void;
  pushToast: (item: Omit<ToastItem, "id">, autoCloseMs?: number) => string;
  setTheme: Dispatch<SetStateAction<"light" | "dark">>;
  setSlippageBps: Dispatch<SetStateAction<number>>;
  setHideBalances: Dispatch<SetStateAction<boolean>>;
  setCompactNumbers: Dispatch<SetStateAction<boolean>>;
  vaultId: VaultId;
  navigateTo: (next: Partial<ParsedRoute> & { view: AppView }, replace?: boolean) => void;
  handleHarvest: (targetVault?: VaultId) => Promise<void>;
  handleFundTestnet: () => Promise<boolean>;
  handleRequestRedeem: (ask?: { shares: string; vaultId: VaultId }) => Promise<void>;
  handleCancelRedeem: (targetVault?: VaultId) => Promise<void>;
  openDocs: (chapter?: DocChapterId) => void;
  setVerifyContractPrefill: Dispatch<SetStateAction<string>>;
  openLegal: (doc?: LegalDocId) => void;
  jumpToSection: (id: string) => void;
  setTab: Dispatch<SetStateAction<ActionTab>>;
  setAmountInput: Dispatch<SetStateAction<string>>;
  setAgentPrefill: Dispatch<
    SetStateAction<{
      targetVault: VaultId;
      tab: ActionTab;
      payAsset?: VaultId;
      amount?: string;
      unit?: "assets" | "shares";
      percent?: 10 | 25 | 50 | 75 | 100;
      nonce: number;
    } | null>
  >;
  setTransferTo: Dispatch<SetStateAction<string>>;
}

export function createAgentActionHandler({
  requestConnect,
  handleDisconnectWallet,
  setAgentOpen,
  setCurrency,
  pushToast,
  setTheme,
  setSlippageBps,
  setHideBalances,
  setCompactNumbers,
  vaultId,
  navigateTo,
  handleHarvest,
  handleFundTestnet,
  handleRequestRedeem,
  handleCancelRedeem,
  openDocs,
  setVerifyContractPrefill,
  openLegal,
  jumpToSection,
  setTab,
  setAmountInput,
  setAgentPrefill,
  setTransferTo,
}: CreateAgentActionHandlerDeps) {
  function handleAgentAction(action: AgentAction) {
    if (action.kind === "connect_wallet") {
      requestConnect();
      return;
    }
    if (action.kind === "disconnect_wallet") {
      handleDisconnectWallet();
      setAgentOpen(false);
      return;
    }
    if (action.kind === "set_currency" && action.currency) {
      setCurrency(action.currency);
      pushToast(
        {
          status: "success",
          title: `Currency switched to ${action.currency}`,
        },
        2500,
      );
      return;
    }
    if (action.kind === "set_theme" && action.theme) {
      setTheme(action.theme);
      pushToast(
        {
          status: "success",
          title: `Switched to ${action.theme} mode`,
        },
        2500,
      );
      return;
    }
    if (action.kind === "set_slippage" && typeof action.slippageBps === "number") {
      setSlippageBps(action.slippageBps);
      pushToast(
        {
          status: "success",
          title: `Slippage set to ${(action.slippageBps / 100).toFixed(2)}%`,
        },
        2500,
      );
      return;
    }
    if (action.kind === "toggle_hide_balances") {
      setHideBalances((prev) => !prev);
      return;
    }
    if (action.kind === "toggle_compact_numbers") {
      setCompactNumbers((prev) => !prev);
      pushToast({ status: "success", title: "Toggled compact number format" }, 2200);
      return;
    }
    if (action.kind === "execute_harvest") {
      if (action.vaultId && action.vaultId !== vaultId) {
        navigateTo({ view: "vaults", vaultId: action.vaultId, vaultTab: "overview" });
      }
      setAgentOpen(false);
      void handleHarvest(action.vaultId);
      return;
    }
    if (action.kind === "claim_faucet") {
      setAgentOpen(false);
      void handleFundTestnet();
      return;
    }
    if (action.kind === "request_redeem") {
      if (!action.amount) return;
      if (action.vaultId && action.vaultId !== vaultId) {
        navigateTo({ view: "vaults", vaultId: action.vaultId, vaultTab: "overview" });
      }
      setAgentOpen(false);
      void handleRequestRedeem({ shares: action.amount, vaultId: action.vaultId ?? vaultId });
      return;
    }
    if (action.kind === "cancel_redeem") {
      if (action.vaultId && action.vaultId !== vaultId) {
        navigateTo({ view: "vaults", vaultId: action.vaultId, vaultTab: "overview" });
      }
      setAgentOpen(false);
      void handleCancelRedeem(action.vaultId);
      return;
    }
    if (action.kind === "open_risk") {
      navigateTo({ view: "risk" });
      setAgentOpen(false);
      return;
    }
    if (action.kind === "open_docs") {
      openDocs(action.docChapter ?? "api");
      setAgentOpen(false);
      return;
    }
    if (action.kind === "open_ops") {
      navigateTo({ view: "ops" });
      setAgentOpen(false);
      return;
    }
    if (action.kind === "open_legal") {
      if (action.contractId) setVerifyContractPrefill(action.contractId);
      openLegal(action.legalDoc ?? "terms");
      setAgentOpen(false);
      return;
    }
    if (action.kind === "open_verify") {
      if (action.contractId) setVerifyContractPrefill(action.contractId);
      openLegal("verify");
      setAgentOpen(false);
      return;
    }
    if (action.kind === "open_home_section" && action.sectionId) {
      jumpToSection(action.sectionId);
      setAgentOpen(false);
      return;
    }
    if (action.kind === "open_home") {
      navigateTo({ view: "overview" });
      setAgentOpen(false);
      return;
    }
    if (action.kind === "open_vault_tab") {
      navigateTo({
        view: "vaults",
        vaultId: action.vaultId ?? vaultId,
        vaultTab: action.vaultTab ?? "overview",
      });
      setAgentOpen(false);
      return;
    }
    if (action.kind === "open_vault" && action.vaultId) {
      navigateTo({ view: "vaults", vaultId: action.vaultId, vaultTab: "overview" });
      setAgentOpen(false);
      return;
    }
    if (action.kind === "prefill_deposit" && action.vaultId) {
      setTab("deposit");
      if (action.amount) setAmountInput(action.amount);
      setAgentPrefill({
        targetVault: action.vaultId,
        tab: "deposit",
        payAsset: action.payAsset ?? action.vaultId,
        amount: action.amount,
        percent: action.percent,
        nonce: Date.now(),
      });
      navigateTo({ view: "vaults", vaultId: action.vaultId, vaultTab: "overview" });
      setAgentOpen(false);
      return;
    }
    if (action.kind === "prefill_withdraw" && action.vaultId) {
      setTab("withdraw");
      if (action.amount) setAmountInput(action.amount);
      setAgentPrefill({
        targetVault: action.vaultId,
        tab: "withdraw",
        amount: action.amount,
        unit: action.unit,
        percent: action.percent,
        nonce: Date.now(),
      });
      navigateTo({ view: "vaults", vaultId: action.vaultId, vaultTab: "overview" });
      setAgentOpen(false);
      return;
    }
    if (action.kind === "prefill_transfer") {
      const targetV = action.vaultId ?? vaultId;
      setTab("transfer");
      if (action.amount) setAmountInput(action.amount);
      if (action.recipient) setTransferTo(action.recipient);
      setAgentPrefill({
        targetVault: targetV,
        tab: "transfer",
        amount: action.amount,
        percent: action.percent,
        nonce: Date.now(),
      });
      navigateTo({ view: "vaults", vaultId: targetV, vaultTab: "overview" });
      setAgentOpen(false);
    }
  }

  return handleAgentAction;
}
