import { SPRING_SWAP } from "@/lib/ease";
import { Menu, Moon, Search, Sun, X } from "lucide-react";
import { type MotionValue, AnimatePresence, motion } from "motion/react";
import type { Dispatch, SetStateAction } from "react";
import { AgentLogo } from "../components/AgentLogo";
import type { DocChapterId } from "../components/DocsPortal";
import type { LegalDocId } from "../components/LegalPortal";
import { SettingsPopover } from "../components/SettingsPopover";
import { Button } from "../components/ui/button";
import { VaneLogo } from "../components/VaneLogo";
import { WalletMenu } from "../components/WalletMenu";
import type { NetworkMode, VaultRegistryEntry } from "../lib/config";
import type { AppView, ParsedRoute, VaultTabId } from "../lib/router";
import type { LiveVaultState } from "../lib/stellar";

interface SiteHeaderProps {
  smoothProgress: MotionValue<number>;
  navigateTo: (next: Partial<ParsedRoute> & { view: AppView }, replace?: boolean) => void;
  enterVaults: (targetTab?: VaultTabId) => void;
  view: AppView;
  openDocs: (chapter?: DocChapterId) => void;
  setCmdOpen: Dispatch<SetStateAction<boolean>>;
  setAgentOpen: Dispatch<SetStateAction<boolean>>;
  toggleThemeWithTransition: () => void;
  theme: "light" | "dark";
  hideBalances: boolean;
  setHideBalances: Dispatch<SetStateAction<boolean>>;
  compactNumbers: boolean;
  setCompactNumbers: Dispatch<SetStateAction<boolean>>;
  currency: string;
  setCurrency: (code: string) => void;
  allCurrencies: string[];
  fxRates: Record<string, number>;
  walletAddr: string;
  network: NetworkMode;
  activeVault: VaultRegistryEntry;
  userAssetBal: number;
  userShares: number;
  userVaultLoading: boolean;
  vault: LiveVaultState | null;
  handleCopy: (text: string) => void;
  requestConnect: () => void;
  handleDisconnectWallet: () => void;
  mobileNavOpen: boolean;
  setMobileNavOpen: Dispatch<SetStateAction<boolean>>;
  openLegal: (doc?: LegalDocId) => void;
}

export function SiteHeader({
  smoothProgress,
  navigateTo,
  enterVaults,
  view,
  openDocs,
  setCmdOpen,
  setAgentOpen,
  toggleThemeWithTransition,
  theme,
  hideBalances,
  setHideBalances,
  compactNumbers,
  setCompactNumbers,
  currency,
  setCurrency,
  allCurrencies,
  fxRates,
  walletAddr,
  network,
  activeVault,
  userAssetBal,
  userShares,
  userVaultLoading,
  vault,
  handleCopy,
  requestConnect,
  handleDisconnectWallet,
  mobileNavOpen,
  setMobileNavOpen,
  openLegal,
}: SiteHeaderProps) {
  return (
    <header className="sticky top-0 z-50 border-b border-[var(--border)] bg-[var(--bg)]/92 backdrop-blur-md">
      <motion.div
        style={{ scaleX: smoothProgress, transformOrigin: "0% 50%" }}
        className="pointer-events-none absolute top-0 left-0 right-0 h-[2px] bg-[var(--accent)]"
        aria-hidden="true"
      />
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-8">
          <button
            type="button"
            onClick={() => navigateTo({ view: "overview" })}
            className="flex items-center gap-2.5 text-left"
          >
            <VaneLogo className="h-6 w-6" />
            <span className="font-display text-xl font-semibold tracking-tight text-[var(--fg)]">
              Vane
            </span>
          </button>

          <nav className="hidden items-center gap-6 text-[15px] md:flex">
            <button
              type="button"
              onClick={() => enterVaults()}
              className={`relative py-1 transition-colors ${
                view === "vaults"
                  ? "font-semibold text-[var(--accent)]"
                  : "text-[var(--fg-body)] hover:text-[var(--fg)]"
              }`}
            >
              Vaults
              {view === "vaults" && (
                <motion.span
                  layoutId="vane-nav-indicator"
                  transition={SPRING_SWAP}
                  className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-[var(--accent)]"
                />
              )}
            </button>
            <button
              type="button"
              onClick={() => navigateTo({ view: "risk" })}
              className={`relative py-1 transition-colors ${
                view === "risk"
                  ? "font-semibold text-[var(--accent)]"
                  : "text-[var(--fg-body)] hover:text-[var(--fg)]"
              }`}
            >
              Risk
              {view === "risk" && (
                <motion.span
                  layoutId="vane-nav-indicator"
                  transition={SPRING_SWAP}
                  className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-[var(--accent)]"
                />
              )}
            </button>
            <button
              type="button"
              onClick={() => openDocs("overview")}
              className={`relative py-1 transition-colors ${
                view === "docs"
                  ? "font-semibold text-[var(--accent)]"
                  : "text-[var(--fg-body)] hover:text-[var(--fg)]"
              }`}
            >
              Docs
              {view === "docs" && (
                <motion.span
                  layoutId="vane-nav-indicator"
                  transition={SPRING_SWAP}
                  className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-[var(--accent)]"
                />
              )}
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            aria-label="Open command palette"
            className="hidden h-9 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg)] md:inline-flex"
          >
            <Search className="h-3.5 w-3.5" />
            <span>Search</span>
            <kbd className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono text-[10px]">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => setAgentOpen(true)}
            aria-label="Ask V"
            className="hidden h-9 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--fg)] transition-colors hover:border-[var(--accent)] sm:inline-flex"
          >
            <AgentLogo />
            <span>Ask V</span>
          </button>

          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Toggle color theme"
            onClick={toggleThemeWithTransition}
            className="hidden rounded-lg sm:inline-flex"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={theme}
                initial={{ opacity: 0, rotate: -20, scale: 0.8 }}
                animate={{ opacity: 1, rotate: 0, scale: 1 }}
                exit={{ opacity: 0, rotate: 20, scale: 0.8 }}
                transition={{ duration: 0.16 }}
                className="inline-flex"
              >
                {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
              </motion.span>
            </AnimatePresence>
          </Button>

          <SettingsPopover
            hideBalances={hideBalances}
            onToggleHideBalances={() => setHideBalances((v) => !v)}
            compactNumbers={compactNumbers}
            onToggleCompactNumbers={() => setCompactNumbers((v) => !v)}
            currency={currency}
            onChangeCurrency={setCurrency}
            allCurrencies={allCurrencies}
            fxRates={fxRates}
          />

          <WalletMenu
            walletAddr={walletAddr}
            network={network}
            activeVault={activeVault}
            userAssetBal={userAssetBal}
            userShares={userShares}
            userLoading={userVaultLoading}
            sharePrice={vault && vault.sharePrice > 0 ? vault.sharePrice / 10_000_000 : 1}
            onCopy={handleCopy}
            onConnect={requestConnect}
            onDisconnect={handleDisconnectWallet}
            hideBalances={hideBalances}
          />

          {view !== "vaults" && (
            <Button
              type="button"
              size="sm"
              onClick={() => enterVaults()}
              className="hidden sm:inline-flex"
            >
              Launch App
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen((v) => !v)}
            className="rounded-lg md:hidden"
          >
            {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {mobileNavOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-t border-[var(--border)] bg-[var(--bg)] md:hidden"
          >
            <div className="mx-auto max-w-[1200px] space-y-3 px-4 py-4">
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    {
                      label: "Overview",
                      action: () => navigateTo({ view: "overview" }),
                      active: view === "overview",
                    },
                    { label: "Vaults", action: () => enterVaults(), active: view === "vaults" },
                    {
                      label: "Risk",
                      action: () => navigateTo({ view: "risk" }),
                      active: view === "risk",
                    },
                    { label: "Docs", action: () => openDocs("overview"), active: view === "docs" },
                    {
                      label: "Ops",
                      action: () => navigateTo({ view: "ops" }),
                      active: view === "ops",
                    },
                    { label: "Legal", action: () => openLegal("terms"), active: view === "legal" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.action}
                    className={`rounded-xl border px-3.5 py-2.5 text-left text-sm font-medium transition-colors ${
                      item.active
                        ? "border-[var(--accent)] bg-[var(--surface)] text-[var(--fg)]"
                        : "border-[var(--border)] bg-[var(--surface)]/50 text-[var(--fg-body)]"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={toggleThemeWithTransition}
                >
                  {theme === "light" ? "Dark theme" : "Light theme"}
                </Button>
                {view !== "vaults" && (
                  <Button type="button" size="sm" onClick={() => enterVaults()}>
                    Launch App
                  </Button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
