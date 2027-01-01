import { rpc as SorobanRpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { withRpcRetry } from "../rpcRetry.js";
import { readContract } from "../soroban/read.js";
import { DEFAULT_RPC_URL, STROOPS } from "./constants.js";
import { resolveVaultParam } from "./vaults.js";

export interface LiveVaultHistoryPoint {
  ts: number;
  ledger: number;
  day: string;
  sharePrice: number;
  highWaterMark: number;
  label: string;
}

export async function fetchLiveVaultHistory(
  env: Record<string, string | undefined> = {},
  days = 30,
  vaultParam?: string,
): Promise<
  | {
      status: 200;
      body: {
        routerId: string;
        latestLedger: number;
        days: number;
        points: LiveVaultHistoryPoint[];
      };
    }
  | { status: 503; body: { error: string; detail: string; routerId: string } }
> {
  const routerId = resolveVaultParam(vaultParam, env).routerId;
  const rpcUrl = env.STELLAR_RPC_URL || DEFAULT_RPC_URL;

  try {
    const server = new SorobanRpc.Server(rpcUrl);
    const [healthRes, latest, rawState] = await Promise.all([
      fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null) as Promise<{
        result?: { oldestLedger?: number; latestLedger?: number };
      } | null>,
      withRpcRetry(() => server.getLatestLedger()),
      readContract<Record<string, unknown>>(rpcUrl, routerId, "get_vault_state"),
    ]);

    const sharePrice = Number((Number(rawState.share_price || STROOPS) / STROOPS).toFixed(6));
    const highWaterMark = Number(
      (Number(rawState.high_water_mark || STROOPS) / STROOPS).toFixed(6),
    );
    const nowSec = Math.floor(Date.now() / 1000);
    const oldestAllowed = Math.max(
      1,
      Number(healthRes?.result?.oldestLedger ?? Math.max(1, latest.sequence - 10_000)) + 25,
    );

    type RpcEvent = {
      id?: string;
      ledger?: number;
      ledgerClosedAt?: string;
      topic?: unknown[];
      value?: unknown;
    };
    const events: RpcEvent[] = [];
    const seenEventIds = new Set<string>();
    // One call only scans part of the retained week, so the range is sampled at even steps, all at once.
    const firstLedger =
      days > 0 ? Math.max(oldestAllowed, latest.sequence - days * 17_280) : oldestAllowed;
    const harvestTopic = xdr.ScVal.scvSymbol("harvested").toXDR("base64");
    const samples = 24;
    const step = Math.max(1, Math.floor((latest.sequence - firstLedger) / samples));
    const batches = await Promise.all(
      Array.from({ length: samples }, async (_, i): Promise<RpcEvent[] | null> => {
        try {
          const evRes = await fetch(rpcUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: i,
              method: "getEvents",
              params: {
                startLedger: firstLedger + i * step,
                filters: [
                  { type: "contract", contractIds: [routerId], topics: [[harvestTopic, "**"]] },
                ],
                pagination: { limit: 20 },
              },
            }),
          });
          if (!evRes.ok) return null;
          const evJson = (await evRes.json()) as { result?: { events?: RpcEvent[] } };
          return evJson.result?.events ?? null;
        } catch {
          return null;
        }
      }),
    );
    if (batches.every((batch) => batch === null))
      throw new Error("Share price history could not be read");
    for (const item of batches.flatMap((batch) => batch ?? [])) {
      const key = String(item.id ?? `${item.ledger ?? 0}-${item.ledgerClosedAt ?? ""}`);
      if (seenEventIds.has(key)) continue;
      seenEventIds.add(key);
      events.push(item);
    }

    const cutoffSec = days > 0 ? nowSec - days * 86_400 : 0;
    const points: LiveVaultHistoryPoint[] = [];
    const seenLedgers = new Set<number>();
    const orderedEvents = [...events]
      .filter((ev) => {
        if (!cutoffSec || !ev.ledgerClosedAt) return true;
        const ts = Math.floor(new Date(ev.ledgerClosedAt).getTime() / 1000);
        return ts >= cutoffSec;
      })
      .sort((a, b) => {
        const ta = a.ledgerClosedAt ? new Date(a.ledgerClosedAt).getTime() : 0;
        const tb = b.ledgerClosedAt ? new Date(b.ledgerClosedAt).getTime() : 0;
        if (ta !== tb) return ta - tb;
        return Number(a.ledger ?? 0) - Number(b.ledger ?? 0);
      });

    const decodeEventPrice = (ev: {
      topic?: unknown[];
      value?: unknown;
    }): { price: number | null; label: string } => {
      try {
        const topic0 = ev.topic?.[0];
        const tName =
          typeof topic0 === "string"
            ? String(scValToNative(xdr.ScVal.fromXDR(topic0, "base64")))
            : "";
        if (typeof ev.value === "string") {
          const val = scValToNative(xdr.ScVal.fromXDR(ev.value, "base64"));
          if (val && typeof val === "object" && "new_share_price" in val) {
            const p =
              Number((val as { new_share_price?: number | bigint }).new_share_price) / STROOPS;
            if (Number.isFinite(p) && p > 0) {
              return { price: Number(p.toFixed(6)), label: tName || "Harvested" };
            }
          }
        }
      } catch {
        // ignore decode error
      }
      return { price: null, label: "Event" };
    };

    // Only prices the chain reported. The RPC keeps about a week of events, so older ones are absent.
    let runningHwm = 1; // The contract never starts it lower.
    for (const ev of orderedEvents) {
      const { price, label } = decodeEventPrice(ev);
      if (price === null) continue;
      runningHwm = Math.max(runningHwm, price);
      const ledger = Number(ev.ledger ?? 0);
      if (!ledger || !ev.ledgerClosedAt || seenLedgers.has(ledger)) continue;
      seenLedgers.add(ledger);
      const iso = new Date(ev.ledgerClosedAt).toISOString();
      points.push({
        ts: Math.floor(Date.parse(iso) / 1000),
        ledger,
        day: `${iso.slice(5, 10)} ${iso.slice(11, 16)}`,
        sharePrice: price,
        highWaterMark: runningHwm,
        label: `On-Chain ${label}`,
      });
    }

    if (!seenLedgers.has(latest.sequence)) {
      points.push({
        ts: nowSec,
        ledger: latest.sequence,
        day: "Live",
        sharePrice,
        highWaterMark,
        label: "Live Ledger",
      });
    }

    return {
      status: 200,
      body: {
        routerId,
        latestLedger: latest.sequence,
        days,
        points,
      },
    };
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
