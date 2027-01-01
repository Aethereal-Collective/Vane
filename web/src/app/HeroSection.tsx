import { NumberTicker } from "@/components/motion/number-ticker";
import { ArrowRight } from "lucide-react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import { Skeleton } from "skullet/react";
import type { DocChapterId } from "../components/DocsPortal";
import { HeroCircuitSvg } from "../components/SvgAnimations";
import { Button } from "../components/ui/button";
import { VAULT_LIST, type VaultId, type VaultRegistryEntry } from "../lib/config";
import { formatVaultAmount, type VenueRiskInput } from "../lib/risk";
import type { VaultTabId } from "../lib/router";
import { type LiveVaultState, readCachedSnapshot, setActiveVaultId } from "../lib/stellar";

interface HeroSectionProps {
  vaultId: VaultId;
  activeVaultIdRef: RefObject<VaultId>;
  setVaultId: Dispatch<SetStateAction<VaultId>>;
  setVault: Dispatch<SetStateAction<LiveVaultState | null>>;
  setVenues: Dispatch<SetStateAction<VenueRiskInput[]>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  enterVaults: (targetTab?: VaultTabId) => void;
  openDocs: (chapter?: DocChapterId) => void;
  loading: boolean;
  vault: LiveVaultState | null;
  weightedApyBps: number;
  currency: string;
  activeVault: VaultRegistryEntry;
  compactNumbers: boolean;
  venues: VenueRiskInput[];
}

export function HeroSection({
  vaultId,
  activeVaultIdRef,
  setVaultId,
  setVault,
  setVenues,
  setLoading,
  enterVaults,
  openDocs,
  loading,
  vault,
  weightedApyBps,
  currency,
  activeVault,
  compactNumbers,
  venues,
}: HeroSectionProps) {
  return (
    <section className="mx-auto max-w-[1200px] px-4 pt-8 pb-10 sm:px-6">
      <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
          <div>
            <h1 className="text-4xl font-semibold leading-[1.04] tracking-[-0.04em] text-[var(--fg)] sm:text-[46px]">
              Good yield, without the homework.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[var(--fg-body)] sm:text-base">
              Deposit once. Vane compares the pools, moves your money when another is clearly
              better, and tests the exit before funding any of them.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {VAULT_LIST.map((v) => {
              const isSelected = v.id === vaultId;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    activeVaultIdRef.current = v.id;
                    setActiveVaultId(v.id);
                    setVaultId(v.id);
                    const cached = readCachedSnapshot(v.id);
                    if (cached) {
                      setVault(cached.vault);
                      setVenues(cached.venues);
                      setLoading(false);
                    }
                  }}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-xs transition-colors ${
                    isSelected
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--fg)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
                  }`}
                >
                  <span>{v.shareSymbol}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              size="lg"
              onClick={() => enterVaults()}
              className="transition-transform active:scale-[0.98]"
            >
              Launch App
              <ArrowRight className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={() => openDocs("overview")}
              className="transition-transform active:scale-[0.98]"
            >
              Read Docs
            </Button>
          </div>

          {/* 3 Clean Inline Metrics */}
          <div className="grid grid-cols-3 divide-x divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] font-mono tabular-nums">
            <div className="min-w-0 px-2.5 py-3 sm:p-4">
              <div className="truncate text-[10px] sm:text-[11px] text-[var(--muted)]">
                Est. Net APY
              </div>
              <div className="mt-1 whitespace-nowrap text-sm sm:text-lg font-semibold text-[var(--accent)]">
                <Skeleton loading={loading && !vault}>
                  {loading && !vault ? (
                    <span>...</span>
                  ) : (
                    <NumberTicker
                      value={weightedApyBps / 100}
                      decimals={2}
                      suffix="%"
                      startOnView={false}
                    />
                  )}
                </Skeleton>
              </div>
            </div>
            <div className="min-w-0 px-2.5 py-3 sm:p-4">
              <div className="truncate text-[10px] sm:text-[11px] text-[var(--muted)]">TVL</div>
              <div className="mt-1 whitespace-nowrap text-sm sm:text-lg font-semibold text-[var(--fg)]">
                <Skeleton loading={loading && !vault}>
                  {loading && !vault ? (
                    <span>...</span>
                  ) : vault && currency === "USD" ? (
                    <NumberTicker
                      value={vault.totalAssets / 10_000_000}
                      decimals={2}
                      prefix={activeVault.unitPrefix}
                      suffix={activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`}
                      locale="en-US"
                      startOnView={false}
                    />
                  ) : vault ? (
                    formatVaultAmount(vault.totalAssets, {
                      unitPrefix: activeVault.unitPrefix,
                      assetSymbol: activeVault.assetSymbol,
                      compact: compactNumbers,
                    })
                  ) : (
                    formatVaultAmount(0, {
                      unitPrefix: activeVault.unitPrefix,
                      assetSymbol: activeVault.assetSymbol,
                    })
                  )}
                </Skeleton>
              </div>
            </div>
            <div className="min-w-0 px-2.5 py-3 sm:p-4">
              <div className="truncate text-[10px] sm:text-[11px] text-[var(--muted)]">
                Active Venues
              </div>
              <div className="mt-1 whitespace-nowrap text-sm sm:text-lg font-semibold text-[var(--fg)]">
                <Skeleton loading={loading && venues.length === 0}>
                  {loading && venues.length === 0 ? (
                    <span>4</span>
                  ) : (
                    (() => {
                      const activeCount = venues.filter((v) => v.status === "Active").length;
                      return activeCount < venues.length
                        ? `${activeCount}/${venues.length}`
                        : String(venues.length);
                    })()
                  )}
                </Skeleton>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7">
          <HeroCircuitSvg
            venues={venues}
            activeVault={activeVault}
            totalAssets={vault?.totalAssets ?? 1}
            idlePct={
              vault && vault.totalAssets > 0
                ? (vault.idleAssets / vault.totalAssets) * 100
                : (vault?.idleBufferBps ?? 0) / 100
            }
          />
        </div>
      </div>
    </section>
  );
}
