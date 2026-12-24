import type { DocChapterId } from "../components/DocsPortal";
import type { LegalDocId } from "../components/LegalPortal";
import { VAULTS, type VaultId } from "./config";

export type AppView = "overview" | "vaults" | "risk" | "docs" | "legal" | "ops" | "not-found";
export type VaultTabId =
  | "overview"
  | "markets"
  | "breakdown"
  | "position"
  | "rebalancing"
  | "activity";

export interface ParsedRoute {
  view: AppView;
  vaultId: VaultId;
  vaultTab: VaultTabId;
  docChapter: DocChapterId;
  legalDoc: LegalDocId;
}

const VALID_VAULT_IDS: readonly VaultId[] = ["usdc", "xlm", "eur"];

const VALID_VAULT_TABS: readonly VaultTabId[] = [
  "overview",
  "markets",
  "breakdown",
  "position",
  "rebalancing",
  "activity",
];

const VALID_DOC_CHAPTERS: readonly DocChapterId[] = [
  "overview",
  "water-filling",
  "risk-graph",
  "tiering",
  "protocol-selection",
  "security",
  "fees",
  "governance-legal",
  "contracts",
  "sdk-widget",
  "api",
];

const VALID_LEGAL_DOCS: readonly LegalDocId[] = ["terms", "risk", "privacy", "verify"];

export function parsePathname(pathname: string): ParsedRoute {
  const clean = pathname.replace(/\/+$/, "") || "/";
  const parts = clean.split("/").filter(Boolean);
  const head = parts[0]?.toLowerCase() ?? "";
  const sub = parts[1]?.toLowerCase() ?? "";
  const sub2 = parts[2]?.toLowerCase() ?? "";

  if (head === "vaults") {
    const isAssetSlug = VALID_VAULT_IDS.includes(sub as VaultId);
    const vaultId: VaultId = isAssetSlug ? (sub as VaultId) : "xlm";
    const tabCandidate = isAssetSlug ? sub2 : sub;
    const vaultTab = VALID_VAULT_TABS.includes(tabCandidate as VaultTabId)
      ? (tabCandidate as VaultTabId)
      : "overview";
    return {
      view: "vaults",
      vaultId,
      vaultTab,
      docChapter: "overview",
      legalDoc: "terms",
    };
  }

  if (head === "risk") {
    return {
      view: "risk",
      vaultId: "xlm",
      vaultTab: "overview",
      docChapter: "overview",
      legalDoc: "terms",
    };
  }

  if (head === "docs") {
    const docChapter = VALID_DOC_CHAPTERS.includes(sub as DocChapterId)
      ? (sub as DocChapterId)
      : "overview";
    return {
      view: "docs",
      vaultId: "xlm",
      vaultTab: "overview",
      docChapter,
      legalDoc: "terms",
    };
  }

  if (head === "verify") {
    return {
      view: "legal",
      vaultId: "xlm",
      vaultTab: "overview",
      docChapter: "overview",
      legalDoc: "verify",
    };
  }

  if (head === "legal") {
    const legalDoc = VALID_LEGAL_DOCS.includes(sub as LegalDocId)
      ? (sub as LegalDocId)
      : "terms";
    return {
      view: "legal",
      vaultId: "xlm",
      vaultTab: "overview",
      docChapter: "overview",
      legalDoc,
    };
  }

  if (head === "ops") {
    return {
      view: "ops",
      vaultId: "xlm",
      vaultTab: "overview",
      docChapter: "overview",
      legalDoc: "terms",
    };
  }

  if (head === "") {
    return {
      view: "overview",
      vaultId: "xlm",
      vaultTab: "overview",
      docChapter: "overview",
      legalDoc: "terms",
    };
  }

  return {
    view: "not-found",
    vaultId: "xlm",
    vaultTab: "overview",
    docChapter: "overview",
    legalDoc: "terms",
  };
}

export function buildPath(route: Partial<ParsedRoute> & { view: AppView }): string {
  if (route.view === "vaults") {
    const vId = route.vaultId ?? "xlm";
    const tab = route.vaultTab && route.vaultTab !== "overview" ? route.vaultTab : "";
    return tab ? `/vaults/${vId}/${tab}` : `/vaults/${vId}`;
  }
  if (route.view === "risk") {
    return "/risk";
  }
  if (route.view === "docs") {
    const ch = route.docChapter && route.docChapter !== "overview" ? route.docChapter : "";
    return ch ? `/docs/${ch}` : "/docs";
  }
  if (route.view === "legal") {
    if (route.legalDoc === "verify") return "/verify";
    const doc = route.legalDoc ?? "terms";
    return `/legal/${doc}`;
  }
  if (route.view === "ops") {
    return "/ops";
  }
  return "/";
}

export function routeTitle(route: ParsedRoute): string {
  if (route.view === "vaults") return `${VAULTS[route.vaultId ?? "xlm"].vaultName} | Vane`;
  if (route.view === "risk") return "Risk & Exposure | Vane";
  if (route.view === "docs") return "Documentation | Vane";
  if (route.view === "legal") {
    return route.legalDoc === "verify"
      ? "Verify Official Channels | Vane"
      : "Legal & Compliance | Vane";
  }
  if (route.view === "ops") return "Operator Console | Vane";
  if (route.view === "not-found") return "Page Not Found | Vane";
  return "Vane | Curated Yield Router on Stellar";
}
