import { useMemo, useState } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import type { VenueRiskInput } from "../lib/risk";
import type { LiveVaultState } from "../lib/stellar";
import type { DocChapterId } from "./DocsPortal";

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

interface FaqSectionProps {
  vault?: LiveVaultState | null;
  venues?: VenueRiskInput[];
  onOpenDocs: (chapter?: DocChapterId) => void;
}

export function FaqSection({
  vault = null,
  venues = [],
  onOpenDocs,
}: FaqSectionProps) {
  const faqItems = useMemo<FaqItem[]>(() => {
    const bufferLabel = vault
      ? `${(vault.idleBufferBps / 100).toFixed(0)}% `
      : "";
    const feeLabel = vault
      ? `A ${(vault.performanceFeeBps / 100).toFixed(0)}% performance fee`
      : "A performance fee";
    const positiveCaps = venues
      .map((v) => v.maxAllocationBps / 100)
      .filter((c) => c > 0);
    const capRangeLabel =
      positiveCaps.length > 0
        ? Math.min(...positiveCaps) === Math.max(...positiveCaps)
          ? `hard caps (${Math.min(...positiveCaps).toFixed(0)}%)`
          : `hard caps (${Math.min(...positiveCaps).toFixed(0)}% to ${Math.max(...positiveCaps).toFixed(0)}%)`
        : "per-venue hard caps";

    return [
      {
        id: "vusdc",
        question: "What do I receive when I deposit USDC?",
        answer:
          "You receive vUSDC, a composable SEP-41 yield-bearing token whose exchange rate appreciates as underlying protocols generate yield.",
      },
      {
        id: "yield-routing",
        question: "How is yield generated across multiple protocols?",
        answer:
          "Capital is allocated using Marginal Risk-Adjusted APY across curated Stellar lending, vault, and liquidity protocols under hard on-chain exposure caps.",
      },
      {
        id: "withdrawals",
        question: "How do withdrawals work?",
        answer: `Withdrawals within the ${bufferLabel}liquid buffer settle in a single ledger. Larger redemptions queue asynchronously and unwind positions in liquidity order.`,
      },
      {
        id: "protection",
        question: "What protects against exploits or sudden rate spikes?",
        answer: `Every venue is bounded by ${capRangeLabel}, a +/-5% Rolling Price Anchor auto-pause, a 24-hour cap-increase timelock, and isolated Guardian unwind controls.`,
      },
      {
        id: "fees",
        question: "What are the fees?",
        answer: `Deposit and withdrawal fees are 0%. ${feeLabel} is accrued strictly on net new yield above the historical High-Water Mark.`,
      },
    ];
  }, [vault, venues]);

  const [openId, setOpenId] = useState<string>("vusdc");

  return (
    <section id="faq" className="mx-auto max-w-[1200px] px-4 pt-20 pb-4 sm:px-6">
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <div className="space-y-4 lg:sticky lg:top-24">
            <h2 className="text-2xl font-medium tracking-tight text-[var(--fg)] sm:text-3xl">
              Questions
            </h2>
            <button
              type="button"
              onClick={() => onOpenDocs("overview")}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--accent)] hover:underline"
            >
              Read Docs
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="lg:col-span-8">
          <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
            {faqItems.map((item) => {
              const isOpen = openId === item.id;
              return (
                <div key={item.id}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenId(isOpen ? "" : item.id)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors duration-150 hover:bg-[var(--bg-2)]/45"
                  >
                    <span className="text-sm font-semibold text-[var(--fg)] sm:text-[15px]">
                      {item.question}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[var(--muted)] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${
                        isOpen ? "rotate-180 text-[var(--fg)]" : ""
                      }`}
                    />
                  </button>

                  <div
                    className="grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
                    style={{
                      gridTemplateRows: isOpen ? "1fr" : "0fr",
                      opacity: isOpen ? 1 : 0,
                    }}
                  >
                    <div className="overflow-hidden">
                      <p className="border-t border-[var(--border)]/60 bg-[var(--bg-2)]/30 px-5 py-4 text-xs leading-relaxed text-[var(--fg-body)] sm:text-[13px]">
                        {item.answer}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
