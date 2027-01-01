import { NumberTicker } from "@/components/motion/number-ticker";
import { compactNumber } from "@/lib/utils";
import type { Dispatch, SetStateAction } from "react";
import { Skeleton } from "skullet/react";
import type { VaultRegistryEntry } from "../../lib/config";
import { formatApy, formatVaultAmount } from "../../lib/risk";
import type { SmartRouteBundle, SmartRouteCandidate } from "../../lib/smartRouter";
import { Checkbox } from "../ui/checkbox";

interface DepositFieldsProps {
  isZapMode: boolean;
  routesLoading: boolean;
  activeRoute: SmartRouteCandidate | null;
  payVault: VaultRegistryEntry;
  activeVault: VaultRegistryEntry;
  routeBundle: SmartRouteBundle | null;
  amountNum: number;
  setShowRoutes: Dispatch<SetStateAction<boolean>>;
  showRoutes: boolean;
  setSelectedRouteId: Dispatch<SetStateAction<string | null>>;
  highImpactConfirmed: boolean;
  setHighImpactConfirmed: Dispatch<SetStateAction<boolean>>;
  quoteLoading: boolean;
  estSharesOut: number;
  blendedApyBps: number;
  currency: string;
}

export function DepositFields({
  isZapMode,
  routesLoading,
  activeRoute,
  payVault,
  activeVault,
  routeBundle,
  amountNum,
  setShowRoutes,
  showRoutes,
  setSelectedRouteId,
  highImpactConfirmed,
  setHighImpactConfirmed,
  quoteLoading,
  estSharesOut,
  blendedApyBps,
  currency,
}: DepositFieldsProps) {
  const effectiveSwappedAssets =
    isZapMode && activeRoute ? activeRoute.amountOut / 10_000_000 : amountNum;
  const estAnnualYieldUsd = (effectiveSwappedAssets * blendedApyBps) / 10_000;

  return (
    <>
      {isZapMode && (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--muted)]">Best Route</span>
            <Skeleton loading={Boolean(routesLoading && !activeRoute)}>
              <div className="flex items-center gap-1.5">
                <span className="font-mono font-medium text-[var(--fg)]">
                  {activeRoute
                    ? activeRoute.pathLabel
                    : `${payVault.assetSymbol} -> ${activeVault.assetSymbol}`}
                </span>
                {activeRoute?.isBestReturn && (
                  <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent)]">
                    Best Return
                  </span>
                )}
                {routeBundle &&
                  routeBundle.savingsVsRunnerUpPct >= 0.1 &&
                  activeRoute?.isBestReturn && (
                    <span className="rounded bg-[var(--positive-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--positive)]">
                      +{routeBundle.savingsVsRunnerUpPct.toFixed(1)}%
                    </span>
                  )}
              </div>
            </Skeleton>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--muted)]">Est. Output</span>
            <Skeleton loading={Boolean(routesLoading && !activeRoute)}>
              <span className="font-mono font-medium text-[var(--fg)] tabular-nums">
                {activeRoute
                  ? formatVaultAmount(activeRoute.amountOut, {
                      unitPrefix: activeVault.unitPrefix,
                      assetSymbol: activeVault.assetSymbol,
                      preserveNative: true,
                    })
                  : amountNum > 0
                    ? formatVaultAmount(1_000_000_000, {
                        unitPrefix: activeVault.unitPrefix,
                        assetSymbol: activeVault.assetSymbol,
                        preserveNative: true,
                      })
                    : formatVaultAmount(0, {
                        unitPrefix: activeVault.unitPrefix,
                        assetSymbol: activeVault.assetSymbol,
                        preserveNative: true,
                      })}
              </span>
            </Skeleton>
          </div>
          {activeRoute && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--muted)]">Price Impact</span>
              <div className="flex items-center gap-2">
                <span
                  className={`font-mono font-medium tabular-nums ${
                    activeRoute.impactSeverity === "critical"
                      ? "text-[var(--danger)]"
                      : activeRoute.impactSeverity === "high"
                        ? "text-[var(--warning)]"
                        : activeRoute.impactSeverity === "low"
                          ? "text-[var(--positive)]"
                          : "text-[var(--fg)]"
                  }`}
                >
                  {activeRoute.impactUnknown
                    ? "Unknown"
                    : `${activeRoute.priceImpactPct.toFixed(2)}%`}
                </span>
                {routeBundle && routeBundle.routes.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setShowRoutes((v) => !v)}
                    className="font-mono text-[11px] font-medium text-[var(--accent)] hover:underline"
                  >
                    {showRoutes ? "Hide routes" : `Compare ${routeBundle.routes.length} routes`}
                  </button>
                )}
              </div>
            </div>
          )}

          {showRoutes && routeBundle && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 space-y-1.5">
              {routeBundle.routes.map((route) => {
                const isSelected = activeRoute?.id === route.id;
                return (
                  <button
                    key={route.id}
                    type="button"
                    onClick={() => setSelectedRouteId(route.id)}
                    className={`w-full rounded-md border p-2 text-left transition-colors ${
                      isSelected
                        ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                        : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--fg)]/30"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-[var(--fg)]">
                        {route.label}
                      </span>
                      <div className="flex items-center gap-1">
                        {route.tags.slice(0, 2).map((tag) => (
                          <span
                            key={tag}
                            className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                              tag === "Best Return"
                                ? "bg-[var(--accent)] text-[var(--btn-ink)]"
                                : tag === "Lowest Impact"
                                  ? "bg-[var(--positive-soft)] text-[var(--positive)]"
                                  : tag === "Native SDEX"
                                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                                    : "bg-[var(--surface-subtle)] text-[var(--muted)]"
                            }`}
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                      <span className="text-[var(--muted)]">{route.pathLabel}</span>
                      <span className="font-medium text-[var(--fg)]">
                        {formatVaultAmount(route.amountOut, {
                          unitPrefix: activeVault.unitPrefix,
                          assetSymbol: activeVault.assetSymbol,
                          preserveNative: true,
                        })}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--muted)] tabular-nums">
                      <span>
                        Impact:{" "}
                        {route.impactUnknown ? "Unknown" : `${route.priceImpactPct.toFixed(2)}%`}
                      </span>
                      <span>
                        {(route.estimatedShares / 10_000_000).toFixed(4)} {activeVault.shareSymbol}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          {activeRoute && (
            <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
              <span>Execution</span>
              <span className="font-mono">
                {activeRoute.kind === "sdex" ? "2-TX: SDEX swap + vault deposit" : "1-TX atomic"}
              </span>
            </div>
          )}

          {activeRoute?.impactSeverity === "high" && (
            <div className="rounded-lg border border-[var(--warning)]/35 bg-[var(--warning)]/10 px-2.5 py-2 text-[11px] text-[var(--warning)]">
              Moderate-to-high price impact ({activeRoute.priceImpactPct.toFixed(2)}%). Review route
              output before confirming.
            </div>
          )}

          {activeRoute?.impactSeverity === "critical" && (
            <div className="rounded-lg border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-2.5 py-2 text-[11px] text-[var(--danger)] space-y-1.5">
              <div>
                {activeRoute.impactUnknown
                  ? "The price impact of this route could not be measured. Check the output amount before you confirm."
                  : `High price impact (${activeRoute.priceImpactPct.toFixed(2)}%) due to pool depth. Lower trade size or confirm to proceed.`}
              </div>
              <label className="flex items-center gap-2 cursor-pointer font-medium text-[var(--fg)]">
                <Checkbox
                  checked={highImpactConfirmed}
                  onCheckedChange={(v) => setHighImpactConfirmed(v === true)}
                  className="h-3.5 w-3.5"
                />
                <span>I accept the price impact on this route</span>
              </label>
            </div>
          )}
        </>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[var(--muted)]">Est. Shares</span>
        <Skeleton loading={Boolean(quoteLoading || (isZapMode && routesLoading))}>
          <span className="font-mono font-medium text-[var(--fg)] tabular-nums">
            {quoteLoading || (isZapMode && routesLoading) ? (
              `100.0000 ${activeVault.shareSymbol}`
            ) : estSharesOut >= 1_000_000 ? (
              `${compactNumber(estSharesOut)} ${activeVault.shareSymbol}`
            ) : (
              <NumberTicker
                value={estSharesOut}
                decimals={4}
                suffix={` ${activeVault.shareSymbol}`}
                startOnView={false}
              />
            )}
          </span>
        </Skeleton>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[var(--muted)]">Est. Annual Yield ({formatApy(blendedApyBps)})</span>
        <span className="font-mono font-semibold text-[var(--accent)] tabular-nums">
          {currency !== "USD" || estAnnualYieldUsd >= 1_000_000 ? (
            `+${formatVaultAmount(Math.round(estAnnualYieldUsd * 10_000_000), {
              unitPrefix: activeVault.unitPrefix,
              assetSymbol: activeVault.assetSymbol,
              compact: estAnnualYieldUsd >= 1_000_000,
            })} / yr`
          ) : (
            <NumberTicker
              value={estAnnualYieldUsd}
              decimals={2}
              prefix={activeVault.unitPrefix ? `+${activeVault.unitPrefix}` : "+"}
              suffix={activeVault.unitPrefix ? " / yr" : ` ${activeVault.assetSymbol} / yr`}
              startOnView={false}
            />
          )}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[var(--muted)]">Projected (1D / 30D)</span>
        <span className="font-mono text-[var(--fg-body)] tabular-nums">
          +
          {formatVaultAmount(Math.round((estAnnualYieldUsd / 365) * 10_000_000), {
            unitPrefix: activeVault.unitPrefix,
            assetSymbol: activeVault.assetSymbol,
          })}{" "}
          / +
          {formatVaultAmount(Math.round((estAnnualYieldUsd / 12) * 10_000_000), {
            unitPrefix: activeVault.unitPrefix,
            assetSymbol: activeVault.assetSymbol,
          })}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[var(--muted)]">Fee</span>
        <span className="font-mono font-medium text-[var(--fg)]">0%</span>
      </div>
    </>
  );
}
