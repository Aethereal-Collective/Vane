import { Bell } from "lucide-react";
import { Skeleton } from "skullet/react";
import { Badge } from "../ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";

interface SafetyAlertsCardProps {
  alertReport: {
    latestLedger: number;
    lastRebalanceTs: number;
    pendingTimelocks: Array<{ label: string }>;
    roleSeparation: { distinctRoleCount: number };
    mainnetReadiness: { roleMultisigSeparated: boolean; externalAuditCompleted: boolean };
    alerts: Array<{ severity: "critical" | "warning" | "info"; title: string; detail: string }>;
    pegGuard?: {
      priceUsd: number;
      twapUsd: number;
      updatedAt: number;
      ageSecs: number;
      healthy: boolean;
      reason?: string;
    } | null;
    oracleFeeds?: {
      contractId: string;
      usdcUsd: number | null;
      xlmUsd: number | null;
      eurcUsd: number | null;
      updatedAt: number;
      ageSecs: number;
      usdcInPeg: boolean | null;
      eurcInRange: boolean | null;
    } | null;
    issuerFlags?: Array<{
      assetSymbol: "USDC" | "XLM" | "EURC";
      issuer: string | null;
      isNative: boolean;
      authRequired: boolean;
      authRevocable: boolean;
      authImmutable: boolean;
      authClawbackEnabled: boolean;
      clawbackSafe: boolean;
    }>;
    ttlHealth?: {
      minRemainingLedgers: number;
      minRemainingDays: number;
      checkedContracts: number;
      healthy: boolean;
    } | null;
  } | null;
}

export function SafetyAlertsCard({ alertReport }: SafetyAlertsCardProps) {
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-[var(--accent)]" />
          <CardTitle className="text-base">Live safety alerts and status</CardTitle>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
          {alertReport && (
            <span className="text-[var(--muted)]">
              Ledger #{alertReport.latestLedger.toLocaleString()}
            </span>
          )}
          <a
            href="https://discord.gg/aethereal"
            target="_blank"
            rel="noreferrer"
            className="text-[var(--accent)] underline"
          >
            Join Discord for live alerts
          </a>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 p-5">
        {alertReport ? (
          <>
            <div className="space-y-2">
              {alertReport.alerts.map((a, idx) => (
                <div
                  key={`${a.title}-${idx}`}
                  className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[var(--fg)]">{a.title}</div>
                    <div className="mt-0.5 text-[var(--fg-body)]">{a.detail}</div>
                  </div>
                  <Badge
                    variant={
                      a.severity === "critical"
                        ? "danger"
                        : a.severity === "warning"
                          ? "warning"
                          : "positive"
                    }
                    className="font-mono text-[10px]"
                  >
                    {a.severity === "critical"
                      ? "Action needed"
                      : a.severity === "warning"
                        ? "Watch"
                        : "Healthy"}
                  </Badge>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-[var(--border)] pt-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
                <div className="text-[var(--muted)]">Reflector SEP-40 Oracle</div>
                <div
                  className={`mt-1 font-mono font-semibold ${
                    alertReport.pegGuard && !alertReport.pegGuard.healthy
                      ? "text-[var(--danger)]"
                      : "text-[var(--fg)]"
                  }`}
                >
                  {alertReport.pegGuard
                    ? `$${alertReport.pegGuard.priceUsd.toFixed(4)} USDC (${
                        alertReport.pegGuard.healthy ? "Healthy" : "Depeg alert"
                      })`
                    : "Oracle checking"}
                </div>
                {alertReport.oracleFeeds &&
                  (alertReport.oracleFeeds.xlmUsd !== null ||
                    alertReport.oracleFeeds.eurcUsd !== null) && (
                    <div className="mt-1 font-mono text-[11px] text-[var(--muted)] tabular-nums">
                      {alertReport.oracleFeeds.xlmUsd !== null
                        ? `XLM $${alertReport.oracleFeeds.xlmUsd.toFixed(4)}`
                        : ""}
                      {alertReport.oracleFeeds.xlmUsd !== null &&
                      alertReport.oracleFeeds.eurcUsd !== null
                        ? " · "
                        : ""}
                      {alertReport.oracleFeeds.eurcUsd !== null
                        ? `EURC $${alertReport.oracleFeeds.eurcUsd.toFixed(4)}`
                        : ""}
                    </div>
                  )}
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
                <div className="text-[var(--muted)]">Stellar Issuer Flags (Clawback)</div>
                {alertReport.issuerFlags && alertReport.issuerFlags.length > 0 ? (
                  (() => {
                    const clawbackCount = alertReport.issuerFlags.filter(
                      (f) => f.authClawbackEnabled,
                    ).length;
                    return (
                      <>
                        <div
                          className={`mt-1 font-mono font-semibold ${
                            clawbackCount > 0 ? "text-[var(--danger)]" : "text-[var(--positive)]"
                          }`}
                        >
                          {clawbackCount}/{alertReport.issuerFlags.length} Clawback Enabled (
                          {clawbackCount === 0 ? "Safe" : "Risk"})
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-[var(--muted)]">
                          {alertReport.issuerFlags
                            .map((f) => {
                              if (f.isNative) return `${f.assetSymbol} Native`;
                              if (f.authClawbackEnabled) return `${f.assetSymbol} Clawback`;
                              if (f.authRevocable) return `${f.assetSymbol} Revocable`;
                              return `${f.assetSymbol} Clear`;
                            })
                            .join(" · ")}
                        </div>
                      </>
                    );
                  })()
                ) : (
                  <div className="mt-1 font-mono font-semibold text-[var(--fg)]">
                    Checking Horizon
                  </div>
                )}
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
                <div className="text-[var(--muted)]">Contract storage TTL</div>
                <div
                  className={`mt-1 font-mono font-semibold ${
                    alertReport.ttlHealth && !alertReport.ttlHealth.healthy
                      ? "text-[var(--warning)]"
                      : "text-[var(--fg)]"
                  }`}
                >
                  {alertReport.ttlHealth
                    ? `~${alertReport.ttlHealth.minRemainingDays} days (${
                        alertReport.ttlHealth.healthy ? "Healthy" : "Extend rent"
                      })`
                    : "Checking ledgers"}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
                <div className="text-[var(--muted)]">24-hour exit window</div>
                <div className="mt-1 font-mono font-semibold text-[var(--fg)]">
                  {alertReport.pendingTimelocks.length > 0
                    ? `${alertReport.pendingTimelocks.length} active notice`
                    : "No pending limit hikes"}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
                <div className="text-[var(--muted)]">Role separation</div>
                <div className="mt-1 font-mono font-semibold text-[var(--fg)]">
                  {alertReport.mainnetReadiness.roleMultisigSeparated
                    ? "4 separate keys"
                    : `${alertReport.roleSeparation.distinctRoleCount} of 4 keys distinct`}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
                <div className="text-[var(--muted)]">External security audit</div>
                <div className="mt-1 font-mono font-semibold text-[var(--warning)]">
                  {alertReport.mainnetReadiness.externalAuditCompleted
                    ? "Completed"
                    : "Not done yet"}
                </div>
              </div>
            </div>
          </>
        ) : (
          <Skeleton loading={true}>
            <div className="space-y-2.5">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-xs">
                Guardian alert status check in progress across all active venues
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-xs">
                Mainnet readiness checklist loading verification telemetry
              </div>
            </div>
          </Skeleton>
        )}
      </CardContent>
    </Card>
  );
}
