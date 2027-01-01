import { scValToNative, xdr } from "@stellar/stellar-sdk";
import { INDEXER_URL, NETWORK_CONFIG, type NetworkMode, type VaultId, VAULTS } from "../config.js";
import { getActiveVault } from "./active-vault.js";

export interface VaultActivityEvent {
  id: string;
  type: string;
  ledger: number;
  timestamp: string;
  txHash: string;
  summary: string;
  actor?: string;
  counterparty?: string;
  amountUsd?: number;
}

function fmtVaultStroops(raw: unknown, prefix: string, sym: string): string {
  const n = Number(raw ?? 0);
  const val = Number.isFinite(n) ? n / 10_000_000 : 0;
  const formatted = val.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return prefix ? `${prefix}${formatted} ${sym}` : `${formatted} ${sym}`;
}

function activityStorageKey(vaultId: VaultId): string {
  return `vane-activity-history-v2-${vaultId}`;
}

const HISTORY_STORAGE_KEY = "vane-history-cache-v1-ts";

function loadStoredActivity(vaultId: VaultId): VaultActivityEvent[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(activityStorageKey(vaultId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as VaultActivityEvent[]) : [];
  } catch {
    return [];
  }
}

function saveStoredActivity(vaultId: VaultId, events: VaultActivityEvent[]) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(activityStorageKey(vaultId), JSON.stringify(events.slice(0, 150)));
  } catch {
    // ignore storage quota errors
  }
}

async function fetchRecentContractEvents(
  rpcUrl: string,
  contractId: string,
  oldestAllowed: number,
  latestSequence: number,
): Promise<Array<Record<string, unknown>>> {
  const rawEvents: Array<Record<string, unknown>> = [];
  const seenIds = new Set<string>();

  const fetchWindow = async (startLedger: number, maxPages: number) => {
    let cursor: string | undefined;
    for (let page = 0; page < maxPages; page++) {
      const params: Record<string, unknown> = cursor
        ? {
            cursor,
            filters: [{ type: "contract", contractIds: [contractId] }],
            pagination: { limit: 200 },
          }
        : {
            startLedger,
            filters: [{ type: "contract", contractIds: [contractId] }],
            pagination: { limit: 200 },
          };
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getEvents",
          params,
        }),
      });
      if (!res.ok) break;
      const json = (await res.json()) as {
        error?: unknown;
        result?: {
          cursor?: string;
          events?: Array<Record<string, unknown>>;
        };
      };
      if (json.error || !Array.isArray(json.result?.events)) break;
      const batch = json.result.events;
      for (const ev of batch) {
        const key = String(ev.id ?? `${ev.txHash ?? ""}-${ev.ledger ?? 0}`);
        if (!seenIds.has(key)) {
          seenIds.add(key);
          rawEvents.push(ev);
        }
      }
      if (batch.length < 200 || !json.result.cursor || json.result.cursor === cursor) {
        break;
      }
      cursor = json.result.cursor;
    }
  };

  try {
    const recentStart = Math.max(oldestAllowed, latestSequence - 2_500);
    await fetchWindow(recentStart, 5);
    if (rawEvents.length < 80 && recentStart > oldestAllowed) {
      const olderStart = Math.max(oldestAllowed, latestSequence - 15_000);
      await fetchWindow(olderStart, 4);
    }
  } catch {
    // return whatever events were collected
  }
  return rawEvents;
}

export async function fetchVaultActivity(
  network: NetworkMode,
  vaultIdOverride?: VaultId,
): Promise<VaultActivityEvent[]> {
  const activeVault = vaultIdOverride ? VAULTS[vaultIdOverride] : getActiveVault();
  if (network !== "testnet" || !activeVault.routerId) {
    return [];
  }
  const rpcUrl = NETWORK_CONFIG[network].rpcUrl;
  try {
    const [healthRes, latestRes] = await Promise.all([
      fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null) as Promise<{
        result?: { oldestLedger?: number };
      } | null>,
      fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLatestLedger" }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null) as Promise<{
        result?: { sequence?: number };
      } | null>,
    ]);

    const latestSequence = Number(latestRes?.result?.sequence ?? 0);
    if (!Number.isFinite(latestSequence) || latestSequence <= 0) {
      return loadStoredActivity(activeVault.id);
    }

    const oldestAllowed = Math.max(
      1,
      Number(healthRes?.result?.oldestLedger ?? Math.max(1, latestSequence - 10_000)) + 25,
    );

    const rawEvents = await fetchRecentContractEvents(
      rpcUrl,
      activeVault.routerId,
      oldestAllowed,
      latestSequence,
    );

    const decodeTopicStr = (raw: unknown): string => {
      try {
        const val =
          typeof raw === "string"
            ? scValToNative(xdr.ScVal.fromXDR(raw, "base64"))
            : scValToNative(raw as xdr.ScVal);
        return typeof val === "string" ? val : String(val ?? "");
      } catch {
        return "";
      }
    };

    // Map Zap-In txHash -> user G-address from transferred(C_zapper, G_user)
    const zapRecipientByTx = new Map<string, string>();
    for (const ev of rawEvents) {
      const topicArr = Array.isArray(ev.topic) ? ev.topic : [];
      const t0 = topicArr[0] ? decodeTopicStr(topicArr[0]).toLowerCase() : "";
      if (t0 === "transferred" || t0 === "transfer") {
        const t1 = topicArr[1] ? decodeTopicStr(topicArr[1]) : "";
        const t2 = topicArr[2] ? decodeTopicStr(topicArr[2]) : "";
        const txHash = String(ev.txHash ?? "");
        if (txHash && t1.startsWith("C") && t2.startsWith("G")) {
          zapRecipientByTx.set(txHash, t2);
        }
      }
    }

    const parsed: VaultActivityEvent[] = rawEvents.map((ev, idx) => {
      const topicArr = Array.isArray(ev.topic) ? ev.topic : [];
      let topicName = "event";
      let topic1Str = "";
      let topic2Str = "";
      let actor: string | undefined;
      let counterparty: string | undefined;
      try {
        if (topicArr[0]) {
          topicName = decodeTopicStr(topicArr[0]) || "event";
        }
        if (topicArr[1]) {
          topic1Str = decodeTopicStr(topicArr[1]);
          if (topic1Str.startsWith("G")) {
            actor = topic1Str;
          }
        }
        if (topicArr[2]) {
          topic2Str = decodeTopicStr(topicArr[2]);
          if (topic2Str.startsWith("G")) {
            if (!actor) {
              actor = topic2Str;
            } else {
              counterparty = topic2Str;
            }
          }
        }
      } catch {
        topicName = "event";
      }

      let valObj: Record<string, unknown> = {};
      try {
        if (ev.value) {
          const decoded =
            typeof ev.value === "string"
              ? scValToNative(xdr.ScVal.fromXDR(ev.value, "base64"))
              : scValToNative(ev.value as xdr.ScVal);
          if (decoded && typeof decoded === "object") {
            valObj = decoded as Record<string, unknown>;
          }
        }
      } catch {
        valObj = {};
      }

      const lower = topicName.toLowerCase();
      const txHash = String(ev.txHash ?? "");
      if (lower === "deposited" && !actor && topic1Str.startsWith("C") && txHash) {
        actor = zapRecipientByTx.get(txHash);
      }

      let label = topicName;
      let summary = "Contract state updated";
      const pfx = activeVault.unitPrefix;
      const sym = activeVault.assetSymbol;

      if (lower === "deposited") {
        label = "Deposited";
        const vc = Number(valObj.routed_adapter_count ?? 0);
        summary = `${fmtVaultStroops(valObj.assets, pfx, sym)} deposited (${vc} ${vc === 1 ? "venue" : "venues"})`;
      } else if (lower === "partner_deposit") {
        label = "Partner Deposit";
        let partnerStr = "";
        try {
          if (topicArr[2]) {
            const rawPid =
              typeof topicArr[2] === "string"
                ? scValToNative(xdr.ScVal.fromXDR(topicArr[2], "base64"))
                : scValToNative(topicArr[2] as xdr.ScVal);
            const pidNum = Number(rawPid);
            if (Number.isFinite(pidNum) && pidNum > 0) {
              partnerStr = ` via Partner #${pidNum}`;
            }
          }
        } catch {
          partnerStr = "";
        }
        summary = `${fmtVaultStroops(valObj.assets, pfx, sym)} deposited${partnerStr}`;
      } else if (lower === "withdrawn" || lower === "partner_withdraw") {
        label = lower === "partner_withdraw" ? "Partner Withdraw" : "Withdrawn";
        summary = `${fmtVaultStroops(valObj.assets, pfx, sym)} redeemed`;
      } else if (lower === "transferred" || lower === "transfer") {
        if (topic1Str.startsWith("C") && topic2Str.startsWith("G")) {
          label = "Zap Deposited";
          summary = `${fmtVaultStroops(valObj.amount ?? valObj.shares, "", activeVault.shareSymbol)} minted via Zap-In`;
        } else {
          label = "Shares Transferred";
          summary = `${fmtVaultStroops(valObj.amount ?? valObj.shares, "", activeVault.shareSymbol)} transferred`;
        }
      } else if (lower === "rebalanced") {
        label = "Rebalanced";
        summary = `${fmtVaultStroops(valObj.amount, pfx, sym)} rebalanced across adapters`;
      } else if (lower === "harvested") {
        label = "Harvested";
        summary = `${fmtVaultStroops(valObj.realized_yield, pfx, sym)} yield accrued`;
      } else if (lower === "adapter_configured") {
        label = "Adapter Configured";
        const bps = Number(valObj.max_allocation_bps ?? 0) / 100;
        summary = `Venue cap set to ${bps.toFixed(1)}%`;
      } else if (lower === "adapter_impaired") {
        label = "Adapter Impaired";
        summary = `Emergency unwind recovered ${fmtVaultStroops(valObj.recovered_assets, pfx, sym)}`;
      } else if (lower === "paused_toggled") {
        label = "Pause Toggled";
        summary = valObj.paused ? "Vault paused by Guardian" : "Vault unpaused";
      } else if (lower === "circuit_breaker_tripped") {
        label = "Circuit Breaker";
        summary = "Auto-paused on price anchor deviation";
      }

      const rawAmt = Number(valObj.assets ?? valObj.amount ?? 0);
      const amountUsd = Number.isFinite(rawAmt) && rawAmt > 0 ? rawAmt / 10_000_000 : undefined;

      return {
        id: String(ev.id ?? `${txHash || "tx"}-${idx}`),
        type: label,
        ledger: Number(ev.ledger ?? 0),
        timestamp: String(ev.ledgerClosedAt ?? ""),
        txHash,
        summary,
        actor,
        counterparty,
        amountUsd,
      };
    });

    const mergedMap = new Map<string, VaultActivityEvent>();
    for (const oldEv of loadStoredActivity(activeVault.id)) {
      mergedMap.set(oldEv.id, oldEv);
    }
    for (const freshEv of parsed) {
      mergedMap.set(freshEv.id, freshEv);
    }
    const merged = Array.from(mergedMap.values()).sort((a, b) => {
      if (b.ledger !== a.ledger) return b.ledger - a.ledger;
      return b.id.localeCompare(a.id);
    });
    saveStoredActivity(activeVault.id, merged);
    return merged;
  } catch {
    return loadStoredActivity(activeVault.id);
  }
}

export interface IndexedHistoryPoint {
  ts: number;
  day: string;
  price: number;
  hwm: number;
}

export async function fetchIndexerHistory(
  days = 30,
  vaultIdOverride?: VaultId,
): Promise<IndexedHistoryPoint[] | null> {
  const vid = vaultIdOverride ?? getActiveVault().id;
  try {
    const endpoint = INDEXER_URL
      ? `${INDEXER_URL.replace(/\/+$/, "")}/v1/history?days=${days}&vault=${vid}`
      : `/api/v1/vault/history?days=${days}&vault=${vid}`;
    const res = await fetch(endpoint);
    if (!res.ok) return null;
    const body = (await res.json()) as {
      points?: Array<{ ts: number; day?: string; sharePrice: number; highWaterMark: number }>;
    };
    if (!body.points || body.points.length === 0) return null;
    const freshPoints = body.points.map((p) => ({
      ts: p.ts,
      day: p.day || new Date(p.ts * 1000).toISOString().slice(5, 10),
      price: Number(p.sharePrice.toFixed(5)),
      hwm: Number(p.highWaterMark.toFixed(5)),
    }));
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(`${HISTORY_STORAGE_KEY}-${vid}-${days}`, JSON.stringify(freshPoints));
      }
    } catch {
      // ignore storage errors
    }
    return freshPoints;
  } catch {
    try {
      if (typeof localStorage !== "undefined") {
        const cached = localStorage.getItem(`${HISTORY_STORAGE_KEY}-${vid}-${days}`);
        if (cached) return JSON.parse(cached) as IndexedHistoryPoint[];
      }
    } catch {
      // ignore
    }
    return null;
  }
}
