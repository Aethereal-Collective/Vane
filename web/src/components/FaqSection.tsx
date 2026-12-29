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
    const target = vault ? ` It aims to hold ${(vault.idleBufferBps / 100).toFixed(0)}% in cash.` : "";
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
        question: "What do I receive when I deposit USDC, XLM, or EURC?",
        answer:
          "You receive matching SEP-41 vault shares (vUSDC, vXLM, or vEUR) in your wallet. Each share represents your portion of that isolated vault and gains or loses value with the pools behind it.",
      },
      {
        id: "yield-routing",
        question: "How does Vane pick where my deposit goes?",
        answer:
          "Vane spreads each vault's deposits across Stellar venues within a cap for each one. Before a venue receives money, the contract rehearses a full withdrawal. If less than 99% comes back, the venue gets nothing.",
      },
      {
        id: "withdrawals",
        question: "How do withdrawals work?",
        answer: `The vault pays you from its cash first, then pulls from the venues in the same transaction.${target} If the venues cannot pay everything at once, you can queue the rest or leave with your share of what is free.`,
      },
      {
        id: "protection",
        question: "What protects my balance if a pool has trouble?",
        answer: `Each pool has ${capRangeLabel}, automatic pauses on sudden +/-5% price moves, and a 24-hour exit window before any safety limit can increase.`,
      },
      {
        id: "fees",
        question: "What are the fees?",
        answer: `You pay 0% to deposit and 0% to withdraw. ${feeLabel} applies only when the vault's share price passes its previous high, and the Est. Net APY already leaves it out.`,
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
                <div key={item.id} className="t-acc" data-open={isOpen ? "true" : "false"}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenId(isOpen ? "" : item.id)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors duration-150 hover:bg-[var(--bg-2)]/45"
                  >
                    <span className="text-sm font-semibold text-[var(--fg)] sm:text-[15px]">
                      {item.question}
                    </span>
                    <span className="t-acc-chevron">
                      <ChevronDown className="h-4 w-4 shrink-0 text-[var(--muted)]" />
                    </span>
                  </button>

                  <div className="t-acc-panel">
                    <div className="t-acc-panel-inner">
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
