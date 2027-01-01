import type { Dispatch, SetStateAction } from "react";
import type { CommandItem } from "../components/CommandPalette";
import type { DocChapterId } from "../components/DocsPortal";
import type { LegalDocId } from "../components/LegalPortal";
import type { ActionTab } from "../components/VaultActionPanel";
import { VAULT_LIST, type VaultId, type VaultRegistryEntry } from "../lib/config";
import type { AppView, ParsedRoute } from "../lib/router";

interface BuildCommandItemsDeps {
  activeVault: VaultRegistryEntry;
  setTab: Dispatch<SetStateAction<ActionTab>>;
  navigateTo: (next: Partial<ParsedRoute> & { view: AppView }, replace?: boolean) => void;
  vaultId: VaultId;
  openDocs: (chapter?: DocChapterId) => void;
  theme: "light" | "dark";
  toggleThemeWithTransition: () => void;
  currency: string;
  setCurrency: (code: string) => void;
  openLegal: (doc?: LegalDocId) => void;
}

export function buildCommandItems({
  activeVault,
  setTab,
  navigateTo,
  vaultId,
  openDocs,
  theme,
  toggleThemeWithTransition,
  currency,
  setCurrency,
  openLegal,
}: BuildCommandItemsDeps) {
  const commandItems: CommandItem[] = [
    {
      id: "act-deposit",
      group: "Actions",
      label: `Deposit ${activeVault.assetSymbol}`,
      hint: "Vault",
      keywords: "earn yield supply",
      onSelect: () => {
        setTab("deposit");
        navigateTo({ view: "vaults", vaultId, vaultTab: "overview" });
      },
    },
    {
      id: "act-withdraw",
      group: "Actions",
      label: `Withdraw ${activeVault.shareSymbol}`,
      hint: "Vault",
      keywords: "redeem exit",
      onSelect: () => {
        setTab("withdraw");
        navigateTo({ view: "vaults", vaultId, vaultTab: "overview" });
      },
    },
    {
      id: "act-transfer",
      group: "Actions",
      label: `Transfer ${activeVault.shareSymbol}`,
      hint: "SEP-41",
      keywords: "send",
      onSelect: () => {
        setTab("transfer");
        navigateTo({ view: "vaults", vaultId, vaultTab: "overview" });
      },
    },
    ...VAULT_LIST.map((v) => ({
      id: `vault-${v.id}`,
      group: "Vault Tabs" as const,
      label: `${v.vaultName} (${v.shareSymbol})`,
      hint: `/vaults/${v.id}`,
      keywords: `${v.assetSymbol} ${v.shareSymbol}`,
      onSelect: () => navigateTo({ view: "vaults", vaultId: v.id, vaultTab: "overview" }),
    })),
    {
      id: "act-partner",
      group: "Actions",
      label: "Embed Partner Widget",
      hint: "SDK",
      keywords: "iframe partner sdk cap84",
      onSelect: () => openDocs("sdk-widget"),
    },
    {
      id: "act-theme",
      group: "Actions",
      label: "Toggle Color Theme",
      hint: theme === "dark" ? "Light" : "Dark",
      keywords: "dark light mode",
      onSelect: () => toggleThemeWithTransition(),
    },
    ...(["USD", "IDR", "EUR", "GBP", "JPY", "SGD"] as const).map((code) => ({
      id: `cur-${code}`,
      group: "Actions" as const,
      label: `Display Currency: ${code}`,
      hint: currency === code ? "Active" : "FX",
      keywords: `currency fiat ${code}`,
      onSelect: () => setCurrency(code),
    })),
    {
      id: "tab-overview",
      group: "Vault Tabs",
      label: "Vault Overview",
      hint: "/vaults/usdc",
      onSelect: () => navigateTo({ view: "vaults", vaultTab: "overview" }),
    },
    {
      id: "tab-breakdown",
      group: "Vault Tabs",
      label: "Venue Breakdown",
      hint: "/vaults/breakdown",
      onSelect: () => navigateTo({ view: "vaults", vaultTab: "breakdown" }),
    },
    {
      id: "tab-position",
      group: "Vault Tabs",
      label: "Performance & P&L",
      hint: "/vaults/position",
      keywords: "benchmark chart share price",
      onSelect: () => navigateTo({ view: "vaults", vaultTab: "position" }),
    },
    {
      id: "tab-rebalancing",
      group: "Vault Tabs",
      label: "Rebalancing Guardrails",
      hint: "/vaults/rebalancing",
      onSelect: () => navigateTo({ view: "vaults", vaultTab: "rebalancing" }),
    },
    {
      id: "tab-activity",
      group: "Vault Tabs",
      label: "On-Chain Activity",
      hint: "/vaults/activity",
      onSelect: () => navigateTo({ view: "vaults", vaultTab: "activity" }),
    },
    {
      id: "page-home",
      group: "Pages",
      label: "Home",
      hint: "/",
      onSelect: () => navigateTo({ view: "overview" }),
    },
    {
      id: "page-risk",
      group: "Pages",
      label: "Risk & Protocol 30",
      hint: "/risk",
      keywords: "x402 cap84 cap87",
      onSelect: () => navigateTo({ view: "risk" }),
    },
    {
      id: "page-docs",
      group: "Pages",
      label: "Documentation",
      hint: "/docs",
      onSelect: () => openDocs("overview"),
    },
    {
      id: "page-ops",
      group: "Pages",
      label: "Operator Console",
      hint: "/ops",
      keywords: "guardian curator allocator",
      onSelect: () => navigateTo({ view: "ops" }),
    },
    {
      id: "page-verify",
      group: "Pages",
      label: "Verify Official Channels",
      hint: "/verify",
      onSelect: () => openLegal("verify"),
    },
  ];

  return commandItems;
}
