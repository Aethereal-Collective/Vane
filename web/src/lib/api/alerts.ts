import { Address, rpc as SorobanRpc } from "@stellar/stellar-sdk";
import { withRpcRetry } from "../rpcRetry.js";
import { readContract } from "../soroban/read.js";
import { buildSafetyAlertsReport, type LiveSafetyAlertReport } from "./alert-report.js";
import { readIssuerFlags, readPriceFeeds, readTtlHealth } from "./alert-sources.js";
import { DEFAULT_HORIZON_URL, DEFAULT_RPC_URL } from "./constants.js";
import { parseStatus } from "./exposure.js";
import { resolveVaultParam } from "./vaults.js";

export async function fetchLiveSafetyAlerts(
  env: Record<string, string | undefined> = {},
  vaultParam?: string,
): Promise<
  | { status: 200; body: LiveSafetyAlertReport }
  | { status: 503; body: { error: string; detail: string; routerId: string } }
> {
  const routerId = resolveVaultParam(vaultParam, env).routerId;
  const rpcUrl = env.STELLAR_RPC_URL || DEFAULT_RPC_URL;

  try {
    const server = new SorobanRpc.Server(rpcUrl);
    const unchecked: string[] = [];
    const miss =
      <T>(what: string, fallback: T) =>
      () => {
        unchecked.push(what);
        return fallback;
      };
    const [latest, rawState, rawAdapters, rawRoles] = await Promise.all([
      withRpcRetry(() => server.getLatestLedger()),
      readContract<Record<string, unknown>>(rpcUrl, routerId, "get_vault_state"),
      readContract<Array<Record<string, unknown>>>(rpcUrl, routerId, "get_adapters"),
      readContract<Record<string, unknown>>(rpcUrl, routerId, "get_roles").catch(
        miss("roles", {} as Record<string, unknown>),
      ),
    ]);

    const isolatedVenues: string[] = [];
    const pendingTimelocks: Array<{
      type: "upgrade" | "cap";
      label: string;
      executableAt: number;
    }> = [];

    const pendingUpgrade = await readContract<{ executable_at?: number | bigint } | null>(
      rpcUrl,
      routerId,
      "pending_upgrade",
    ).catch(miss("queued upgrade", null));

    const { pegGuard, oracleFeeds } = await readPriceFeeds(rpcUrl);
    if (!pegGuard) unchecked.push("USDC price");
    if (pendingUpgrade && pendingUpgrade.executable_at != null) {
      pendingTimelocks.push({
        type: "upgrade",
        label: "Contract upgrade queued with 24-hour exit window",
        executableAt: Number(pendingUpgrade.executable_at),
      });
    }

    await Promise.all(
      rawAdapters.map(async (cfg) => {
        const adapterId = String(cfg.adapter || "");
        if (!adapterId) return;
        const status = parseStatus(cfg.status);
        const [metrics, pendingCap] = await Promise.all([
          readContract<Record<string, unknown>>(rpcUrl, adapterId, "metrics").catch(
            miss(`venue ${adapterId.slice(0, 8)}`, {} as Record<string, unknown>),
          ),
          readContract<{ max_allocation_bps?: number; executable_at?: number | bigint } | null>(
            rpcUrl,
            routerId,
            "get_pending_cap",
            [new Address(adapterId).toScVal()],
          ).catch(miss("queued cap increases", null)),
        ]);
        const name = String(metrics.name || adapterId.slice(0, 10));
        if (status === "WindDown" || status === "Impaired") {
          isolatedVenues.push(`${name} (${status})`);
        }
        if (pendingCap && pendingCap.executable_at != null) {
          pendingTimelocks.push({
            type: "cap",
            label: `${name} cap increase to ${Number(pendingCap.max_allocation_bps ?? 0) / 100}%`,
            executableAt: Number(pendingCap.executable_at),
          });
        }
      }),
    );

    const ttlHealth = await readTtlHealth(
      rpcUrl,
      [routerId, ...rawAdapters.map((a) => String(a.adapter || "")).filter(Boolean)],
      latest.sequence,
    );
    if (!ttlHealth) unchecked.push("contract storage lifetime");

    const issuerFlags = await readIssuerFlags(env.STELLAR_HORIZON_URL || DEFAULT_HORIZON_URL);
    if (issuerFlags.length < 3) unchecked.push("token issuer flags");

    const report = buildSafetyAlertsReport({
      routerId,
      latestLedger: latest.sequence,
      paused: Boolean(rawState.paused),
      lastRebalanceTs: Number(rawState.last_rebalance_ts || 0),
      isolatedVenues,
      pendingTimelocks,
      pegGuard,
      oracleFeeds,
      issuerFlags,
      ttlHealth,
      roles: {
        owner: String(rawRoles.owner || ""),
        curator: String(rawRoles.curator || ""),
        allocator: String(rawRoles.allocator || ""),
        guardian: String(rawRoles.guardian || ""),
      },
      sharePrice: Number(rawState.share_price || 0),
      highWaterMark: Number(rawState.high_water_mark || 0),
      unchecked,
    });
    return { status: 200, body: report };
  } catch (err) {
    return {
      status: 503,
      body: {
        error: "Stellar Soroban RPC unavailable",
        detail: err instanceof Error ? err.message : String(err),
        routerId,
      },
    };
  }
}

export async function dispatchSafetyWebhookAlerts(
  report: LiveSafetyAlertReport,
  env: Record<string, string | undefined> = {},
): Promise<{ discordSent: boolean; telegramSent: boolean }> {
  const actionable = report.alerts.filter((a) => a.severity !== "info");
  if (actionable.length === 0) {
    return { discordSent: false, telegramSent: false };
  }

  const summaryText = [
    `Vane Safety Alert (Ledger #${report.latestLedger})`,
    ...actionable.map((a) => `- [${a.severity.toUpperCase()}] ${a.title}: ${a.detail}`),
    `Review live status: https://vane.aethereal.top/risk`,
  ].join("\n");

  let discordSent = false;
  let telegramSent = false;

  if (env.DISCORD_WEBHOOK_URL) {
    try {
      const res = await fetch(env.DISCORD_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: summaryText }),
      });
      discordSent = res.ok;
    } catch {
      discordSent = false;
    }
  }

  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: env.TELEGRAM_CHAT_ID,
          text: summaryText,
        }),
      });
      telegramSent = res.ok;
    } catch {
      telegramSent = false;
    }
  }

  return { discordSent, telegramSent };
}
