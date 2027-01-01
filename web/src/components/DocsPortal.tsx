import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, ChevronRight } from "lucide-react";
import { motion } from "motion/react";
import { SPRING_SWAP } from "@/lib/ease";
import { type NetworkMode } from "../lib/config";
import { type VenueRiskInput } from "../lib/risk";
import { fetchPartnerVolumeUsd, type LiveVaultState } from "../lib/stellar";
import type { LegalDocId } from "./LegalPortal";
import { Button } from "./ui/button";
import { OverviewChapter } from "./docs/OverviewChapter";
import { WaterFillingChapter } from "./docs/WaterFillingChapter";
import { RiskGraphChapter } from "./docs/RiskGraphChapter";
import { SecurityChapter } from "./docs/SecurityChapter";
import { FeesChapter } from "./docs/FeesChapter";
import { ContractsChapter } from "./docs/ContractsChapter";
import { ApiChapter } from "./docs/ApiChapter";
import { TieringChapter } from "./docs/TieringChapter";
import { ProtocolSelectionChapter } from "./docs/ProtocolSelectionChapter";
import { GovernanceLegalChapter } from "./docs/GovernanceLegalChapter";
import { SdkWidgetChapter } from "./docs/SdkWidgetChapter";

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
    summary: "How the 100-point venue score works, tier weights, caps, and isolation.",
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

interface DocsPortalProps {
  activeChapter: DocChapterId;
  onSelectChapter: (id: DocChapterId) => void;
  network: NetworkMode;
  vault: LiveVaultState | null;
  venues: VenueRiskInput[];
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
  const [partnerIdInput, setPartnerIdInput] = useState<string>("1042");
  const [embedTheme, setEmbedTheme] = useState<"dark" | "light">("dark");
  const [embedAmountInput, setEmbedAmountInput] = useState<string>("500");
  const [integrationTab, setIntegrationTab] = useState<"iframe" | "sdk" | "muxed">("iframe");
  const [partnerVol, setPartnerVol] = useState<{ directUsd: number; muxedUsd: number } | null>(null);
  const [partnerVolLoading, setPartnerVolLoading] = useState<boolean>(false);
  const cleanPartnerId = partnerIdInput.replace(/[^0-9]/g, "") || "1042";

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

  const currentIdx = CHAPTERS.findIndex((c) => c.id === activeChapter);
  const currentMeta = CHAPTERS[currentIdx] ?? CHAPTERS[0];
  const prevChapter = currentIdx > 0 ? CHAPTERS[currentIdx - 1] : null;
  const nextChapter =
    currentIdx >= 0 && currentIdx < CHAPTERS.length - 1
      ? CHAPTERS[currentIdx + 1]
      : null;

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
            <OverviewChapter
              vault={vault}
            />
          )}

          {activeChapter === "water-filling" && (
            <WaterFillingChapter
              venues={venues}
            />
          )}

          {activeChapter === "risk-graph" && (
            <RiskGraphChapter
              venues={venues}
            />
          )}

          {activeChapter === "security" && (
            <SecurityChapter />
          )}

          {activeChapter === "fees" && (
            <FeesChapter />
          )}

          {activeChapter === "contracts" && (
            <ContractsChapter
              onCopy={onCopy}
              copiedId={copiedId}
              network={network}
            />
          )}

          {activeChapter === "api" && (
            <ApiChapter
              onCopy={onCopy}
              copiedId={copiedId}
              apiStatus={apiStatus}
              apiEndpoint={apiEndpoint}
              apiLoading={apiLoading}
              runApiTest={runApiTest}
              apiBody={apiBody}
            />
          )}

          {/* CHAPTER: TIERING METHODOLOGY */}
          {activeChapter === "tiering" && (
            <TieringChapter />
          )}

          {/* CHAPTER: PROTOCOL SELECTION ANALYSIS */}
          {activeChapter === "protocol-selection" && (
            <ProtocolSelectionChapter
              venues={venues}
            />
          )}

          {/* CHAPTER: GOVERNANCE & LEGAL BASIS */}
          {activeChapter === "governance-legal" && (
            <GovernanceLegalChapter
              onOpenLegal={onOpenLegal}
            />
          )}

          {/* CHAPTER: PARTNER SDK & WIDGET */}
          {activeChapter === "sdk-widget" && (
            <SdkWidgetChapter
              partnerVolLoading={partnerVolLoading}
              partnerVol={partnerVol}
              cleanPartnerId={cleanPartnerId}
              partnerIdInput={partnerIdInput}
              setPartnerIdInput={setPartnerIdInput}
              embedAmountInput={embedAmountInput}
              setEmbedAmountInput={setEmbedAmountInput}
              setEmbedTheme={setEmbedTheme}
              embedTheme={embedTheme}
              setIntegrationTab={setIntegrationTab}
              integrationTab={integrationTab}
              onCopy={onCopy}
              copiedId={copiedId}
            />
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
