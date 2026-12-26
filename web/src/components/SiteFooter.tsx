import { ArrowUpRight } from "lucide-react";
import { NETWORK_CONFIG, VANE_CONTRACTS, type NetworkMode } from "../lib/config";
import { getActiveVault } from "../lib/stellar";
import type { DocChapterId } from "./DocsPortal";
import type { LegalDocId } from "./LegalPortal";
import { VaneLogo } from "./VaneLogo";

interface SiteFooterProps {
  network: NetworkMode;
  onNavigateView: (view: "overview" | "vaults" | "risk" | "docs" | "legal" | "ops") => void;
  onOpenDocs: (chapter: DocChapterId) => void;
  onOpenLegal: (doc: LegalDocId) => void;
  onJumpSection: (id: string) => void;
}

export function SiteFooter({
  network,
  onNavigateView,
  onOpenDocs,
  onOpenLegal,
  onJumpSection,
}: SiteFooterProps) {
  const routerId = getActiveVault().routerId || VANE_CONTRACTS.routerId;
  const explorerContractBase = NETWORK_CONFIG[network].explorerContractBase;

  return (
    <footer className="mt-20 border-t border-[var(--border)] bg-[var(--surface)]">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="grid grid-cols-2 gap-8 py-12 lg:grid-cols-12">
          {/* Col 1: Brand */}
          <div className="col-span-2 space-y-3 lg:col-span-5">
            <button
              type="button"
              onClick={() => {
                onNavigateView("overview");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="flex items-center gap-2.5 text-left"
            >
              <VaneLogo className="h-5 w-5" />
              <span className="font-display text-lg font-semibold tracking-tight text-[var(--fg)]">
                Vane
              </span>
            </button>
            <p className="text-xs text-[var(--fg-body)]">
              Curated multi-asset yield on Stellar.
            </p>
            <div className="text-xs text-[var(--muted)]">© 2026 Vane</div>
          </div>

          {/* Col 2: Protocol */}
          <div className="lg:col-span-2">
            <div className="text-xs font-semibold text-[var(--fg)]">Protocol</div>
            <ul className="mt-3 space-y-2.5 text-xs text-[var(--fg-body)]">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateView("vaults")}
                  className="hover:text-[var(--fg)] transition-colors"
                >
                  Vaults
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateView("risk")}
                  className="hover:text-[var(--fg)] transition-colors"
                >
                  Risk
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onJumpSection("security")}
                  className="hover:text-[var(--fg)] transition-colors"
                >
                  Security
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateView("ops")}
                  className="hover:text-[var(--fg)] transition-colors"
                >
                  Operator Console
                </button>
              </li>
            </ul>
          </div>

          {/* Col 3: Resources */}
          <div className="lg:col-span-3">
            <div className="text-xs font-semibold text-[var(--fg)]">Resources</div>
            <ul className="mt-3 space-y-2.5 text-xs text-[var(--fg-body)]">
              <li>
                <button
                  type="button"
                  onClick={() => onOpenDocs("overview")}
                  className="hover:text-[var(--fg)] transition-colors"
                >
                  Documentation
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onOpenDocs("contracts")}
                  className="hover:text-[var(--fg)] transition-colors"
                >
                  Contract ABI
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onOpenDocs("sdk-widget")}
                  className="hover:text-[var(--fg)] transition-colors"
                >
                  Partner Widget
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onOpenDocs("api")}
                  className="hover:text-[var(--fg)] transition-colors"
                >
                  API Reference
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onJumpSection("faq")}
                  className="hover:text-[var(--fg)] transition-colors"
                >
                  FAQ
                </button>
              </li>
            </ul>
          </div>

          {/* Col 4: Links */}
          <div className="lg:col-span-2">
            <div className="text-xs font-semibold text-[var(--fg)]">Links</div>
            <ul className="mt-3 space-y-2.5 text-xs text-[var(--fg-body)]">
              {routerId && (
                <li>
                  <a
                    href={`${explorerContractBase}${routerId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 hover:text-[var(--fg)] transition-colors"
                  >
                    Stellar Explorer
                    <ArrowUpRight className="h-3 w-3" />
                  </a>
                </li>
              )}
              <li>
                <a
                  href="/api/v1/vault/exposure"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 hover:text-[var(--fg)] transition-colors"
                >
                  Exposure API
                  <ArrowUpRight className="h-3 w-3" />
                </a>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onOpenLegal("terms")}
                  className="hover:text-[var(--fg)] transition-colors"
                >
                  Terms of Use
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onOpenLegal("risk")}
                  className="hover:text-[var(--fg)] transition-colors"
                >
                  Risk Disclosure
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onOpenLegal("privacy")}
                  className="hover:text-[var(--fg)] transition-colors"
                >
                  Privacy &amp; Cookies
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onOpenLegal("verify")}
                  className="hover:text-[var(--fg)] transition-colors"
                >
                  Verify Channels
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-[var(--border)] py-5 text-xs text-[var(--muted)]">
          Non-custodial smart contracts on Stellar. Digital assets carry smart contract and market risk.
        </div>
      </div>
    </footer>
  );
}
