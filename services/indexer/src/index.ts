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
  STELLAR_HORIZON_URL?: string;
  STELLAR_NETWORK_PASSPHRASE: string;
  VANE_ROUTER_ID?: string;
  X402_PAY_TO?: string;
  X402_USDC_ISSUER?: string;
  NETWORK_MODE?: string;
}

const DEFAULT_HORIZON_URL = "https://horizon-testnet.stellar.org";
const DEFAULT_PAY_TO = "GDKGQ63QUJY5YJMCXJLQQN4HOMQ2XSL5NVYZZXL4YJSPWBEVHEGFXBCL";
const DEFAULT_TESTNET_USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-PAYMENT",
  "Access-Control-Expose-Headers": "X-Payment-Required",
};

const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

async function simulateRead<T>(
  rpcUrl: string,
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

  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "simulateTransaction",
      params: { transaction: tx.toXDR() },
    }),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as {
    error?: unknown;
    result?: { error?: string; results?: Array<{ xdr?: string }> };
  };
  if (json.error || json.result?.error) return null;
  const retvalXdr = json.result?.results?.[0]?.xdr;
  if (!retvalXdr) return null;
  return scValToNative(xdr.ScVal.fromXDR(retvalXdr, "base64")) as T;
}

export function computeWeightedApyBps(
  venues: Array<{ status: string; apyBps: number; realAssets: number }>,
  totalAssetsRaw: number,
  performanceFeeBps = 1_000
): number {
  if (totalAssetsRaw <= 0) return 0;
  let weighted = 0;
  for (const v of venues) {
    if (v.status === "Active" || v.status === "WindDown") {
      weighted += v.apyBps * v.realAssets;
    }
  }
  return Math.round((weighted / totalAssetsRaw) * ((10_000 - performanceFeeBps) / 10_000));
}

export function isValidPaymentProof(header: string | null): boolean {
  if (!header) return false;
  return /^[0-9a-fA-F]{64}$/.test(header.trim());
}

export async function runIndexerSnapshot(env: IndexerEnv, store: SnapshotStore): Promise<void> {
  const nowSec = Math.floor(Date.now() / 1000);
  const tvlRows = await fetchStellarTvlFromLlama(nowSec);
  await store.upsertVenueTvl(tvlRows);

  if (!env.VANE_ROUTER_ID) return;

  const server = new SorobanRpc.Server(env.STELLAR_RPC_URL);
  const latest = await server.getLatestLedger();
  const raw = await simulateRead<Record<string, unknown>>(
    env.STELLAR_RPC_URL,
    env.STELLAR_NETWORK_PASSPHRASE,
    env.VANE_ROUTER_ID,
    "get_vault_state"
  );
  if (!raw) return;

  const rawAdapters =
    (await simulateRead<Array<Record<string, unknown>>>(
      env.STELLAR_RPC_URL,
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
        env.STELLAR_RPC_URL,
        env.STELLAR_NETWORK_PASSPHRASE,
        adapter,
        "metrics"
      );
      return {
        read: m !== null,
        status,
        apyBps: Number(m?.apy_bps ?? 0),
        realAssets: Number(m?.real_assets ?? 0),
      };
    })
  );

  const totalAssetsRaw = Number(raw.total_assets ?? 0);
  const blendedApyBps = computeWeightedApyBps(venueMetrics, totalAssetsRaw, Number(raw.performance_fee_bps ?? 1_000));

  // A venue that did not answer would be saved as a yield drop, so that hour is left out.
  const complete = venueMetrics.every((v) => v.read || v.status === "Impaired" || v.status === "Removed");
  if (complete) await store.insertVaultSnapshot({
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
    // The schedule is hourly (about 720 ledgers), so 2,000 also covers a missed run. Every page is read.
    const filters = [{ type: "contract" as const, contractIds: [env.VANE_ROUTER_ID] }];
    const rawEvents: Array<Record<string, unknown>> = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const evResp = (await server.getEvents(
        cursor
          ? { cursor, filters, limit: 200 }
          : { startLedger: Math.max(1, latest.sequence - 2_000), filters, limit: 200 }
      )) as unknown as { events?: Array<Record<string, unknown>>; cursor?: string };
      rawEvents.push(...(evResp.events ?? []));
      if ((evResp.events?.length ?? 0) < 200 || !evResp.cursor) break;
      cursor = evResp.cursor;
    }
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

export interface IndexerRequestOptions {
  horizonUrl?: string;
  payTo?: string;
  usdcIssuer?: string;
  fetchFn?: typeof fetch;
}

export async function verifyHorizonPaymentProof(
  txHash: string,
  horizonUrl: string,
  payTo: string,
  usdcIssuer: string,
  fetchFn: typeof fetch = fetch
): Promise<{ ok: true; amount?: string; asset?: string } | { ok: false; error: string }> {
  const normalized = txHash.trim().toLowerCase();
  if (!isValidPaymentProof(normalized)) {
    return { ok: false, error: "Invalid X-PAYMENT header: expected 64-hex Stellar TX hash." };
  }
  const base = horizonUrl.replace(/\/+$/, "");
  const txRes = await fetchFn(`${base}/transactions/${normalized}`);
  if (!txRes.ok) {
    return { ok: false, error: `Transaction not found on Horizon (HTTP ${txRes.status}).` };
  }
  const txData = (await txRes.json()) as { successful?: boolean; created_at?: string };
  if (txData.successful !== true) {
    return { ok: false, error: "Transaction was not successful on Horizon." };
  }
  if (!(Date.now() - Date.parse(txData.created_at ?? "") <= 86_400_000)) {
    return { ok: false, error: "Payment transaction is older than 24 hours." };
  }
  const opsRes = await fetchFn(`${base}/transactions/${normalized}/operations?limit=20`);
  if (!opsRes.ok) {
    return { ok: false, error: `Unable to inspect Horizon operations (HTTP ${opsRes.status}).` };
  }
  const opsJson = (await opsRes.json()) as {
    _embedded?: {
      records?: Array<{
        type?: string;
        to?: string;
        amount?: string;
        asset_type?: string;
        asset_code?: string;
        asset_issuer?: string;
      }>;
    };
  };
  const match = (opsJson._embedded?.records ?? []).find((op) => {
    const isPay =
      op.type === "payment" ||
      op.type === "path_payment_strict_receive" ||
      op.type === "path_payment_strict_send";
    if (!isPay || op.to !== payTo) return false;
    const amt = Number(op.amount ?? 0);
    if (!Number.isFinite(amt) || amt < 0.001) return false;
    return (
      op.asset_type === "native" ||
      (op.asset_code === "USDC" && op.asset_issuer === usdcIssuer)
    );
  });
  if (!match) {
    return {
      ok: false,
      error: `Transaction lacks a qualifying >= 0.001 USDC/XLM payment operation to ${payTo}.`,
    };
  }
  return { ok: true, amount: match.amount, asset: match.asset_code || "XLM" };
}

export async function handleIndexerRequest(
  request: Request,
  store: SnapshotStore,
  routerId = "",
  networkMode = "testnet",
  opts: IndexerRequestOptions = {}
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
    if (!latest) {
      return Response.json(
        { error: "No live vault snapshot indexed yet", routerId },
        { status: 503, headers: CORS_HEADERS }
      );
    }
    return Response.json(
      {
        vault: "Vane USDC Vault",
        network: `stellar:${networkMode}`,
        routerId,
        totalAssetsUsd: latest.totalAssetsUsd,
        blendedApyBps: latest.blendedApyBps,
        exposures: tvl,
      },
      { headers: CORS_HEADERS }
    );
  }

  if (url.pathname === "/api/v1/agent/risk-graph") {
    const proof = request.headers.get("X-PAYMENT");
    const payTo = opts.payTo || DEFAULT_PAY_TO;
    const usdcIssuer = opts.usdcIssuer || DEFAULT_TESTNET_USDC_ISSUER;
    const horizonUrl = opts.horizonUrl || DEFAULT_HORIZON_URL;
    const challenge = {
      x402Version: 1,
      scheme: "exact",
      network: `stellar:${networkMode}`,
      asset: "USDC/XLM",
      usdcIssuer,
      minAmountDecimal: "0.001",
      maxAmountRequired: "10000",
      payTo,
      routerId,
      description: "Vane Risk Graph A-F dependency grades & contagion map",
    };
    if (!proof) {
      return Response.json(challenge, {
        status: 402,
        headers: {
          ...CORS_HEADERS,
          "X-Payment-Required": JSON.stringify(challenge),
        },
      });
    }
    const verified = await verifyHorizonPaymentProof(
      proof,
      horizonUrl,
      payTo,
      usdcIssuer,
      opts.fetchFn ?? fetch
    );
    const refusal = !verified.ok
      ? verified.error
      : (await store.claimProof(proof.trim().toLowerCase()))
        ? null
        : "Payment proof already redeemed (replay protection).";
    if (!verified.ok || refusal) {
      return Response.json(
        { ...challenge, error: refusal },
        {
          status: 402,
          headers: {
            ...CORS_HEADERS,
            "X-Payment-Required": JSON.stringify(challenge),
          },
        }
      );
    }
    const tvl = await store.getVenueTvl();
    return Response.json(
      {
        x402Settled: true,
        paymentReceipt: proof,
        paidAmount: verified.amount,
        paidAsset: verified.asset,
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
      env.NETWORK_MODE ?? "testnet",
      {
        horizonUrl: env.STELLAR_HORIZON_URL,
        payTo: env.X402_PAY_TO,
        usdcIssuer: env.X402_USDC_ISSUER,
      }
    );
  },

  async scheduled(_event: ScheduledEvent, env: IndexerEnv, ctx: ExecutionContext): Promise<void> {
    const store = new D1SnapshotStore(env.DB);
    ctx.waitUntil(runIndexerSnapshot(env, store));
  },
};
