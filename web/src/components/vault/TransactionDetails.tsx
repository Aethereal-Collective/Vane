import { SPRING_SWAP } from "@/lib/ease";
import { ChevronDown } from "lucide-react";
import { motion } from "motion/react";
import type { Dispatch, SetStateAction } from "react";
import type { VaultRegistryEntry } from "../../lib/config";
import type { ActionTab } from "../VaultActionPanel";

interface TransactionDetailsProps {
  showDetails: boolean;
  setShowDetails: Dispatch<SetStateAction<boolean>>;
  activeVault: VaultRegistryEntry;
  sharePriceRatio: number;
  setSlippageBps: ((bps: number) => void) | undefined;
  slippageBps: number;
  tab: ActionTab;
  withdrawUnit: "assets" | "shares";
  estSharesBurned: number;
  partnerId: number;
  estSharesOut: number;
  withdrawAssetsUsd: number;
}

export function TransactionDetails({
  showDetails,
  setShowDetails,
  activeVault,
  sharePriceRatio,
  setSlippageBps,
  slippageBps,
  tab,
  withdrawUnit,
  estSharesBurned,
  partnerId,
  estSharesOut,
  withdrawAssetsUsd,
}: TransactionDetailsProps) {
  const slipFactor = 1 - slippageBps / 10_000;
  const minSharesOut = estSharesOut * slipFactor;
  const minAssetsOut = withdrawAssetsUsd * slipFactor;

  return (
    <div className="t-acc pt-1" data-open={showDetails ? "true" : "false"}>
      <button
        type="button"
        aria-expanded={showDetails}
        onClick={() => setShowDetails((v) => !v)}
        className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--muted)] transition-colors hover:text-[var(--fg)]"
      >
        {showDetails ? "Show less" : "Show more"}
        <span className="t-acc-chevron">
          <ChevronDown className="h-3 w-3" />
        </span>
      </button>

      <div className="t-acc-panel">
        <div className="t-acc-panel-inner">
          <div className="mt-2.5 space-y-2.5 border-t border-[var(--border)] pt-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--muted)]">Exchange Rate</span>
              <span className="font-mono text-[var(--fg)] tabular-nums">
                1 {activeVault.shareSymbol} = {activeVault.unitPrefix}
                {sharePriceRatio.toFixed(4)}
                {activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--muted)]">Max Slippage</span>
              <div className="flex items-center gap-1">
                {[10, 50, 100].map((bps) => (
                  <button
                    key={bps}
                    type="button"
                    onClick={() => setSlippageBps?.(bps)}
                    className={`relative rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                      slippageBps === bps
                        ? "border-[var(--accent)] font-semibold text-[var(--fg)]"
                        : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--fg)]"
                    }`}
                  >
                    {slippageBps === bps && (
                      <motion.span
                        layoutId="slippage-active-pill"
                        transition={SPRING_SWAP}
                        className="absolute inset-0 rounded-[5px] bg-[var(--accent-soft)]"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">{(bps / 100).toFixed(1)}%</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--muted)]">
                {tab === "withdraw" && withdrawUnit === "assets"
                  ? "Max Shares Burned"
                  : "Min. Received"}
              </span>
              <span className="font-mono font-medium text-[var(--fg)] tabular-nums">
                {tab === "deposit"
                  ? `${minSharesOut.toFixed(4)} ${activeVault.shareSymbol}`
                  : tab === "withdraw" && withdrawUnit === "assets"
                    ? `${(estSharesBurned * (1 + slippageBps / 10_000)).toFixed(4)} ${activeVault.shareSymbol}`
                    : `${activeVault.unitPrefix}${minAssetsOut.toFixed(2)} ${activeVault.assetSymbol}`}
              </span>
            </div>
            {partnerId > 0 && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Partner Attribution</span>
                <span className="font-mono font-medium text-[var(--accent)]">#{partnerId}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
