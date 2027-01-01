export interface SafetyAlertItem {
  severity: "critical" | "warning" | "info";
  title: string;
  detail: string;
}

export interface PegGuardStatus {
  priceUsd: number;
  twapUsd: number;
  updatedAt: number;
  ageSecs: number;
  healthy: boolean;
  reason?: string;
}

export interface OracleFeedsStatus {
  contractId: string;
  usdcUsd: number | null;
  xlmUsd: number | null;
  eurcUsd: number | null;
  updatedAt: number;
  ageSecs: number;
  /** Null when the price could not be read. */
  usdcInPeg: boolean | null;
  eurcInRange: boolean | null;
}

export interface IssuerAssetFlags {
  assetSymbol: "USDC" | "XLM" | "EURC";
  issuer: string | null;
  isNative: boolean;
  authRequired: boolean;
  authRevocable: boolean;
  authImmutable: boolean;
  authClawbackEnabled: boolean;
  clawbackSafe: boolean;
}

export interface TtlHealthStatus {
  minRemainingLedgers: number;
  minRemainingDays: number;
  checkedContracts: number;
  healthy: boolean;
}

export interface LiveSafetyAlertReport {
  routerId: string;
  network: string;
  checkedAt: string;
  latestLedger: number;
  paused: boolean;
  lastRebalanceTs: number;
  isolatedVenues: string[];
  pendingTimelocks: Array<{ type: "upgrade" | "cap"; label: string; executableAt: number }>;
  pegGuard: PegGuardStatus | null;
  oracleFeeds?: OracleFeedsStatus | null;
  issuerFlags?: IssuerAssetFlags[];
  ttlHealth: TtlHealthStatus | null;
  roleSeparation: {
    distinctRoleCount: number;
    allRolesSeparated: boolean;
    owner: string;
    curator: string;
    allocator: string;
    guardian: string;
  };
  mainnetReadiness: {
    roleMultisigSeparated: boolean;
    externalAuditCompleted: boolean;
  };
  alerts: SafetyAlertItem[];
}

export function buildSafetyAlertsReport(input: {
  routerId: string;
  latestLedger: number;
  paused: boolean;
  lastRebalanceTs: number;
  isolatedVenues: string[];
  pendingTimelocks: Array<{ type: "upgrade" | "cap"; label: string; executableAt: number }>;
  pegGuard?: PegGuardStatus | null;
  oracleFeeds?: OracleFeedsStatus | null;
  issuerFlags?: IssuerAssetFlags[];
  ttlHealth?: TtlHealthStatus | null;
  roles: { owner: string; curator: string; allocator: string; guardian: string };
  sharePrice?: number;
  highWaterMark?: number;
  /** Checks that got no answer. A check that did not run is never reported as passed. */
  unchecked?: string[];
}): LiveSafetyAlertReport {
  const alerts: SafetyAlertItem[] = [];
  if (input.paused) {
    alerts.push({
      severity: "critical",
      title: "Vault deposits paused",
      detail: "Safety circuit breaker is active. Withdrawals remain open.",
    });
  }
  const drop =
    input.sharePrice && input.highWaterMark ? 1 - input.sharePrice / input.highWaterMark : 0;
  if (drop >= 0.01) {
    alerts.push({
      severity: drop >= 0.05 ? "critical" : "warning",
      title: `Share price is ${(drop * 100).toFixed(1)}% below its peak`,
      detail:
        "The venues are worth less than before. Withdrawing now returns the current value, not the peak.",
    });
  }
  if (input.pegGuard && !input.pegGuard.healthy) {
    alerts.push({
      severity: "critical",
      title: "USDC peg guard triggered",
      detail:
        input.pegGuard.reason ||
        `USDC oracle price $${input.pegGuard.priceUsd.toFixed(4)} outside safe $0.985-$1.015 bounds.`,
    });
  }
  if (input.oracleFeeds && input.oracleFeeds.eurcUsd !== null && !input.oracleFeeds.eurcInRange) {
    alerts.push({
      severity: "warning",
      title: "EURC oracle range alert",
      detail: `EURC oracle price $${input.oracleFeeds.eurcUsd.toFixed(4)} outside expected $0.80-$1.40 band.`,
    });
  }
  for (const f of input.issuerFlags ?? []) {
    if (f.authClawbackEnabled) {
      alerts.push({
        severity: "critical",
        title: "Stellar issuer clawback enabled",
        detail: `${f.assetSymbol} issuer has AUTH_CLAWBACK_ENABLED active on Stellar.`,
      });
    }
  }
  if (input.ttlHealth && input.ttlHealth.minRemainingLedgers < 120_960) {
    alerts.push({
      severity: input.ttlHealth.minRemainingLedgers < 34_560 ? "critical" : "warning",
      title: "Contract storage TTL approaching archival",
      detail: `Minimum remaining contract TTL is ${input.ttlHealth.minRemainingLedgers.toLocaleString()} ledgers (~${input.ttlHealth.minRemainingDays} days). Extend rent promptly.`,
    });
  }
  for (const name of input.isolatedVenues) {
    alerts.push({
      severity: "warning",
      title: `${name} isolated`,
      detail: "New deposits into this pool are blocked while existing funds wind down safely.",
    });
  }
  for (const tl of input.pendingTimelocks) {
    alerts.push({
      severity: "warning",
      title: "24-hour exit window active",
      detail: tl.label,
    });
  }

  const roleAddrs = [
    input.roles.owner,
    input.roles.curator,
    input.roles.allocator,
    input.roles.guardian,
  ].filter(Boolean);
  const distinctRoleCount = new Set(roleAddrs).size;
  const allRolesSeparated = distinctRoleCount === 4;

  if (input.unchecked && input.unchecked.length > 0) {
    alerts.push({
      severity: "warning",
      title: "Some checks could not run",
      detail: `No answer for: ${[...new Set(input.unchecked)].join(", ")}. Treat these as unknown, not as healthy.`,
    });
  }

  if (alerts.length === 0) {
    alerts.push({
      severity: "info",
      title: "All active pools healthy",
      detail: "No pause, no isolated venue, no share price drop, and no queued limit increase.",
    });
  }

  return {
    routerId: input.routerId,
    network: "stellar:testnet",
    checkedAt: new Date().toISOString(),
    latestLedger: input.latestLedger,
    paused: input.paused,
    lastRebalanceTs: input.lastRebalanceTs,
    isolatedVenues: input.isolatedVenues,
    pendingTimelocks: input.pendingTimelocks,
    pegGuard: input.pegGuard ?? null,
    oracleFeeds: input.oracleFeeds ?? null,
    issuerFlags: input.issuerFlags ?? [],
    ttlHealth: input.ttlHealth ?? null,
    roleSeparation: {
      distinctRoleCount,
      allRolesSeparated,
      ...input.roles,
    },
    mainnetReadiness: {
      roleMultisigSeparated: allRolesSeparated,
      externalAuditCompleted: false,
    },
    alerts,
  };
}
