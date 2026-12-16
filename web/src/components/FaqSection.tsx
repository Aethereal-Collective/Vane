import { useState } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import type { DocChapterId } from "./DocsPortal";

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: "vusdc",
    question: "What do I receive when I deposit USDC?",
    answer:
      "You receive vUSDC, a composable SEP-41 yield-bearing token whose exchange rate appreciates as underlying protocols generate yield.",
  },
  {
    id: "yield-routing",
    question: "How is yield generated across ten venues?",
    answer:
      "Capital is allocated using Marginal Risk-Adjusted APY across ten Stellar lending, RWA, and liquidity protocols under hard on-chain exposure caps.",
  },
  {
    id: "withdrawals",
    question: "How do withdrawals work?",
    answer:
      "Withdrawals within the 10% liquid buffer settle in a single ledger. Larger redemptions queue asynchronously and unwind positions in liquidity order.",
  },
  {
    id: "protection",
    question: "What protects against exploits or sudden rate spikes?",
    answer:
      "Every venue is bounded by hard caps (5% to 25%), a +/-5% Rolling Price Anchor auto-pause, a 24-hour cap-increase timelock, and isolated Guardian unwind controls.",
  },
  {
    id: "fees",
    question: "What are the fees?",
    answer:
      "Deposit and withdrawal fees are 0%. A 10% performance fee is accrued strictly on net new yield above the historical High-Water Mark.",
  },
];

interface FaqSectionProps {
  onOpenDocs: (chapter?: DocChapterId) => void;
}

export function FaqSection({ onOpenDocs }: FaqSectionProps) {
  const [openId, setOpenId] = useState<string>(FAQ_ITEMS[0].id);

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
            {FAQ_ITEMS.map((item) => {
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
