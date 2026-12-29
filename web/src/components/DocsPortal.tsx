import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Skeleton } from "skullet/react";
import { SPRING_SWAP } from "@/lib/ease";
import { NETWORK_CONFIG, VANE_CONTRACTS, VANE_ZAPPER_ID, VAULTS, type NetworkMode } from "../lib/config";
import {
  formatApy,
  formatCompactUsd,
  getPoolTvlUsd,
  shortAddr,
  type VenueRiskInput,
} from "../lib/risk";
import {
  RISK_GRAPH_PROFILES,
  getRiskProfile,
  type LetterGrade,
} from "../lib/riskGraph";
import {
  encodePartnerMuxedAddress,
  fetchPartnerVolumeUsd,
  getActiveVault,
  type LiveVaultState,
} from "../lib/stellar";
import type { LegalDocId } from "./LegalPortal";
import { PROTOCOL_LOGOS, ProtocolLogo, getVenueLogoPath } from "./ProtocolLogo";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Input } from "./ui/input";
import { ScrollArea, ScrollBar } from "./ui/scroll-area";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";

export type DocChapterId =
  | "overview"
  | "water-filling"
  | "risk-graph"
  | "tiering"
  | "protocol-selection"
  | "security"
  | "fees"
  | "governance-legal"
  | "contracts"
  | "sdk-widget"
  | "api";

interface ChapterMeta {
  id: DocChapterId;
  group: "Core Protocol" | "Security & Accounting" | "Governance & Legal" | "Developers";
  title: string;
  summary: string;
}

const CHAPTERS: ChapterMeta[] = [
  {
    id: "overview",
    group: "Core Protocol",
    title: "Architecture Overview",
    summary: "Isolated single-asset yield routing (USDC, XLM, EURC) across curated Soroban adapters on Protocol 30.",
  },
  {
    id: "water-filling",
    group: "Core Protocol",
    title: "Water-Filling & Supply Queue",
    summary: "Marginal Risk-Adjusted APY formula, tier weights, and live venue caps.",
  },
  {
    id: "risk-graph",
    group: "Core Protocol",
    title: "Risk Graph (A-F)",
    summary: "Five-layer dependency scoring and contagion mapping across active venues.",
  },
  {
    id: "tiering",
    group: "Core Protocol",
    title: "Tiering Methodology",
    summary: "Quantitative 100-point rubric, Tier 1-3 thresholds, and downgrade triggers.",
  },
  {
    id: "protocol-selection",
    group: "Core Protocol",
    title: "Protocol Selection Analysis",
    summary: "5-gate onboarding framework and active protocol due-diligence rationale.",
  },
  {
    id: "security",
    group: "Security & Accounting",
    title: "Security & Role Isolation",
    summary: "Four-role permissions matrix, closed-loop adapters, and Rolling Price Anchor.",
  },
  {
    id: "fees",
    group: "Security & Accounting",
    title: "Fees & Redemption Queue",
    summary: "High-Water Mark 10% performance fee and sync vs async withdrawal lifecycle.",
  },
  {
    id: "governance-legal",
    group: "Governance & Legal",
    title: "Governance & Legal Basis",
    summary: "Role legal boundaries, exploit hardenings, and regulatory disclosures.",
  },
  {
    id: "contracts",
    group: "Developers",
    title: "Soroban Contract ABI",
    summary: "Deployed contract addresses, public entrypoints, and Stellar CLI usage.",
  },
  {
    id: "sdk-widget",
    group: "Developers",
    title: "Partner SDK & Widget",
    summary: "Unified gateway integration, partnerId attribution, slippage quotes, and embeddable Earn widget.",
  },
  {
    id: "api",
    group: "Developers",
    title: "REST, x402 & MCP Agent API",
    summary: "Public exposure JSON, HTTP 402 risk graph, and live 14-tool MCP playground.",
  },
];

const GROUPS: ChapterMeta["group"][] = [
  "Core Protocol",
  "Security & Accounting",
  "Governance & Legal",
  "Developers",
];

function gradeVariant(grade: LetterGrade): "positive" | "warning" | "danger" {
  if (grade.startsWith("A")) return "positive";
  if (grade.startsWith("B")) return "warning";
  return "danger";
}

interface DocsPortalProps {
  activeChapter: DocChapterId;
  onSelectChapter: (id: DocChapterId) => void;
  network: NetworkMode;
  vault: LiveVaultState | null;
  venues: VenueRiskInput[];
  blendedApyBps?: number;
  copiedId: string;
  onCopy: (text: string) => void;
  onOpenVaults: () => void;
  onBackOverview: () => void;
  onOpenLegal?: (doc: LegalDocId) => void;
}

export function DocsPortal({
  activeChapter,
  onSelectChapter,
  network,
  vault,
  venues,
  blendedApyBps,
  copiedId,
  onCopy,
  onOpenVaults,
  onBackOverview,
  onOpenLegal,
}: DocsPortalProps) {
  const [apiEndpoint, setApiEndpoint] = useState<"exposure" | "challenge" | "paid">(
    "exposure"
  );
  const [apiStatus, setApiStatus] = useState<number | null>(null);
  const [apiBody, setApiBody] = useState<string>("");
  const [apiLoading, setApiLoading] = useState<boolean>(false);
  const [x402TxInput, setX402TxInput] = useState<string>("");
  const [mcpAction, setMcpAction] = useState<
    "tools_list" | "list_vaults" | "quote_smart_route" | "get_fx_rates"
  >("tools_list");
  const [mcpStatus, setMcpStatus] = useState<number | null>(null);
  const [mcpLatencyMs, setMcpLatencyMs] = useState<number | null>(null);
  const [mcpBody, setMcpBody] = useState<string>("");
  const [mcpLoading, setMcpLoading] = useState<boolean>(false);
  const [mcpClientTab, setMcpClientTab] = useState<"claude" | "cursor" | "antigravity">("claude");
  const [partnerIdInput, setPartnerIdInput] = useState<string>("1042");
  const [embedTheme, setEmbedTheme] = useState<"dark" | "light">("dark");
  const [embedAmountInput, setEmbedAmountInput] = useState<string>("500");
  const [integrationTab, setIntegrationTab] = useState<"iframe" | "sdk" | "muxed">("iframe");
  const [partnerVol, setPartnerVol] = useState<{ directUsd: number; muxedUsd: number } | null>(null);
  const [partnerVolLoading, setPartnerVolLoading] = useState<boolean>(false);
  const cleanPartnerId = partnerIdInput.replace(/[^0-9]/g, "") || "1042";
  const cleanAmountNum = Number(embedAmountInput);
  const cleanAmount = Number.isFinite(cleanAmountNum) && cleanAmountNum > 0 ? String(cleanAmountNum) : "500";
  const embedPath = `/vaults?partner=${cleanPartnerId}&theme=${embedTheme}&amount=${cleanAmount}&compact=1`;
  const embedFullUrl = `https://vane.aethereal.top${embedPath}`;
  const muxedPartnerAddress = encodePartnerMuxedAddress(
    VANE_CONTRACTS.routerId || "CDXF45B2NDV36EF236BYDEWA76SCY77MBFMG5AK7I3W77IS4FJPVAGZB",
    Number(cleanPartnerId)
  );

  useEffect(() => {
    if (activeChapter !== "sdk-widget") return;
    setPartnerVolLoading(true);
    let active = true;
    const timer = window.setTimeout(() => {
      void fetchPartnerVolumeUsd(network, Number(cleanPartnerId))
        .then((vol) => {
          if (active) {
            setPartnerVol(vol);
            setPartnerVolLoading(false);
          }
        })
        .catch(() => {
          if (active) setPartnerVolLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [activeChapter, network, cleanPartnerId]);

  const iframeSnippet = `<iframe
  src="${embedFullUrl}"
  title="Vane USDC Vault"
  style="width:100%;min-height:560px;border:0;border-radius:12px;"
  allow="clipboard-write"
></iframe>

// Or generate via @vane/sdk:
import { createVaneWidgetIframeHtml } from "@vane/sdk";
const html = createVaneWidgetIframeHtml({ partnerId: ${cleanPartnerId}, theme: "${embedTheme}", defaultAmount: ${cleanAmount}, compact: true });`;

  const headlessSnippet = `import { VaneClient } from "@vane/sdk";

const vane = new VaneClient({
  network: "stellar",
  routerId: "${VANE_CONTRACTS.routerId || "CDXF45B2NDV36EF236BYDEWA76SCY77MBFMG5AK7I3W77IS4FJPVAGZB"}",
  partnerId: ${cleanPartnerId},
});

// 1. Streamable HTTP MCP (14 tools + 3 resources): https://vane.aethereal.top/api/mcp
//    Tools: list_vaults, get_vault_exposure, get_user_position, get_safety_alerts, get_risk_graph,
//           get_vault_history, preview_deposit, preview_withdraw, quote_smart_route, get_fx_rates,
//           get_protocol30_status, build_deposit_xdr, build_withdraw_xdr, build_zap_deposit_xdr
// 2. Stdio MCP Connector, built from packages/mcp in the Vane repository:
//    { "mcpServers": { "vane-protocol": { "command": "node", "args": ["/path/to/Vane/packages/mcp/dist/index.js"] } } }`;

  const muxedSnippet = `// Send XLM/USDC directly to this deterministic CAP-84 W... address from any Stellar wallet:
// ${muxedPartnerAddress}
// Volume is attributed on-chain to muxed_volume(${cleanPartnerId}) without extra Soroban wrappers.`;

  const currentIdx = CHAPTERS.findIndex((c) => c.id === activeChapter);
  const currentMeta = CHAPTERS[currentIdx] ?? CHAPTERS[0];
  const prevChapter = currentIdx > 0 ? CHAPTERS[currentIdx - 1] : null;
  const nextChapter =
    currentIdx >= 0 && currentIdx < CHAPTERS.length - 1
      ? CHAPTERS[currentIdx + 1]
      : null;

  const explorerContractBase = NETWORK_CONFIG[network].explorerContractBase;

  function selectChapter(id: DocChapterId) {
    onSelectChapter(id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function runApiTest(
    endpoint: "exposure" | "challenge" | "paid",
    path: string,
    txProof?: string
  ) {
    setApiEndpoint(endpoint);
    setApiLoading(true);
    try {
      const headers: Record<string, string> = {};
      if (txProof !== undefined) {
        headers["X-PAYMENT"] = txProof.trim();
      }
      const res = await fetch(path, { headers });
      const text = await res.text();
      setApiStatus(res.status);
      setApiBody(text);
    } catch (e) {
      setApiStatus(0);
      setApiBody(e instanceof Error ? e.message : "Request failed");
    } finally {
      setApiLoading(false);
    }
  }

  useEffect(() => {
    if (activeChapter === "api" && apiStatus === null) {
      void runApiTest("exposure", "/api/v1/vault/exposure");
    }
  }, [activeChapter, apiStatus]);

  async function runMcpTest(
    action: "tools_list" | "list_vaults" | "quote_smart_route" | "get_fx_rates"
  ) {
    setMcpAction(action);
    setMcpLoading(true);
    const t0 = performance.now();
    const payload =
      action === "tools_list"
        ? { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }
        : action === "list_vaults"
          ? { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_vaults", arguments: {} } }
          : action === "quote_smart_route"
            ? {
                jsonrpc: "2.0",
                id: 3,
                method: "tools/call",
                params: {
                  name: "quote_smart_route",
                  arguments: { fromAsset: "usdc", toVault: "xlm", amount: 100 },
                },
              }
            : {
                jsonrpc: "2.0",
                id: 4,
                method: "tools/call",
                params: { name: "get_fx_rates", arguments: { toCurrency: "IDR", amountUsd: 100 } },
              };
    try {
      const res = await fetch("/api/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify(payload),
      });
      const text = await res.text();
      setMcpLatencyMs(Math.round(performance.now() - t0));
      setMcpStatus(res.status);
      try {
        setMcpBody(JSON.stringify(JSON.parse(text), null, 2));
      } catch {
        setMcpBody(text);
      }
    } catch (e) {
      setMcpLatencyMs(Math.round(performance.now() - t0));
      setMcpStatus(0);
      setMcpBody(e instanceof Error ? e.message : "Request failed");
    } finally {
      setMcpLoading(false);
    }
  }

  const mcpConnectorConfigs = {
    claude: `{
  "mcpServers": {
    "vane-protocol": {
      "command": "node",
      "args": ["/path/to/Vane/packages/mcp/dist/index.js"],
      "env": {
        "VANE_MCP_URL": "https://vane.aethereal.top/api/mcp"
      }
    }
  }
}`,
    cursor: `{
  "mcpServers": {
    "vane-protocol": {
      "url": "https://vane.aethereal.top/api/mcp"
    }
  }
}`,
    antigravity: `{
  "mcpServers": {
    "vane-protocol": {
      "serverUrl": "https://vane.aethereal.top/api/mcp"
    }
  }
}`,
  };

  const cliCommand = `stellar contract invoke --id ${
    VANE_CONTRACTS.routerId || "<ROUTER_CONTRACT_ID>"
  } -- get_vault_state`;

  const curlExposure = `curl -s https://vane.aethereal.top/api/v1/vault/exposure | jq .`;
  const tsX402Example = `const challenge = await fetch("https://vane.aethereal.top/api/v1/agent/risk-graph");
// HTTP 402 Payment Required -> submit a >= 0.001 USDC/XLM Stellar payment to payTo, then retry:
const paid = await fetch("https://vane.aethereal.top/api/v1/agent/risk-graph", {
  headers: { "X-PAYMENT": "<CONFIRMED_64_HEX_STELLAR_TX_HASH>" }
});
const riskGraph = await paid.json();`;

  return (
    <main className="animate-panel-enter mx-auto max-w-[1200px] px-4 py-8 sm:px-6">
      {/* Top Breadcrumb + Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 font-mono text-xs text-[var(--muted)]">
            <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Docs</span>
            <ChevronRight className="h-3.5 w-3.5" />
            <span className="text-[var(--fg)]">{currentMeta.title}</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--fg)] sm:text-3xl">
            {currentMeta.title}
          </h1>
          <p className="text-sm text-[var(--fg-body)]">{currentMeta.summary}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onBackOverview}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Overview
          </Button>
          <Button type="button" size="sm" onClick={onOpenVaults}>
            Open Vaults
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Mobile Chapter Switcher */}
      <div className="mt-5 flex gap-2 overflow-x-auto pb-2 lg:hidden">
        {CHAPTERS.map((ch) => {
          const active = ch.id === activeChapter;
          return (
            <button
              key={ch.id}
              type="button"
              onClick={() => selectChapter(ch.id)}
              className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? "border-[var(--accent)] bg-[var(--surface)] text-[var(--fg)]"
                  : "border-[var(--border)] bg-[var(--bg-2)] text-[var(--fg-body)]"
              }`}
            >
              {ch.title}
            </button>
          );
        })}
      </div>

      {/* 12-Col Documentation Workspace */}
      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left Sticky Sidebar */}
        <aside className="hidden lg:block lg:col-span-3">
          <nav
            aria-label="Documentation chapters"
            className="space-y-6 lg:sticky lg:top-24"
          >
            {GROUPS.map((groupName) => (
              <div key={groupName}>
                <div className="px-2.5 text-xs font-semibold text-[var(--muted)]">
                  {groupName}
                </div>
                <ul className="mt-2 space-y-1">
                  {CHAPTERS.filter((c) => c.group === groupName).map((ch) => {
                    const active = ch.id === activeChapter;
                    return (
                      <li key={ch.id}>
                        <button
                          type="button"
                          onClick={() => selectChapter(ch.id)}
                          className={`relative flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs font-medium transition-[border-color,background-color,color] duration-150 ${
                            active
                              ? "border-[var(--accent)] text-[var(--fg)]"
                              : "border-transparent text-[var(--fg-body)] hover:bg-[var(--surface)]/70 hover:text-[var(--fg)]"
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="docs-sidebar-active"
                              transition={SPRING_SWAP}
                              className="absolute inset-0 rounded-lg bg-[var(--surface)]"
                              aria-hidden="true"
                            />
                          )}
                          <span className="relative z-10">{ch.title}</span>
                          {active && (
                            <span className="relative z-10 h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>
        </aside>

        {/* Right Content Canvas */}
        <motion.div
          key={activeChapter}
          initial={{ opacity: 0.4, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-6 lg:col-span-9"
        >
          {activeChapter === "overview" && (
            <>
              <Card>
                <CardHeader className="border-b border-[var(--border)] pb-4">
                  <CardTitle className="text-base">Protocol Architecture</CardTitle>
                </CardHeader>
                <CardContent className="space-y-5 p-5 text-sm leading-relaxed text-[var(--fg-body)]">
                  <p>
                    Vane is a curated multi-vault yield router deployed on Stellar Soroban (Protocol 30) with isolated single-asset vaults (`vUSDC`, `vXLM`, `vEUR`). Instead of splitting capital manually across lending markets, AMMs, RWA treasuries, and perpetual vaults, depositors hold one vault share token whose exchange rate appreciates as underlying adapters accrue yield.
                  </p>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                    {[
                      { step: "01. Deposit", detail: "User deposits USDC, XLM, or EURC into its isolated VaneRouter and receives virtual-offset vault shares." },
                      {
                        step: "02. Buffer",
                        detail: `${vault ? `${(vault.idleBufferBps / 100).toFixed(0)}%` : "Target share"} remains liquid in the Idle Buffer for instant 1-ledger redemptions.`,
                      },
                      {
                        step: "03. Route",
                        detail: `${vault ? `${(100 - vault.idleBufferBps / 100).toFixed(0)}%` : "Remaining capital"} pours through the Supply Queue via Marginal Risk-Adjusted APY.`,
                      },
                      { step: "04. Guard", detail: "Rolling Price Anchor (+/-5%) and isolated adapters protect principal." },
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
                      {vault ? `${getActiveVault().unitPrefix}${(vault.totalAssets / 10_000_000).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${getActiveVault().unitPrefix ? "" : ` ${getActiveVault().assetSymbol}`}` : "Syncing RPC..."}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--muted)]">Active Adapters</div>
                    <div className="mt-1 text-base font-semibold text-[var(--fg)] tabular-nums">
                      {vault ? `${vault.adapterCount} ${vault.adapterCount === 1 ? "venue" : "venues"}` : "--"}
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
          )}

          {activeChapter === "water-filling" && (
            <>
              <Card>
                <CardHeader className="border-b border-[var(--border)] pb-4">
                  <CardTitle className="text-base">Marginal Risk-Adjusted APY Formula</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 p-5">
                  <p className="text-sm leading-relaxed text-[var(--fg-body)]">
                    Large inflows dilute pool yields. Vane models yield dilution and risk tiering simultaneously using an iterative Water-Filling loop in 25 bps allocation slices:
                  </p>
                  <div className="rounded-xl border border-[var(--border)] bg-[#0C0A08] p-4 font-mono text-xs text-[#E4F222]">
                    Marginal_APY(v) = (Base_APY(v) * Tier_Weight(v)) * Pool_TVL(v) / (Pool_TVL(v) + Allocated_Flow(v))
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {[
                      { tier: "Tier A (Core)", weight: "1.00x", cap: "On-chain per-venue cap", desc: "Over-collateralized lending and blue-chip liquidity pools." },
                      { tier: "Tier B (RWA & LP)", weight: "0.85x", cap: "On-chain per-venue cap", desc: "Tokenized T-Bill RWA vaults and governed stable AMMs." },
                      { tier: "Tier C (Satellite)", weight: "0.65x", cap: "On-chain per-venue cap", desc: "Perpetual counterparty and orderbook market-making vaults." },
                    ].map((t) => (
                      <div key={t.tier} className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-3.5">
                        <div className="flex items-center justify-between font-mono text-xs">
                          <span className="font-semibold text-[var(--fg)]">{t.tier}</span>
                          <span className="text-[var(--accent)]">{t.weight}</span>
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-[var(--muted)]">{t.cap}</div>
                        <p className="mt-1.5 text-xs text-[var(--fg-body)]">{t.desc}</p>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card className="overflow-hidden">
                <CardHeader className="border-b border-[var(--border)] pb-4">
                  <CardTitle className="text-base">Live Venue Depth, APY &amp; Hard Caps</CardTitle>
                </CardHeader>
                <ScrollArea className="w-full">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="px-4">Protocol</TableHead>
                        <TableHead>Tier</TableHead>
                        <TableHead>Base APY</TableHead>
                        <TableHead>Pool TVL</TableHead>
                        <TableHead>Hard Cap</TableHead>
                        <TableHead className="px-4 text-right">Exit Profile</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {venues.map((v) => (
                        <TableRow key={v.id}>
                          <TableCell className="px-4">
                            <div className="flex items-center gap-2 whitespace-nowrap">
                              <ProtocolLogo src={getVenueLogoPath(v.name)} alt={v.name} size={18} />
                              <span className="text-xs font-semibold text-[var(--fg)]">{v.name}</span>
                              {v.status !== "Active" && (
                                <Badge variant="danger">{v.status}</Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            Tier {v.riskTier === 1 ? "A" : v.riskTier === 2 ? "B" : "C"}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[var(--positive)] tabular-nums">
                            {formatApy(v.apyBps)}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {(() => {
                              const tvl = getPoolTvlUsd(v.protocolTag);
                              return tvl !== null ? formatCompactUsd(tvl) : "Unindexed";
                            })()}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {(v.maxAllocationBps / 100).toFixed(0)}%
                          </TableCell>
                          <TableCell className="px-4 text-right font-mono text-xs text-[var(--muted)]">
                            {v.exitProfile}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <ScrollBar orientation="horizontal" />
                </ScrollArea>
              </Card>
            </>
          )}

          {activeChapter === "risk-graph" && (
            <>
              <Card>
                <CardHeader className="border-b border-[var(--border)] pb-4">
                  <CardTitle className="text-base">Five-Layer Dependency Framework</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 p-5 text-sm text-[var(--fg-body)]">
                  <p>
                    Every yield venue inherits risk from every component in its stack. Vane grades five layers independently from A+ to C and assigns an annualized severe-loss probability (in basis points):
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                    {[
                      { layer: "1. Asset", desc: "Reserve backing, issuer auditability, and freeze/clawback flags." },
                      { layer: "2. Protocol", desc: "Smart contract audit history, formal invariants, and time in production." },
                      { layer: "3. Collateral", desc: "Over-collateralization ratios, asset quality, and backstop depth." },
                      { layer: "4. Oracle", desc: "Multi-source median feeds (Reflector, Pyth, RedStone) and staleness bounds." },
                      { layer: "5. Exit", desc: "Pool utilization vs hard ceiling, AMM depth, and epoch unwind latency." },
                    ].map((l) => (
                      <div key={l.layer} className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-3">
                        <div className="font-mono text-xs font-semibold text-[var(--fg)]">{l.layer}</div>
                        <p className="mt-1 text-xs leading-snug text-[var(--fg-body)]">{l.desc}</p>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card className="overflow-hidden">
                <CardHeader className="border-b border-[var(--border)] pb-4">
                  <CardTitle className="text-base">Active Protocol Risk Grade Matrix</CardTitle>
                </CardHeader>
                <ScrollArea className="w-full">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="px-4">Protocol</TableHead>
                        <TableHead>Overall</TableHead>
                        <TableHead>Loss Prob.</TableHead>
                        <TableHead>Asset / Protocol / Collateral / Oracle / Exit</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(venues.length > 0
                        ? venues.map((v) =>
                            getRiskProfile(v.protocolTag, {
                              protocolTag: v.protocolTag,
                              name: v.name,
                              riskTier: v.riskTier,
                              utilizationBps: v.utilizationBps,
                              maxUtilBps: v.maxUtilBps,
                              backstopBps: v.backstopBps,
                              maxAllocationBps: v.maxAllocationBps,
                              status: v.status,
                            })
                          )
                        : Object.values(RISK_GRAPH_PROFILES)
                      ).map((p) => (
                        <TableRow key={p.protocolTag}>
                          <TableCell className="px-4">
                            <div className="flex items-center gap-2 whitespace-nowrap">
                              <ProtocolLogo src={getVenueLogoPath(p.name)} alt={p.name} size={18} />
                              <span className="text-xs font-semibold text-[var(--fg)]">{p.name}</span>
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant={gradeVariant(p.grade)}>{p.grade}</Badge>
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {(p.lossProbBps / 100).toFixed(2)}%
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[var(--muted)] whitespace-nowrap">
                            {p.stack
                              .map((s) => `${s.layer === "Asset" ? "Asset" : s.layer.slice(0, 3)}: ${s.grade}`)
                              .join("  |  ")}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <ScrollBar orientation="horizontal" />
                </ScrollArea>
              </Card>
            </>
          )}

          {activeChapter === "security" && (
            <>
              <Card className="overflow-hidden">
                <CardHeader className="border-b border-[var(--border)] pb-4">
                  <CardTitle className="text-base">Four-Role Isolation Matrix</CardTitle>
                </CardHeader>
                <ScrollArea className="w-full">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="px-4">Role</TableHead>
                        <TableHead>Allowed On-Chain Actions</TableHead>
                        <TableHead className="px-4">Explicitly Prohibited</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {[
                        {
                          role: "Owner",
                          allowed: "set_roles, set_max_price_deviation_bps",
                          blocked: "Cannot bypass closed-loop adapter receiver checks",
                        },
                        {
                          role: "Curator",
                          allowed: "add_adapter, set_adapter_caps (max %, max utilization)",
                          blocked: "Cannot withdraw user funds or mint fee shares arbitrarily",
                        },
                        {
                          role: "Allocator",
                          allowed: "rebalance between whitelisted adapters within caps",
                          blocked: "Cannot add adapters, raise caps, or change fee recipient",
                        },
                        {
                          role: "Guardian",
                          allowed: "emergency_pause, mark_impaired_and_unwind",
                          blocked: "Cannot deploy idle funds into new strategies",
                        },
                      ].map((row) => (
                        <TableRow key={row.role}>
                          <TableCell className="px-4 font-mono text-xs font-semibold text-[var(--fg)] whitespace-nowrap">
                            {row.role}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[var(--fg-body)]">
                            {row.allowed}
                          </TableCell>
                          <TableCell className="px-4 text-xs text-[var(--muted)]">
                            {row.blocked}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <ScrollBar orientation="horizontal" />
                </ScrollArea>
              </Card>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Card className="p-5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[var(--fg)]">
                    <ShieldCheck className="h-4 w-4 text-[var(--positive)]" />
                    Rolling Price Anchor (+/-5%)
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--fg-body)]">
                    Every state-changing lifecycle call validates share price against the stored rolling anchor. Deviations above 500 bps or zero-value reads trigger CircuitBreakerTripped and auto-pause the vault.
                  </p>
                </Card>

                <Card className="p-5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[var(--fg)]">
                    <ShieldCheck className="h-4 w-4 text-[var(--positive)]" />
                    Closed-Loop Adapter Invariants
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--fg-body)]">
                    Each adapter locks its withdrawal receiver strictly to VaneRouter, rejects arbitrary external calls, and resets token approvals to zero immediately after execution.
                  </p>
                </Card>
              </div>
            </>
          )}

          {activeChapter === "fees" && (
            <>
              <Card>
                <CardHeader className="border-b border-[var(--border)] pb-4">
                  <CardTitle className="text-base">High-Water Mark Performance Fee</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 p-5 text-sm leading-relaxed text-[var(--fg-body)]">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
                      <div className="text-xs text-[var(--muted)]">Deposit Fee</div>
                      <div className="mt-1 font-mono text-xl font-semibold text-[var(--fg)]">0.00%</div>
                    </div>
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
                      <div className="text-xs text-[var(--muted)]">Withdrawal Fee</div>
                      <div className="mt-1 font-mono text-xl font-semibold text-[var(--fg)]">0.00%</div>
                    </div>
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
                      <div className="text-xs text-[var(--muted)]">Performance Fee</div>
                      <div className="mt-1 font-mono text-xl font-semibold text-[var(--accent)]">10.00% above HWM</div>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--fg-body)]">
                    When harvest_and_accrue() runs, fee shares are minted strictly on the positive delta between the current share price and the historical High-Water Mark. If the vault experiences a drawdown and later recovers, zero performance fee accrues until share price surpasses the prior peak.
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="border-b border-[var(--border)] pb-4">
                  <CardTitle className="text-base">Sync vs Async Redemption Lifecycle</CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
                    <div className="font-mono text-xs font-semibold text-[var(--positive)]">
                      Instant Sync Exit (&lt;= {vault ? `${(vault.idleBufferBps / 100).toFixed(0)}%` : "Idle"} Buffer)
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-[var(--fg-body)]">
                      Calling withdraw(user, shares) checks available liquid USDC in the {vault ? `${(vault.idleBufferBps / 100).toFixed(0)}% ` : ""}Idle Buffer. If sufficient, shares burn and USDC transfers atomically in the same Stellar ledger.
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
                    <div className="font-mono text-xs font-semibold text-[var(--accent)]">
                      Async Queue (&gt; {vault ? `${(vault.idleBufferBps / 100).toFixed(0)}%` : "Idle"} Buffer)
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-[var(--fg-body)]">
                      Larger exits lock shares via request_redeem(user, shares). The router unwinds adapters in Withdraw Queue order and settles USDC cleanly via fulfill_redeem(user).
                    </p>
                  </div>
                </CardContent>
              </Card>
            </>
          )}

          {activeChapter === "contracts" && (
            <>
              <Card className="overflow-hidden">
                <CardHeader className="border-b border-[var(--border)] pb-4">
                  <CardTitle className="text-base">VaneRouter Soroban ABI (Protocol 30)</CardTitle>
                </CardHeader>
                <ScrollArea className="w-full">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="px-4">Function</TableHead>
                        <TableHead>Parameters</TableHead>
                        <TableHead>Returns</TableHead>
                        <TableHead className="px-4">Access</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {[
                        { fn: "deposit", params: "user: Address, amount: i128", ret: "Result<i128, RouterError>", auth: "User" },
                        { fn: "withdraw", params: "user: Address, shares: i128", ret: "Result<i128, RouterError>", auth: "User" },
                        { fn: "transfer", params: "from: Address, to: Address, amount: i128", ret: "Result<(), RouterError>", auth: "SEP-41 Holder" },
                        { fn: "approve", params: "from: Address, spender: Address, amount: i128, exp: u32", ret: "Result<(), RouterError>", auth: "SEP-41 Holder" },
                        { fn: "transfer_from", params: "spender: Address, from: Address, to: Address, amount: i128", ret: "Result<(), RouterError>", auth: "SEP-41 Spender" },
                        { fn: "request_redeem", params: "user: Address, shares: i128", ret: "Result<i128, RouterError>", auth: "User" },
                        { fn: "cancel_redeem", params: "user: Address", ret: "Result<i128, RouterError>", auth: "User" },
                        { fn: "fulfill_redeem", params: "user: Address", ret: "Result<i128, RouterError>", auth: "Allocator" },
                        { fn: "submit_cap_increase", params: "adapter, max_bps, max_cap, status", ret: "Result<u64, RouterError>", auth: "Curator" },
                        { fn: "accept_cap_increase", params: "adapter: Address", ret: "Result<(), RouterError>", auth: "Permissionless" },
                        { fn: "revoke_pending_cap", params: "adapter: Address", ret: "Result<(), RouterError>", auth: "Guardian" },
                        { fn: "set_profit_unlock_period", params: "seconds: u64", ret: "Result<(), RouterError>", auth: "Curator" },
                        { fn: "check_price_anchor", params: "-", ret: "Result<bool, RouterError>", auth: "Permissionless" },
                        { fn: "get_vault_state", params: "-", ret: "Result<VaultState, RouterError>", auth: "Read-only" },
                      ].map((row) => (
                        <TableRow key={row.fn}>
                          <TableCell className="px-4 font-mono text-xs font-semibold text-[var(--accent)] whitespace-nowrap">
                            {row.fn}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[var(--fg-body)]">
                            {row.params}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[var(--muted)] whitespace-nowrap">
                            {row.ret}
                          </TableCell>
                          <TableCell className="px-4 font-mono text-xs text-[var(--fg)] whitespace-nowrap">
                            {row.auth}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <ScrollBar orientation="horizontal" />
                </ScrollArea>
              </Card>

              <Card className="overflow-hidden">
                <CardHeader className="border-b border-[var(--border)] pb-4">
                  <CardTitle className="text-base">VaneZapper v2 Smart Route ABI</CardTitle>
                </CardHeader>
                <ScrollArea className="w-full">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="px-4">Function</TableHead>
                        <TableHead>Parameters</TableHead>
                        <TableHead>Returns</TableHead>
                        <TableHead className="px-4">Access</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {[
                        { fn: "quote_best_route", params: "asset_in, asset_out, router, mid_asset, pair_direct, pair_hop1, pair_hop2, amount_in", ret: "SmartQuoteResult", auth: "Read-only" },
                        { fn: "preview_zap", params: "pair, asset_in, router, amount_in", ret: "(i128, i128)", auth: "Read-only" },
                        { fn: "preview_zap_multi_hop", params: "pair1, pair2, asset_in, mid_asset, router, amount_in", ret: "(i128, i128)", auth: "Read-only" },
                        { fn: "preview_zap_split", params: "pair_direct, pair1, pair2, asset_in, mid_asset, router, amount_in, split_bps", ret: "(i128, i128)", auth: "Read-only" },
                        { fn: "zap_deposit", params: "user, pair, asset_in, router, amount_in, min_swap_out, min_shares_out", ret: "i128", auth: "User" },
                        { fn: "zap_deposit_multi_hop", params: "user, pair1, pair2, asset_in, mid_asset, router, amount_in, min_mid_out, min_swap_out, min_shares_out", ret: "i128", auth: "User" },
                        { fn: "zap_deposit_split", params: "user, pair_direct, pair1, pair2, asset_in, mid_asset, router, amount_in, direct_bps, min_direct_out, min_hop_out, min_shares_out", ret: "i128", auth: "User" },
                      ].map((row) => (
                        <TableRow key={row.fn}>
                          <TableCell className="px-4 font-mono text-xs font-semibold text-[var(--accent)] whitespace-nowrap">
                            {row.fn}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[var(--fg-body)]">
                            {row.params}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[var(--muted)] whitespace-nowrap">
                            {row.ret}
                          </TableCell>
                          <TableCell className="px-4 font-mono text-xs text-[var(--fg)] whitespace-nowrap">
                            {row.auth}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <ScrollBar orientation="horizontal" />
                </ScrollArea>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between border-b border-[var(--border)] pb-3">
                  <CardTitle className="text-sm">Stellar CLI Verification Command</CardTitle>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onCopy(cliCommand)}
                    className="h-7 font-mono text-xs"
                  >
                    {copiedId === cliCommand ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[var(--positive)]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy CLI
                      </>
                    )}
                  </Button>
                </CardHeader>
                <CardContent className="p-4">
                  <pre tabIndex={0} className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3 font-mono text-xs text-[#E5E2DC]">
                    {cliCommand}
                  </pre>

                  <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {[
                      { name: "Vane USDC Vault (vUSDC)", id: VAULTS.usdc.routerId },
                      { name: "Vane XLM Vault (vXLM)", id: VAULTS.xlm.routerId },
                      { name: "Vane EUR Vault (vEUR)", id: VAULTS.eur.routerId },
                      { name: "VaneZapper v2 Smart Router", id: VANE_ZAPPER_ID },
                      { name: "Blend v2.1 CPI Adapter", id: VANE_CONTRACTS.adapters.blend },
                      { name: "DeFindex Vault CPI Adapter", id: VANE_CONTRACTS.adapters.defindex },
                      { name: "Soroswap XLM/USDC CPI Adapter", id: VANE_CONTRACTS.adapters.soroswap },
                      { name: "Soroswap XLM/bUSDC CPI Adapter", id: VANE_CONTRACTS.adapters.soroswap_b },
                      { name: "Aquarius Stableswap CPI Adapter", id: VANE_CONTRACTS.adapters.aquarius },
                    ].map((c) => (
                      <div
                        key={c.name}
                        className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--bg-2)] px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-[var(--fg)]">{c.name}</span>
                        {c.id ? (
                          <a
                            href={`${explorerContractBase}${c.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[var(--accent)] hover:underline"
                          >
                            {shortAddr(c.id)}
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="font-mono text-[var(--muted)]">Not set</span>
                        )}
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </>
          )}

          {activeChapter === "api" && (
            <>
              <Card>
                <CardHeader className="border-b border-[var(--border)] pb-4">
                  <CardTitle className="text-base">Public &amp; x402 Agent Endpoints</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 p-5">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
                      <div className="font-mono text-xs text-[var(--positive)]">HTTP 200 (Free)</div>
                      <div className="mt-1 font-mono text-sm font-semibold text-[var(--fg)]">
                        GET /api/v1/vault/exposure
                      </div>
                      <p className="mt-1.5 text-xs text-[var(--fg-body)]">
                        Returns real-time vault TVL, share price, idle buffer, and per-venue collateral weights and caps.
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
                      <div className="font-mono text-xs text-[var(--accent)]">HTTP 402 (x402 USDC)</div>
                      <div className="mt-1 font-mono text-sm font-semibold text-[var(--fg)]">
                        GET /api/v1/agent/risk-graph
                      </div>
                      <p className="mt-1.5 text-xs text-[var(--fg-body)]">
                        Returns full A-F 5-layer dependency stacks, loss probabilities, and contagion arrays when accompanied by X-PAYMENT proof.
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
                      <div className="font-mono text-xs text-[var(--positive)]">MCP 2025-03-26 (Free)</div>
                      <div className="mt-1 font-mono text-sm font-semibold text-[var(--fg)]">
                        POST /api/mcp
                      </div>
                      <p className="mt-1.5 text-xs text-[var(--fg-body)]">
                        Streamable HTTP JSON-RPC 2.0 server exposing 14 live tools and 3 resources for AI agents.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                      <span className="font-mono">cURL Example</span>
                      <button
                        type="button"
                        onClick={() => onCopy(curlExposure)}
                        className="font-mono text-[var(--accent)] hover:underline"
                      >
                        {copiedId === curlExposure ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <pre tabIndex={0} className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3 font-mono text-xs text-[#E5E2DC]">
                      {curlExposure}
                    </pre>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                      <span className="font-mono">TypeScript x402 Client</span>
                      <button
                        type="button"
                        onClick={() => onCopy(tsX402Example)}
                        className="font-mono text-[var(--accent)] hover:underline"
                      >
                        {copiedId === tsX402Example ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <pre tabIndex={0} className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3 font-mono text-xs text-[#E5E2DC]">
                      {tsX402Example}
                    </pre>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
                  <div className="flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-[var(--accent)]" />
                    <CardTitle className="text-sm">Live Endpoint Tester</CardTitle>
                  </div>
                  {apiStatus !== null && (
                    <Badge
                      variant={
                        apiStatus === 200
                          ? "positive"
                          : apiStatus === 402
                            ? "warning"
                            : "danger"
                      }
                    >
                      HTTP {apiStatus}
                    </Badge>
                  )}
                </CardHeader>
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={apiEndpoint === "exposure" ? "accent" : "outline"}
                      disabled={apiLoading}
                      onClick={() =>
                        void runApiTest("exposure", "/api/v1/vault/exposure")
                      }
                      className="font-mono text-xs"
                    >
                      Free Exposure
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={apiEndpoint === "challenge" ? "accent" : "outline"}
                      disabled={apiLoading}
                      onClick={() =>
                        void runApiTest("challenge", "/api/v1/agent/risk-graph")
                      }
                      className="font-mono text-xs"
                    >
                      x402 Challenge (402)
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      type="text"
                      value={x402TxInput}
                      onChange={(e) => setX402TxInput(e.target.value)}
                      placeholder="Paste confirmed 64-hex Stellar payment TX hash"
                      className="h-9 min-w-[260px] flex-1 rounded-lg border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs font-normal focus-visible:ring-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant={apiEndpoint === "paid" ? "default" : "outline"}
                      disabled={apiLoading || !x402TxInput.trim()}
                      onClick={() =>
                        void runApiTest("paid", "/api/v1/agent/risk-graph", x402TxInput)
                      }
                      className="font-mono text-xs"
                    >
                      Verify TX (x402)
                    </Button>
                  </div>

                  <Skeleton loading={apiLoading}>
                    <pre tabIndex={0} className="max-h-60 overflow-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3 font-mono text-[11px] leading-relaxed text-[#E5E2DC]">
                      {apiBody || '{\n  "vault": "Vane USDC Vault",\n  "blendedApyBps": 581,\n  "totalAssets": 25747100000\n}'}
                    </pre>
                  </Skeleton>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
                  <div className="flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-[var(--accent)]" />
                    <CardTitle className="text-sm">Live MCP Playground (14 Tools)</CardTitle>
                  </div>
                  {mcpStatus !== null && (
                    <Badge
                      variant={
                        mcpStatus === 200
                          ? "positive"
                          : mcpStatus === 402
                            ? "warning"
                            : "danger"
                      }
                    >
                      HTTP {mcpStatus}
                      {mcpLatencyMs !== null ? ` · ${mcpLatencyMs}ms` : ""}
                    </Badge>
                  )}
                </CardHeader>
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={mcpAction === "tools_list" && mcpStatus !== null ? "accent" : "outline"}
                      disabled={mcpLoading}
                      onClick={() => void runMcpTest("tools_list")}
                      className="font-mono text-xs"
                    >
                      tools/list (14)
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={mcpAction === "list_vaults" && mcpStatus !== null ? "accent" : "outline"}
                      disabled={mcpLoading}
                      onClick={() => void runMcpTest("list_vaults")}
                      className="font-mono text-xs"
                    >
                      list_vaults
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={mcpAction === "quote_smart_route" && mcpStatus !== null ? "accent" : "outline"}
                      disabled={mcpLoading}
                      onClick={() => void runMcpTest("quote_smart_route")}
                      className="font-mono text-xs"
                    >
                      quote_smart_route
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={mcpAction === "get_fx_rates" && mcpStatus !== null ? "accent" : "outline"}
                      disabled={mcpLoading}
                      onClick={() => void runMcpTest("get_fx_rates")}
                      className="font-mono text-xs"
                    >
                      get_fx_rates (IDR)
                    </Button>
                  </div>

                  <Skeleton loading={mcpLoading}>
                    <pre tabIndex={0} className="max-h-72 overflow-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3 font-mono text-[11px] leading-relaxed text-[#E5E2DC]">
                      {mcpBody || "Click any MCP tool above to send a live JSON-RPC 2.0 request to /api/mcp."}
                    </pre>
                  </Skeleton>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
                  <CardTitle className="text-sm">MCP Client Connector</CardTitle>
                  <button
                    type="button"
                    onClick={() => onCopy(mcpConnectorConfigs[mcpClientTab])}
                    className="font-mono text-xs text-[var(--accent)] hover:underline"
                  >
                    {copiedId === mcpConnectorConfigs[mcpClientTab] ? "Copied" : "Copy Config"}
                  </button>
                </CardHeader>
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap gap-1.5 font-mono text-xs">
                    {(
                      [
                        { id: "claude", label: "Claude Desktop" },
                        { id: "cursor", label: "Cursor" },
                        { id: "antigravity", label: "Antigravity" },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setMcpClientTab(tab.id)}
                        className={`rounded-lg border px-3 py-1.5 transition-colors ${
                          mcpClientTab === tab.id
                            ? "border-[var(--accent)] bg-[var(--surface-subtle)] font-semibold text-[var(--fg)]"
                            : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <pre tabIndex={0} className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3 font-mono text-xs text-[#E5E2DC]">
                    {mcpConnectorConfigs[mcpClientTab]}
                  </pre>
                </CardContent>
              </Card>
            </>
          )}

          {/* CHAPTER: TIERING METHODOLOGY */}
          {activeChapter === "tiering" && (
            <>
              <Card>
                <CardHeader className="border-b border-[var(--border)]">
                  <CardTitle className="text-base">
                    Quantitative 100-Point Venue Scoring Rubric
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Dimension</TableHead>
                        <TableHead className="text-right">Max Weight</TableHead>
                        <TableHead>Evaluation Criteria</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {[
                        {
                          dim: "1. Smart Contract Maturity & Audits",
                          pts: "30 pts",
                          desc: "Independent security audits, time-in-production without exploits, formal invariants, and open-source Soroban verification.",
                        },
                        {
                          dim: "2. Collateral & Backstop Solvency",
                          pts: "25 pts",
                          desc: "Over-collateralization ratios, first-loss insurance backstops (>=15% for Tier 1), and bad-debt socialization mechanics.",
                        },
                        {
                          dim: "3. Liquidity Depth & Exit Velocity",
                          pts: "20 pts",
                          desc: "Available borrowable/swappable USDC depth, historical utilization spikes, and zero-lockup instant unwind capacity.",
                        },
                        {
                          dim: "4. Oracle & Pricing Integrity",
                          pts: "15 pts",
                          desc: "Multi-source median feeds (Reflector, Pyth, RedStone), freshness bounds, and resistance to single-pool price manipulation.",
                        },
                        {
                          dim: "5. Governance & Admin Key Hygiene",
                          pts: "10 pts",
                          desc: "Multisig/timelock controls on parameter changes, absence of unilateral fund-drain admin keys, and pause transparency.",
                        },
                      ].map((row) => (
                        <TableRow key={row.dim}>
                          <TableCell className="font-medium text-[var(--fg)]">{row.dim}</TableCell>
                          <TableCell className="text-right font-mono text-[var(--accent)]">
                            {row.pts}
                          </TableCell>
                          <TableCell className="text-xs text-[var(--fg-body)]">{row.desc}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="border-b border-[var(--border)]">
                  <CardTitle className="text-base">
                    Tier Thresholds, Weights & Hard Caps
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Tier</TableHead>
                        <TableHead className="text-right">Score Band</TableHead>
                        <TableHead className="text-right">APY Weight</TableHead>
                        <TableHead className="text-right">Venue Cap</TableHead>
                        <TableHead className="text-right">Max Util</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <TableRow>
                        <TableCell className="font-semibold text-[var(--fg)]">Tier 1 (Core)</TableCell>
                        <TableCell className="text-right font-mono">85 - 100</TableCell>
                        <TableCell className="text-right font-mono text-[var(--accent)]">100%</TableCell>
                        <TableCell className="text-right font-mono">15% - 25%</TableCell>
                        <TableCell className="text-right font-mono">90.0%</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-semibold text-[var(--fg)]">Tier 2 (Satellite)</TableCell>
                        <TableCell className="text-right font-mono">70 - 84</TableCell>
                        <TableCell className="text-right font-mono">85%</TableCell>
                        <TableCell className="text-right font-mono">10% - 12%</TableCell>
                        <TableCell className="text-right font-mono">85.0%</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-semibold text-[var(--fg)]">Tier 3 (Opportunistic)</TableCell>
                        <TableCell className="text-right font-mono">55 - 69</TableCell>
                        <TableCell className="text-right font-mono">70%</TableCell>
                        <TableCell className="text-right font-mono">5% - 6%</TableCell>
                        <TableCell className="text-right font-mono">80.0%</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-semibold text-[#F87171]">Rejected / Impaired</TableCell>
                        <TableCell className="text-right font-mono">&lt; 55</TableCell>
                        <TableCell className="text-right font-mono">0%</TableCell>
                        <TableCell className="text-right font-mono">0%</TableCell>
                        <TableCell className="text-right font-mono">Unwind</TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="space-y-3 p-5 text-sm leading-relaxed text-[var(--fg-body)]">
                  <div className="font-semibold text-[var(--fg)]">
                    Automatic Downgrade & Offboarding Triggers
                  </div>
                  <p>
                    Tier assignments are not static. If any venue's utilization breaches its hard ceiling
                    (90% Tier 1, 85% Tier 2, 80% Tier 3), new inflows are halted on-chain immediately. If an
                    oracle anomaly, backstop drawdown, or smart-contract incident occurs, the Guardian sets
                    the adapter to <span className="font-mono text-[var(--fg)]">Impaired</span> and triggers{" "}
                    <span className="font-mono text-[var(--fg)]">emergency_unwind</span> with zero delay.
                  </p>
                </CardContent>
              </Card>
            </>
          )}

          {/* CHAPTER: PROTOCOL SELECTION ANALYSIS */}
          {activeChapter === "protocol-selection" && (
            <>
              <Card>
                <CardHeader className="border-b border-[var(--border)]">
                  <CardTitle className="text-base">
                    5-Gate Onboarding Framework
                  </CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
                  {[
                    {
                      gate: "Gate 1 · Closed-Loop Adapter",
                      text: "Adapter must only accept deposits from and return funds to VaneRouter. Arbitrary external calls are forbidden.",
                    },
                    {
                      gate: "Gate 2 · Real USDC Yield Source",
                      text: "Yield must derive from verifiable borrower interest, swap fees, or RWA Treasury carry, never inflationary token emissions alone.",
                    },
                    {
                      gate: "Gate 3 · Backstop & Solvency",
                      text: "Venue must maintain isolated pool accounting or explicit first-loss backstop reserves against bad debt.",
                    },
                    {
                      gate: "Gate 4 · Oracle Freshness",
                      text: "Pricing must rely on decentralized median feeds (Reflector/Pyth/RedStone) or manipulation-resistant EMA invariants.",
                    },
                    {
                      gate: "Gate 5 · Exit Latency & Slippage",
                      text: "Position must unwind cleanly into the vault asset within the router's 1.00% rebalance NAV-loss guard.",
                    },
                  ].map((g) => (
                    <div
                      key={g.gate}
                      className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4"
                    >
                      <div className="font-mono text-xs font-semibold text-[var(--accent)]">
                        {g.gate}
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--fg-body)]">
                        {g.text}
                      </p>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="border-b border-[var(--border)]">
                  <CardTitle className="text-base">
                    Active Venue Due-Diligence Rationale
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Protocol</TableHead>
                        <TableHead>Tier</TableHead>
                        <TableHead className="text-right">Cap</TableHead>
                        <TableHead>Yield Source & Selection Reason</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(() => {
                        const RATIONALE_BY_TAG: Record<string, string> = {
                          blend: "Isolated Blend v2.1 lending pool backed by the v2.1 BLND backstop (migrated off deprecated v2) and Reflector feeds; auto-isolated to WindDown if utilization >90%.",
                          defindex: "Automated PaltaLabs Soroban vault with liquid reserve shares and instant single-sided redemptions.",
                          soroswap: "Deepest Stellar AMM pair (XLM / Circle USDC) with constant-product swap fees and instant LP exit.",
                          soroswap_b: "Secondary Stellar AMM pair (XLM / Blend USDC); capped to bound pool skew and divergence risk.",
                          aquarius: "Low-slippage Stellar stableswap pool with single-coin exit; capped to match pool depth.",
                        };
                        if (venues.length === 0) {
                          return (
                            <TableRow>
                              <TableCell colSpan={4} className="px-4 py-6 text-center font-mono text-xs text-[var(--muted)]">
                                Syncing live Stellar adapters...
                              </TableCell>
                            </TableRow>
                          );
                        }
                        return venues.map((v) => {
                          const profile = getRiskProfile(v.protocolTag);
                          const reason =
                            RATIONALE_BY_TAG[v.protocolTag.toLowerCase()] ??
                            `${profile.stack.map((s) => `${s.layer}: ${s.entity}`).join(" · ")}.`;
                          return (
                            <TableRow key={v.id}>
                              <TableCell className="whitespace-nowrap font-medium text-[var(--fg)]">
                                <div className="flex items-center gap-2">
                                  <ProtocolLogo
                                    src={getVenueLogoPath(v.name)}
                                    alt={v.name}
                                    size={20}
                                  />
                                  <span>{v.name}</span>
                                </div>
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-xs">
                                Tier {v.riskTier === 1 ? "A" : v.riskTier === 2 ? "B" : "C"}
                              </TableCell>
                              <TableCell className="text-right font-mono text-xs text-[var(--accent)]">
                                {v.status === "Active"
                                  ? `${(v.maxAllocationBps / 100).toFixed(0)}%`
                                  : v.status}
                              </TableCell>
                              <TableCell className="text-xs leading-relaxed text-[var(--fg-body)]">
                                {reason}
                              </TableCell>
                            </TableRow>
                          );
                        });
                      })()}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </>
          )}

          {/* CHAPTER: GOVERNANCE & LEGAL BASIS */}
          {activeChapter === "governance-legal" && (
            <>
              <Card>
                <CardHeader className="border-b border-[var(--border)]">
                  <CardTitle className="text-base">
                    Role Isolation & On-Chain Exploit Hardening
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 p-5 text-sm leading-relaxed text-[var(--fg-body)]">
                  <p>
                    Vane separates operational authority across four distinct on-chain roles so no single
                    compromised key can drain depositor principal or bypass risk limits:
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {[
                      {
                        title: "Owner (2-Step Transfer)",
                        body: "Manages non-custodial role assignments via propose_owner -> accept_owner and timelock increases. Timelock reductions require waiting the full current delay.",
                      },
                      {
                        title: "Curator (Asymmetric Timelock)",
                        body: "Can reduce venue caps immediately in 0 seconds, while cap hikes or reactivating Impaired adapters must wait the 24h timelock.",
                      },
                      {
                        title: "Allocator (1.00% Slippage Guard)",
                        body: "Rebalances strictly between whitelisted active adapters. Every rebalance enforces total_assets_after >= 99.50% of total_assets_before.",
                      },
                      {
                        title: "Guardian (Instant Circuit Breaker)",
                        body: "Can pause deposits, revoke pending cap or timelock proposals, and mark any adapter Impaired with immediate emergency_unwind.",
                      },
                    ].map((item) => (
                      <div
                        key={item.title}
                        className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4"
                      >
                        <div className="font-semibold text-[var(--fg)]">{item.title}</div>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--fg-body)]">
                          {item.body}
                        </p>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="border-b border-[var(--border)]">
                  <CardTitle className="text-base">
                    Protocol Hardening Invariants
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5 p-5 text-xs leading-relaxed text-[var(--fg-body)]">
                  <div>
                    <span className="font-mono font-semibold text-[var(--fg)]">TrackedIdleAssets:</span>{" "}
                    Internal idle ledger decouples NAV from raw token balance so unsolicited direct token
                    donations cannot inflate share price or grief the Rolling Price Anchor.
                  </div>
                  <div>
                    <span className="font-mono font-semibold text-[var(--fg)]">ReentrancyLock:</span>{" "}
                    Explicit non-reentrant guard across deposit, withdraw, rebalance, fulfill_redeem, and
                    mark_impaired_and_unwind.
                  </div>
                  <div>
                    <span className="font-mono font-semibold text-[var(--fg)]">Auto Price Anchor (+/-5%):</span>{" "}
                    Automatically verified inside deposit and rebalance before any shares are minted or capital
                    is moved.
                  </div>
                  <div>
                    <span className="font-mono font-semibold text-[var(--fg)]">Linear Profit Unlocking (6h):</span>{" "}
                    Realized yield streams linearly into share price over 6 hours to neutralize harvest
                    sandwich attacks.
                  </div>
                </CardContent>
              </Card>

              {onOpenLegal && (
                <Card>
                  <CardHeader className="border-b border-[var(--border)]">
                    <CardTitle className="text-base">Legal Agreements & Disclosures</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-2.5 p-5">
                    <Button variant="outline" size="sm" onClick={() => onOpenLegal("terms")}>
                      Terms of Use
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => onOpenLegal("risk")}>
                      Risk Disclosure
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => onOpenLegal("privacy")}>
                      Privacy & Cookies
                    </Button>
                  </CardContent>
                </Card>
              )}
            </>
          )}

          {/* CHAPTER: PARTNER SDK & WIDGET */}
          {activeChapter === "sdk-widget" && (
            <>
              <Card>
                <CardHeader className="border-b border-[var(--border)]">
                  <CardTitle className="text-base">
                    Partner Gateway, Slippage Quotes &amp; On-Chain Attribution
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 p-5 text-sm leading-relaxed text-[var(--fg-body)]">
                  <p>
                    Wallets, neobanks, and Stellar applications can embed Vane USDC yield using the unified
                    gateway entrypoints on <span className="font-mono text-[var(--fg)]">VaneRouter</span>.
                    Every partner call enforces explicit slippage protection and records cumulative attributed
                    volume on-chain by <span className="font-mono text-[var(--fg)]">partner_id</span>.
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {[
                      {
                        fn: "deposit_with_partner(user, amount, min_shares_out, partner_id)",
                        desc: "Mints vUSDC with slippage protection and increments persistent PartnerVolume(partner_id).",
                      },
                      {
                        fn: "withdraw_min(user, shares, min_assets_out, partner_id)",
                        desc: "Burns vUSDC and returns USDC only if redeemed assets meet or exceed min_assets_out.",
                      },
                      {
                        fn: "partner_volume(partner_id) -> i128",
                        desc: "Public read-only getter returning total USDC stroops deposited via a partner ID.",
                      },
                      {
                        fn: "get_user_position(user) -> UserPosition",
                        desc: "Returns shares, pending redeems, on-chain cost basis, current value, and unrealized P&L.",
                      },
                    ].map((item) => (
                      <div
                        key={item.fn}
                        className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4"
                      >
                        <div className="font-mono text-xs font-semibold text-[var(--fg)]">
                          {item.fn}
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-[var(--fg-body)]">
                          {item.desc}
                        </p>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
                  <div>
                    <CardTitle className="text-base">Partner Widget &amp; Integration Playground</CardTitle>
                    {(partnerVolLoading || partnerVol) && (
                      <Skeleton loading={partnerVolLoading && !partnerVol}>
                        <div className="mt-1 font-mono text-xs text-[var(--muted)]">
                          {partnerVol
                            ? `On-chain Partner #${cleanPartnerId} Volume: Direct $${partnerVol.directUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · CAP-84 Muxed $${partnerVol.muxedUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                            : `On-chain Partner #${cleanPartnerId} Volume: Direct $0.00 · CAP-84 Muxed $0.00`}
                        </div>
                      </Skeleton>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="flex items-center gap-1.5">
                      <label
                        htmlFor="vane-partner-id"
                        className="font-mono text-xs text-[var(--muted)]"
                      >
                        Partner ID
                      </label>
                      <Input
                        id="vane-partner-id"
                        type="text"
                        value={partnerIdInput}
                        onChange={(e) => setPartnerIdInput(e.target.value)}
                        className="h-8 w-20 rounded-lg border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-xs font-normal focus-visible:ring-1"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <label
                        htmlFor="vane-embed-amount"
                        className="font-mono text-xs text-[var(--muted)]"
                      >
                        Amount
                      </label>
                      <Input
                        id="vane-embed-amount"
                        type="text"
                        value={embedAmountInput}
                        onChange={(e) => setEmbedAmountInput(e.target.value)}
                        className="h-8 w-20 rounded-lg border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-xs font-normal focus-visible:ring-1"
                      />
                    </div>
                    <div className="flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5 font-mono text-xs">
                      <button
                        type="button"
                        onClick={() => setEmbedTheme("dark")}
                        className={`rounded-md px-2.5 py-1 transition-colors ${
                          embedTheme === "dark"
                            ? "bg-[var(--accent)] text-[#0C0A08] font-semibold"
                            : "text-[var(--muted)] hover:text-[var(--fg)]"
                        }`}
                      >
                        Dark
                      </button>
                      <button
                        type="button"
                        onClick={() => setEmbedTheme("light")}
                        className={`rounded-md px-2.5 py-1 transition-colors ${
                          embedTheme === "light"
                            ? "bg-[var(--accent)] text-[#0C0A08] font-semibold"
                            : "text-[var(--muted)] hover:text-[var(--fg)]"
                        }`}
                      >
                        Light
                      </button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5 font-mono text-xs">
                      <button
                        type="button"
                        onClick={() => setIntegrationTab("iframe")}
                        className={`rounded-lg border px-3 py-1.5 transition-colors ${
                          integrationTab === "iframe"
                            ? "border-[var(--accent)] bg-[var(--surface-subtle)] text-[var(--fg)] font-semibold"
                            : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]"
                        }`}
                      >
                        Iframe Widget
                      </button>
                      <button
                        type="button"
                        onClick={() => setIntegrationTab("sdk")}
                        className={`rounded-lg border px-3 py-1.5 transition-colors ${
                          integrationTab === "sdk"
                            ? "border-[var(--accent)] bg-[var(--surface-subtle)] text-[var(--fg)] font-semibold"
                            : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]"
                        }`}
                      >
                        Headless SDK / MCP
                      </button>
                      <button
                        type="button"
                        onClick={() => setIntegrationTab("muxed")}
                        className={`rounded-lg border px-3 py-1.5 transition-colors ${
                          integrationTab === "muxed"
                            ? "border-[var(--accent)] bg-[var(--surface-subtle)] text-[var(--fg)] font-semibold"
                            : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]"
                        }`}
                      >
                        CAP-84 W-Address
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const txt =
                          integrationTab === "iframe"
                            ? iframeSnippet
                            : integrationTab === "sdk"
                              ? headlessSnippet
                              : muxedPartnerAddress;
                        onCopy(txt);
                      }}
                      className="font-mono text-xs text-[var(--accent)] hover:underline"
                    >
                      {copiedId ===
                      (integrationTab === "iframe"
                        ? iframeSnippet
                        : integrationTab === "sdk"
                          ? headlessSnippet
                          : muxedPartnerAddress)
                        ? "Copied"
                        : "Copy"}
                    </button>
                  </div>

                  <pre tabIndex={0} className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3.5 font-mono text-xs text-[#E5E2DC]">
                    {integrationTab === "iframe"
                      ? iframeSnippet
                      : integrationTab === "sdk"
                        ? headlessSnippet
                        : muxedSnippet}
                  </pre>

                  {integrationTab === "muxed" && muxedPartnerAddress && (
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-3 font-mono text-xs break-all text-[var(--fg)]">
                      {muxedPartnerAddress}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between border-b border-[var(--border)]">
                  <CardTitle className="text-base">Live Embedded Widget</CardTitle>
                  <a
                    href={embedPath}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-xs text-[var(--accent)] hover:underline"
                  >
                    Open standalone
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                </CardHeader>
                <CardContent className="flex justify-center p-4 sm:p-6">
                  <iframe
                    key={embedPath}
                    src={embedPath}
                    title="Vane USDC Vault Live Embed"
                    className="h-[580px] w-full max-w-[440px] rounded-2xl border border-[var(--border)] bg-[var(--bg)]"
                  />
                </CardContent>
              </Card>
            </>
          )}

          {/* Bottom Prev / Next Chapter Navigation */}
          <div className="grid grid-cols-1 gap-3 border-t border-[var(--border)] pt-6 sm:grid-cols-2">
            {prevChapter ? (
              <button
                type="button"
                onClick={() => selectChapter(prevChapter.id)}
                className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition-[border-color,transform] duration-150 hover:border-[var(--border-strong)] active:scale-[0.99]"
              >
                <div>
                  <div className="font-mono text-[11px] text-[var(--muted)]">Previous</div>
                  <div className="mt-0.5 text-sm font-semibold text-[var(--fg)]">
                    {prevChapter.title}
                  </div>
                </div>
                <ArrowLeft className="h-4 w-4 text-[var(--muted)]" />
              </button>
            ) : (
              <div />
            )}

            {nextChapter && (
              <button
                type="button"
                onClick={() => selectChapter(nextChapter.id)}
                className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition-[border-color,transform] duration-150 hover:border-[var(--accent)] active:scale-[0.99]"
              >
                <div>
                  <div className="font-mono text-[11px] text-[var(--muted)]">Next</div>
                  <div className="mt-0.5 text-sm font-semibold text-[var(--fg)]">
                    {nextChapter.title}
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-[var(--accent)]" />
              </button>
            )}
          </div>
        </motion.div>
      </div>
    </main>
  );
}
