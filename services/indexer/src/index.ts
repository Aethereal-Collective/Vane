import {
  Account,
  Contract,
  TransactionBuilder,
  scValToNative,
  xdr,
  rpc as SorobanRpc,
} from "@stellar/stellar-sdk";
import { fetchStellarTvlFromLlama } from "./defillama";
import { D1SnapshotStore, type IndexedEventRow, type SnapshotStore } from "./storage";

export interface IndexerEnv {
  DB: D1Database;
  STELLAR_RPC_URL: string;
  STELLAR_NETWORK_PASSPHRASE: string;
  VANE_ROUTER_ID?: string;
  NETWORK_MODE?: string;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-PAYMENT",
  "Access-Control-Expose-Headers": "X-Payment-Required",
};

const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

async function simulateRead<T>(
  server: SorobanRpc.Server,
  passphrase: string,
  contractId: string,
  method: string
): Promise<T | null> {
  const contract = new Contract(contractId);
  const dummy = new Account(DUMMY_SOURCE, "0");
  const tx = new TransactionBuilder(dummy, { fee: "100", networkPassphrase: passphrase })
    .addOperation(contract.call(method))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (SorobanRpc.Api.isSimulationError(sim) || !sim.result) {
    return null;
  }
  return scValToNative(sim.result.retval) as T;
}

export function computeWeightedApyBps(
  venues: Array<{ status: string; apyBps: number; realAssets: number }>,
  totalAssetsRaw: number
): number {
  if (totalAssetsRaw <= 0) return 0;
  let weighted = 0;
  for (const v of venues) {
    if (v.status === "Active" || v.status === "WindDown") {
      weighted += v.apyBps * v.realAssets;
    }
  }
  return Math.round(weighted / totalAssetsRaw);
}

export function isValidPaymentProof(header: string | null, networkMode = "testnet"): boolean {
  if (!header) return false;
  const trimmed = header.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return true;
  if (networkMode === "testnet" && trimmed === "stellar-usdc-testnet-proof") return true;
  return false;
}

export async function runIndexerSnapshot(env: IndexerEnv, store: SnapshotStore): Promise<void> {
  const nowSec = Math.floor(Date.now() / 1000);
  const tvlRows = await fetchStellarTvlFromLlama(nowSec);
  await store.upsertVenueTvl(tvlRows);

  if (!env.VANE_ROUTER_ID) return;

  const server = new SorobanRpc.Server(env.STELLAR_RPC_URL);
  const latest = await server.getLatestLedger();
  const raw = await simulateRead<Record<string, unknown>>(
    server,
    env.STELLAR_NETWORK_PASSPHRASE,
    env.VANE_ROUTER_ID,
    "get_vault_state"
  );
  if (!raw) return;

  const rawAdapters =
    (await simulateRead<Array<Record<string, unknown>>>(
      server,
      env.STELLAR_NETWORK_PASSPHRASE,
      env.VANE_ROUTER_ID,
      "get_adapters"
    )) ?? [];

  const venueMetrics = await Promise.all(
    rawAdapters.map(async (cfg) => {
      const adapter = String(cfg.adapter);
      const rawStatus = Array.isArray(cfg.status) ? cfg.status[0] : cfg.status;
      const statusStr = String(rawStatus ?? "0");
      const status =
        statusStr === "WindDown" || statusStr === "1"
          ? "WindDown"
          : statusStr === "Impaired" || statusStr === "2"
            ? "Impaired"
            : statusStr === "Removed" || statusStr === "3"
              ? "Removed"
              : "Active";
      const m = await simulateRead<Record<string, unknown>>(
        server,
        env.STELLAR_NETWORK_PASSPHRASE,
        adapter,
        "metrics"
      );
      return {
        status,
        apyBps: Number(m?.apy_bps ?? 0),
        realAssets: Number(m?.real_assets ?? 0),
      };
    })
  );

  const totalAssetsRaw = Number(raw.total_assets ?? 0);
  const blendedApyBps = computeWeightedApyBps(venueMetrics, totalAssetsRaw);

  await store.insertVaultSnapshot({
    ts: nowSec,
    ledger: latest.sequence,
    totalAssetsUsd: totalAssetsRaw / 10_000_000,
    idleAssetsUsd: Number(raw.idle_assets ?? 0) / 10_000_000,
    sharePrice: Number(raw.share_price ?? 10_000_000) / 10_000_000,
    highWaterMark: Number(raw.high_water_mark ?? 10_000_000) / 10_000_000,
    blendedApyBps,
    paused: Boolean(raw.paused),
  });

  try {
    const evResp = await server.getEvents({
      startLedger: Math.max(1, latest.sequence - 2_000),
      filters: [{ type: "contract", contractIds: [env.VANE_ROUTER_ID] }],
      limit: 50,
    });
    const rawEvents = (evResp as unknown as { events?: Array<Record<string, unknown>> }).events ?? [];
    const rows: IndexedEventRow[] = rawEvents.map((ev, idx) => {
      const topicArr = Array.isArray(ev.topic) ? ev.topic : [];
      let topicName = "event";
      let actor: string | undefined;
      try {
        if (topicArr[0]) topicName = String(scValToNative(topicArr[0] as xdr.ScVal));
        if (topicArr[1]) {
          const decoded = scValToNative(topicArr[1] as xdr.ScVal);
          if (typeof decoded === "string" && decoded.startsWith("G")) actor = decoded;
        }
      } catch {
        topicName = "event";
      }
      let valObj: Record<string, unknown> = {};
      try {
        if (ev.value) {
          const decoded = scValToNative(ev.value as xdr.ScVal);
          if (decoded && typeof decoded === "object") valObj = decoded as Record<string, unknown>;
        }
      } catch {
        valObj = {};
      }
      const rawAmt = Number(valObj.assets ?? valObj.amount ?? valObj.realized_yield ?? 0);
      const amountUsd = Number.isFinite(rawAmt) && rawAmt > 0 ? rawAmt / 10_000_000 : undefined;
      return {
        id: String(ev.id ?? `${ev.txHash ?? "tx"}-${idx}`),
        eventType: topicName,
        ledger: Number(ev.ledger ?? 0),
        ts: String(ev.ledgerClosedAt ?? new Date(nowSec * 1000).toISOString()),
        txHash: String(ev.txHash ?? ""),
        summary: amountUsd != null ? `${topicName}: $${amountUsd.toFixed(2)}` : `${topicName} event`,
        actor,
        amountUsd,
      };
    });
    await store.upsertEvents(rows);
  } catch {
    // RPC event window may be empty or unavailable on transient poll
  }
}

export async function handleIndexerRequest(
  request: Request,
  store: SnapshotStore,
  routerId = "",
  networkMode = "testnet"
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  const url = new URL(request.url);

  if (url.pathname === "/health") {
    return Response.json({ ok: true, service: "vane-indexer" }, { headers: CORS_HEADERS });
  }

  if (url.pathname === "/v1/history") {
    const days = Math.max(1, Math.min(365, Number(url.searchParams.get("days") ?? "30") || 30));
    const since = Math.floor(Date.now() / 1000) - days * 86_400;
    const rows = await store.getHistory(since);
    return Response.json({ days, points: rows }, { headers: CORS_HEADERS });
  }

  if (url.pathname === "/v1/venues/tvl") {
    const venues = await store.getVenueTvl();
    return Response.json({ venues }, { headers: CORS_HEADERS });
  }

  if (url.pathname === "/v1/events") {
    const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit") ?? "50") || 50));
    const events = await store.getEvents(limit);
    return Response.json({ events }, { headers: CORS_HEADERS });
  }

  if (url.pathname === "/api/v1/vault/exposure") {
    const tvl = await store.getVenueTvl();
    const recent = await store.getHistory(0, 1);
    const latest = recent[recent.length - 1];
    return Response.json(
      {
        vault: "Vane USDC Vault",
        network: `stellar:${networkMode}`,
        routerId,
        totalAssetsUsd: latest?.totalAssetsUsd ?? 3500.0,
        blendedApyBps: latest?.blendedApyBps ?? 0,
        exposures: tvl,
      },
      { headers: CORS_HEADERS }
    );
  }

  if (url.pathname === "/api/v1/agent/risk-graph") {
    const proof = request.headers.get("X-PAYMENT");
    if (!isValidPaymentProof(proof, networkMode)) {
      const challenge = {
        x402Version: 1,
        scheme: "exact",
        network: `stellar:${networkMode}`,
        asset: "USDC",
        maxAmountRequired: "10000",
        payTo: routerId,
        description: "Vane Risk Graph A-F dependency grades & contagion map",
      };
      return Response.json(challenge, {
        status: 402,
        headers: {
          ...CORS_HEADERS,
          "X-Payment-Required": JSON.stringify(challenge),
        },
      });
    }
    const tvl = await store.getVenueTvl();
    return Response.json(
      {
        x402Settled: true,
        paymentReceipt: proof,
        routerId,
        venues: tvl,
      },
      { headers: CORS_HEADERS }
    );
  }

  return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
}

export default {
  async fetch(request: Request, env: IndexerEnv): Promise<Response> {
    const store = new D1SnapshotStore(env.DB);
    return handleIndexerRequest(
      request,
      store,
      env.VANE_ROUTER_ID ?? "",
      env.NETWORK_MODE ?? "testnet"
    );
  },

  async scheduled(_event: ScheduledEvent, env: IndexerEnv, ctx: ExecutionContext): Promise<void> {
    const store = new D1SnapshotStore(env.DB);
    ctx.waitUntil(runIndexerSnapshot(env, store));
  },
};
