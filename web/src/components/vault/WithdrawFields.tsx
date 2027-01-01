import { compactNumber } from "@/lib/utils";
import type { VaultRegistryEntry } from "../../lib/config";
import { formatVaultAmount } from "../../lib/risk";
import type { LiveVaultState } from "../../lib/stellar";

interface WithdrawFieldsProps {
  isSyncWithdraw: boolean;
  freeLiquidityUsd: number;
  activeVault: VaultRegistryEntry;
  withdrawAssetsUsd: number;
  estSharesBurned: number;
  vault: LiveVaultState | null;
  withdrawQueueSteps: {
    steps: { label: string; exitProfile: string; drawnUsd: number; availableUsd: number }[];
    asyncRemainderUsd: number;
  };
  idleUsd: number;
}

export function WithdrawFields({
  isSyncWithdraw,
  freeLiquidityUsd,
  activeVault,
  withdrawAssetsUsd,
  estSharesBurned,
  vault,
  withdrawQueueSteps,
  idleUsd,
}: WithdrawFieldsProps) {
  const isIdleOnlyWithdraw = withdrawAssetsUsd <= idleUsd;

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[var(--muted)]">Settlement</span>
        <span
          className={`font-mono font-semibold ${
            isSyncWithdraw ? "text-[var(--positive)]" : "text-[var(--warning)]"
          }`}
        >
          {isIdleOnlyWithdraw
            ? "Instant (Idle Buffer)"
            : isSyncWithdraw
              ? "Instant (Buffer + Liquid Venues)"
              : "Async Queue"}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[var(--muted)]">Instant Free Liquidity</span>
        <span className="font-mono font-medium text-[var(--fg)] tabular-nums">
          {formatVaultAmount(freeLiquidityUsd * 10_000_000, {
            unitPrefix: activeVault.unitPrefix,
            assetSymbol: activeVault.assetSymbol,
          })}
        </span>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-[var(--muted)]">Liquidity Depth Coverage</span>
          <span className="font-mono text-[var(--fg-body)] tabular-nums">
            {freeLiquidityUsd > 0
              ? `${Math.min(100, (withdrawAssetsUsd / freeLiquidityUsd) * 100).toFixed(1)}% of instant pool`
              : "Async Queue"}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
          <div
            className={`h-full transition-all duration-200 ${
              isIdleOnlyWithdraw
                ? "bg-[var(--positive)]"
                : isSyncWithdraw
                  ? "bg-[var(--accent)]"
                  : "bg-[var(--warning)]"
            }`}
            style={{
              width: `${
                freeLiquidityUsd > 0
                  ? Math.min(100, Math.max(4, (withdrawAssetsUsd / freeLiquidityUsd) * 100))
                  : 100
              }%`,
            }}
          />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[var(--muted)]">Est. Shares Burned</span>
        <span className="font-mono font-medium text-[var(--fg)] tabular-nums">
          {estSharesBurned >= 1_000_000
            ? `${compactNumber(estSharesBurned)} ${activeVault.shareSymbol}`
            : `${estSharesBurned.toFixed(4)} ${activeVault.shareSymbol}`}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[var(--muted)]">Vault Idle Buffer</span>
        <span className="font-mono font-medium text-[var(--fg-body)] tabular-nums">
          {formatVaultAmount(vault?.idleAssets ?? 0, {
            unitPrefix: activeVault.unitPrefix,
            assetSymbol: activeVault.assetSymbol,
          })}
        </span>
      </div>
      {withdrawQueueSteps.steps.length > 0 && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-[var(--fg)]">Withdraw Queue (Unwind Order)</span>
            <span className="font-mono text-[10px] text-[var(--muted)]">
              {withdrawQueueSteps.asyncRemainderUsd > 0 ? "Partial Async" : "100% Sync"}
            </span>
          </div>
          {withdrawQueueSteps.steps.slice(0, 4).map((s, idx) => (
            <div
              key={s.label}
              className="flex items-center justify-between font-mono text-[11px] tabular-nums"
            >
              <span className="truncate text-[var(--fg-body)]">
                #{idx} {s.label}{" "}
                <span className="text-[10px] text-[var(--muted)]">({s.exitProfile})</span>
              </span>
              <span
                className={
                  s.drawnUsd > 0 ? "text-[var(--accent)] font-medium" : "text-[var(--muted)]"
                }
              >
                {s.drawnUsd > 0
                  ? `-${activeVault.unitPrefix}${s.drawnUsd.toFixed(2)}${activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`}`
                  : `${activeVault.unitPrefix}${s.availableUsd.toFixed(0)}${activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`} avail`}
              </span>
            </div>
          ))}
          {withdrawQueueSteps.asyncRemainderUsd > 0 && (
            <div className="flex items-center justify-between border-t border-[var(--border)] pt-1 font-mono text-[11px] text-[var(--warning)] tabular-nums">
              <span>Async Queue Remainder</span>
              <span>
                {activeVault.unitPrefix}
                {withdrawQueueSteps.asyncRemainderUsd.toFixed(2)}
                {activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`}
              </span>
            </div>
          )}
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[var(--muted)]">Fee</span>
        <span className="font-mono font-medium text-[var(--fg)]">0%</span>
      </div>
    </>
  );
}
