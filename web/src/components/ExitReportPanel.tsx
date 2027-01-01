import { useCallback, useEffect, useRef, useState } from "react";
import { NETWORK_CONFIG, VAULTS, type VaultId } from "../lib/config";
import { formatVaultAmount, type VenueRiskInput } from "../lib/risk";
import { fetchExitReport, type ExitReport } from "../lib/stellar";

export function ExitReportPanel({
  vaultId,
  venues,
}: {
  vaultId: VaultId;
  venues: VenueRiskInput[];
}) {
  const [report, setReport] = useState<ExitReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [running, setRunning] = useState(false);
  const vault = VAULTS[vaultId];
  const amount = (raw: number) =>
    formatVaultAmount(raw, { unitPrefix: vault.unitPrefix, assetSymbol: vault.assetSymbol });

  const venueName = (id: string) => venues.find((v) => v.id === id)?.name ?? id.slice(0, 8);

  const latest = useRef(0);
  const run = useCallback(
    async () => {
      const id = ++latest.current;
      const isCurrent = () => id === latest.current;
      setRunning(true);
      setFailed(false);
      setReport(null);
      try {
        const next = await fetchExitReport(vaultId);
        if (isCurrent()) setReport(next);
      } catch {
        if (isCurrent()) setFailed(true);
      } finally {
        if (isCurrent()) setRunning(false);
      }
    },
    [vaultId]
  );

  useEffect(() => {
    const runs = latest;
    void run();
    return () => {
      runs.current++;
    };
  }, [run]);

  return (
    <div data-testid="exit-report" aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <div className="text-2xl font-medium text-[#EFEBE5]">
            {report
              ? `${(report.coverageBps / 100).toFixed(2)}% of ${vault.shareSymbol} can leave right now`
              : failed
                ? "The exit test did not finish"
                : "Withdrawing from every venue..."}
          </div>
          <p className="mt-2 text-sm text-[#ABA398]">
            {failed
              ? "The network did not answer, or a venue is down. Try again."
              : "The contract withdraws the whole position from each venue, counts what comes back, then undoes it. No wallet needed."}
          </p>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={() => void run()}
          className="rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {running ? "Testing..." : "Test again"}
        </button>
      </div>

      {report && (
        <>
          <div className="mt-6 overflow-x-auto">
            <table className="w-full min-w-[480px] text-left font-mono text-xs tabular-nums text-[#EFEBE5]">
              <thead className="text-[#ABA398]">
                <tr>
                  <th className="pb-2 font-normal">Where the money is</th>
                  <th className="pb-2 text-right font-normal">On the books</th>
                  <th className="pb-2 text-right font-normal">Comes back</th>
                  <th className="pb-2 text-right font-normal">Share</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-[var(--band-line)]">
                  <td className="py-2.5">Cash in the vault</td>
                  <td className="py-2.5 text-right">{amount(report.idle)}</td>
                  <td className="py-2.5 text-right">{amount(report.idle)}</td>
                  <td className="py-2.5 text-right">100.00%</td>
                </tr>
                {report.legs.map((leg) => (
                  <tr key={leg.adapter} className="border-t border-[var(--band-line)]">
                    <td className="py-2.5">
                      {venueName(leg.adapter)}
                    </td>
                    <td className="py-2.5 text-right">{amount(leg.claimed)}</td>
                    <td className="py-2.5 text-right">{amount(leg.recoverable)}</td>
                    <td
                      className={`py-2.5 text-right ${
                        leg.refusal || (leg.claimed > 0 && leg.recoverableBps < report.minExitBps)
                          ? "font-semibold text-[var(--danger)]"
                          : ""
                      }`}
                    >
                      {leg.claimed > 0 ? `${(leg.recoverableBps / 100).toFixed(2)}%` : leg.refusal ? "Refused" : "Not funded"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {report.legs.map(
            (leg) =>
              leg.refusal && (
                <p key={leg.adapter} className="mt-4 text-sm text-[#EFEBE5]">
                  {venueName(leg.adapter)} was refused. The vault tested {amount(leg.refusal.amount)} and{" "}
                  {(leg.refusal.recoveredBps / 100).toFixed(2)}% came back, so it sent nothing.{" "}
                  <a
                    className="text-[var(--accent)] underline-offset-2 hover:underline"
                    href={`${NETWORK_CONFIG.testnet.explorerTxBase}${leg.refusal.txHash}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    See the refusal, {new Date(leg.refusal.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC
                  </a>
                </p>
              )
          )}
          <p className="mt-4 text-xs text-[#ABA398]">
            A venue gets new money only if this test returns at least{" "}
            {(report.minExitBps / 100).toFixed(2)}%. Otherwise the money stays in cash.{" "}
            <a
              className="text-[var(--accent)] underline-offset-2 hover:underline"
              href={`${NETWORK_CONFIG.testnet.explorerContractBase}${vault.routerId}`}
              target="_blank"
              rel="noreferrer"
            >
              View the contract
            </a>
          </p>
        </>
      )}
    </div>
  );
}
