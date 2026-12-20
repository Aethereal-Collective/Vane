import {
  Account,
  Contract,
  Networks,
  TransactionBuilder,
  rpc as SorobanRpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { buildLiveRiskProfile, type ProtocolRiskProfile } from "./riskGraph.js";

const DEFAULT_ROUTER_ID =
  "CD53S3NRWKAD3H55JP3BHFDNC2WI2Q7YDEL5DYB22FD4PGBNEU4RQY2G";
const DEFAULT_X402_PAY_TO =
  "GDKGQ63QUJY5YJMCXJLQQN4HOMQ2XSL5NVYZZXL4YJSPWBEVHEGFXBCL";
const DEFAULT_TESTNET_USDC_ISSUER =
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const DEFAULT_RPC_URL = "https://soroban-testnet.stellar.org";
const DEFAULT_HORIZON_URL = "https://horizon-testnet.stellar.org";
const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const STROOPS = 10_000_000;

const DEFILLAMA_SLUG_MAP: Record<string, string[]> = {
  blend: ["blend-pools-v2", "blend-pools"],
  defindex: ["defindex"],
  aquarius: ["aquarius-stellar"],
  soroswap: ["soroswap-amm", "soroswap"],
  soroswap_b: ["soroswap-amm", "soroswap"],
};

function parseStatus(raw: unknown): "Active" | "WindDown" | "Impaired" | "Removed" {
  if (typeof raw === "string") {
    if (raw === "WindDown" || raw === "Impaired" || raw === "Removed") return raw;
    return "Active";
  }
  if (Array.isArray(raw) && typeof raw[0] === "string") {
    const s = raw[0];
    if (s === "WindDown" || s === "Impaired" || s === "Removed") return s;
  }
  if (typeof raw === "number") {
    if (raw === 1) return "WindDown";
    if (raw === 2) return "Impaired";
    if (raw === 3) return "Removed";
  }
  return "Active";
}

function tierLabelFromNum(tier: number): "TIER A" | "TIER B" | "TIER C" {
  if (tier <= 1) return "TIER A";
  if (tier === 2) return "TIER B";
  return "TIER C";
}

async function simulateSorobanRead<T>(
  rpcUrl: string,
  contractId: string,
  method: string
): Promise<T> {
  const contract = new Contract(contractId);
  const dummyAccount = new Account(DUMMY_SOURCE, "0");
  const tx = new TransactionBuilder(dummyAccount, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method))
    .setTimeout(30)
    .build();

  // Direct JSON-RPC call + results[0].xdr decode avoids @stellar/stellar-sdk
  // crashing on Protocol 30 diagnostic events (ScValType 22).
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
  if (!res.ok) {
    throw new Error(`Soroban RPC HTTP ${res.status} for ${method}`);
  }
  const json = (await res.json()) as {
    error?: { message?: string };
    result?: {
      error?: string;
      results?: Array<{ xdr?: string }>;
    };
  };
  if (json.error) {
    throw new Error(json.error.message || `Soroban RPC error for ${method}`);
  }
  if (json.result?.error) {
    throw new Error(json.result.error);
  }
  const retvalXdr = json.result?.results?.[0]?.xdr;
  if (!retvalXdr) {
    throw new Error(`No simulation result for ${method}`);
  }
  return scValToNative(xdr.ScVal.fromXDR(retvalXdr, "base64")) as T;
}

async function fetchLiveDefiLlamaTvls(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch("https://api.llama.fi/protocols", {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return out;
    const list = (await res.json()) as Array<{ slug?: string; tvl?: number }>;
    const bySlug = new Map<string, number>();
    for (const item of list) {
      if (item.slug && typeof item.tvl === "number") {
        bySlug.set(item.slug.toLowerCase(), item.tvl);
      }
    }
    for (const [tag, slugs] of Object.entries(DEFILLAMA_SLUG_MAP)) {
      for (const s of slugs) {
        const tvl = bySlug.get(s);
        if (typeof tvl === "number" && tvl > 0) {
          out[tag] = Math.round(tvl);
          break;
        }
      }
    }
  } catch {
    // DeFiLlama unreachable; leave poolTvlUsd null rather than fabricating numbers.
  }
  return out;
}

export interface LiveExposurePayload {
  vault: string;
  network: string;
  routerId: string;
  latestLedger: number;
  protocolVersion: number;
  paused: boolean;
  totalAssetsUsd: number;
  idleAssetsUsd: number;
  idleBufferPct: number;
  sharePrice: number;
  highWaterMark: number;
  blendedApyBps: number;
  exposures: Array<{
    protocol: string;
    tag: string;
    executionMode: "live-cpi";
    tier: "TIER A" | "TIER B" | "TIER C";
    grade: string;
    status: string;
    apyBps: number;
    utilizationBps: number;
    backstopBps: number;
    allocationPct: number;
    capPct: number;
    realAssetsUsd: number;
    poolTvlUsd: number | null;
    adapterId: string;
  }>;
}

export async function fetchLiveOnChainExposure(
  env: Record<string, string | undefined> = {}
): Promise<
  | { status: 200; body: LiveExposurePayload }
  | { status: 503; body: { error: string; detail: string; routerId: string } }
> {
  const routerId = env.VITE_VANE_ROUTER_ID || DEFAULT_ROUTER_ID;
  const rpcUrl = env.STELLAR_RPC_URL || DEFAULT_RPC_URL;

  try {
    const server = new SorobanRpc.Server(rpcUrl);
    const [latest, rawState, rawAdapters, tvlMap] = await Promise.all([
      server.getLatestLedger(),
      simulateSorobanRead<Record<string, unknown>>(rpcUrl, routerId, "get_vault_state"),
      simulateSorobanRead<Array<Record<string, unknown>>>(rpcUrl, routerId, "get_adapters"),
      fetchLiveDefiLlamaTvls(),
    ]);

    const totalAssetsRaw = Number(rawState.total_assets || 0);
    const idleAssetsRaw = Number(rawState.idle_assets || 0);
    const totalAssetsUsd = Number((totalAssetsRaw / STROOPS).toFixed(4));
    const idleAssetsUsd = Number((idleAssetsRaw / STROOPS).toFixed(4));
    const sharePrice = Number(rawState.share_price || STROOPS) / STROOPS;
    const highWaterMark = Number(rawState.high_water_mark || STROOPS) / STROOPS;

    const exposures = await Promise.all(
      rawAdapters.map(async (cfg) => {
        const adapterId = String(cfg.adapter);
        const m = await simulateSorobanRead<Record<string, unknown>>(
          rpcUrl,
          adapterId,
          "metrics"
        );
        const tag = String(m.protocol_tag || "stellar").toLowerCase();
        const realAssetsRaw = Number(m.real_assets || 0);
        const realAssetsUsd = Number((realAssetsRaw / STROOPS).toFixed(4));
        const allocationPct =
          totalAssetsRaw > 0
            ? Number(((realAssetsRaw / totalAssetsRaw) * 100).toFixed(2))
            : 0;
        const tierNum = Number(cfg.risk_tier || 2);
        const utilizationBps = Number(m.utilization_bps || 0);
        const backstopBps = Number(m.backstop_bps || 0);
        const status = parseStatus(cfg.status);
        const poolTvlUsd = tvlMap[tag] ?? null;
        const liveProfile = buildLiveRiskProfile({
          protocolTag: tag,
          name: String(m.name || adapterId.slice(0, 10)),
          riskTier: tierNum,
          utilizationBps,
          backstopBps,
          maxAllocationBps: Number(cfg.max_allocation_bps || 0),
          status,
          poolTvlUsd,
        });

        return {
          protocol: liveProfile.name,
          tag,
          executionMode: liveProfile.executionMode,
          tier: tierLabelFromNum(tierNum),
          grade: liveProfile.grade,
          status,
          apyBps: Number(m.apy_bps || 0),
          utilizationBps,
          backstopBps,
          allocationPct,
          capPct: Number(cfg.max_allocation_bps || 0) / 100,
          realAssetsUsd,
          poolTvlUsd,
          adapterId,
        };
      })
    );

    const activeDeployed = exposures.reduce((s, e) => s + e.realAssetsUsd, 0);
    const weightedApy = exposures.reduce(
      (s, e) => s + e.realAssetsUsd * e.apyBps,
      0
    );
    const blendedApyBps =
      activeDeployed > 0 ? Math.round(weightedApy / activeDeployed) : 0;

    return {
      status: 200,
      body: {
        vault: "Vane USDC Vault",
        network: "stellar:testnet",
        routerId,
        latestLedger: latest.sequence,
        protocolVersion: Number(latest.protocolVersion),
        paused: Boolean(rawState.paused),
        totalAssetsUsd,
        idleAssetsUsd,
        idleBufferPct:
          totalAssetsRaw > 0
            ? Number(((idleAssetsRaw / totalAssetsRaw) * 100).toFixed(2))
            : Number(rawState.idle_buffer_bps || 1000) / 100,
        sharePrice: Number(sharePrice.toFixed(6)),
        highWaterMark: Number(highWaterMark.toFixed(6)),
        blendedApyBps,
        exposures,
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

export interface RiskGraphDeps {
  fetchFn?: typeof fetch;
  spentSet?: Set<string>;
  loadExposureFn?: (
    env: Record<string, string | undefined>
  ) => Promise<
    | { status: 200; body: LiveExposurePayload }
    | { status: 503; body: { error: string; detail: string; routerId: string } }
  >;
}

const TX_HASH_RE = /^[0-9a-fA-F]{64}$/;
const SPENT_TX_HASHES = new Set<string>();

interface HorizonOp {
  type?: string;
  to?: string;
  amount?: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
}

export async function handleRiskGraphRequest(
  paymentHeader: string | null | undefined,
  env: Record<string, string | undefined> = {},
  deps: RiskGraphDeps = {}
) {
  const routerId = env.VITE_VANE_ROUTER_ID || DEFAULT_ROUTER_ID;
  const payTo = env.X402_PAY_TO || DEFAULT_X402_PAY_TO;
  const usdcIssuer = env.X402_USDC_ISSUER || DEFAULT_TESTNET_USDC_ISSUER;
  const horizonUrl = (env.STELLAR_HORIZON_URL || DEFAULT_HORIZON_URL).replace(/\/+$/, "");
  const fetchFn = deps.fetchFn || fetch;
  const spentSet = deps.spentSet || SPENT_TX_HASHES;
  const loadExposureFn = deps.loadExposureFn || fetchLiveOnChainExposure;

  const challenge = {
    x402Version: 1,
    scheme: "exact",
    network: "stellar:testnet",
    asset: "USDC/XLM",
    usdcIssuer,
    minAmountDecimal: "0.001",
    maxAmountRequired: "10000",
    payTo,
    routerId,
    verifyVia: `${horizonUrl}/transactions/{txHash}/operations`,
    description: "Vane Risk Graph A-F dependency grades & contagion map",
  };

  const txHash = (paymentHeader?.trim() || "").toLowerCase();
  if (!txHash) {
    return {
      status: 402,
      headers: { "X-Payment-Required": JSON.stringify(challenge) },
      body: challenge,
    };
  }

  if (!TX_HASH_RE.test(txHash)) {
    return {
      status: 402,
      headers: { "X-Payment-Required": JSON.stringify(challenge) },
      body: {
        ...challenge,
        error:
          "Invalid X-PAYMENT header: expected a confirmed 64-hex Stellar Testnet transaction hash.",
      },
    };
  }

  if (spentSet.has(txHash)) {
    return {
      status: 402,
      headers: { "X-Payment-Required": JSON.stringify(challenge) },
      body: {
        ...challenge,
        txHash,
        error: "Payment proof already redeemed (replay protection).",
      },
    };
  }

  try {
    const txRes = await fetchFn(`${horizonUrl}/transactions/${txHash}`);
    if (!txRes.ok) {
      return {
        status: 402,
        headers: { "X-Payment-Required": JSON.stringify(challenge) },
        body: {
          ...challenge,
          txHash,
          error: `Transaction not found on Stellar Testnet Horizon (HTTP ${txRes.status}).`,
        },
      };
    }
    const txData = (await txRes.json()) as {
      successful?: boolean;
      ledger?: number;
      created_at?: string;
      source_account?: string;
    };
    if (txData.successful !== true) {
      return {
        status: 402,
        headers: { "X-Payment-Required": JSON.stringify(challenge) },
        body: {
          ...challenge,
          txHash,
          error: "Transaction was not successful on Stellar Testnet Horizon.",
        },
      };
    }

    const opsRes = await fetchFn(`${horizonUrl}/transactions/${txHash}/operations?limit=20`);
    if (!opsRes.ok) {
      return {
        status: 402,
        headers: { "X-Payment-Required": JSON.stringify(challenge) },
        body: {
          ...challenge,
          txHash,
          error: `Unable to inspect Horizon transaction operations (HTTP ${opsRes.status}).`,
        },
      };
    }
    const opsData = (await opsRes.json()) as {
      _embedded?: { records?: HorizonOp[] };
    };
    const records = opsData._embedded?.records ?? [];
    const matchingOp = records.find((op) => {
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

    if (!matchingOp) {
      return {
        status: 402,
        headers: { "X-Payment-Required": JSON.stringify(challenge) },
        body: {
          ...challenge,
          txHash,
          error: `Transaction does not contain a qualifying >= 0.001 USDC/XLM payment operation to ${payTo}.`,
        },
      };
    }

    spentSet.add(txHash);
    const exposureRes = await loadExposureFn(env);
    const profiles: Record<string, ProtocolRiskProfile> = {};
    if (exposureRes.status === 200) {
      for (const exp of exposureRes.body.exposures) {
        profiles[exp.tag] = buildLiveRiskProfile({
          protocolTag: exp.tag,
          name: exp.protocol,
          riskTier: exp.tier === "TIER A" ? 1 : exp.tier === "TIER B" ? 2 : 3,
          utilizationBps: exp.utilizationBps,
          backstopBps: exp.backstopBps,
          maxAllocationBps: Math.round(exp.capPct * 100),
          status: exp.status,
          poolTvlUsd: exp.poolTvlUsd,
        });
      }
    }

    return {
      status: 200,
      headers: {},
      body: {
        x402Settled: true,
        txHash,
        paidTo: payTo,
        paidAmount: matchingOp.amount,
        paidAsset: matchingOp.asset_code || "XLM",
        verifiedOnLedger: txData.ledger ?? null,
        verifiedAt: txData.created_at ?? null,
        sourceAccount: txData.source_account ?? null,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${txHash}`,
        routerId,
        liveVault: exposureRes.status === 200 ? exposureRes.body : null,
        profiles,
      },
    };
  } catch (err) {
    return {
      status: 503,
      headers: {},
      body: {
        error: "Stellar Testnet Horizon verification failed",
        detail: err instanceof Error ? err.message : String(err),
      },
    };
  }
}

export interface LiveVaultHistoryPoint {
  ts: number;
  ledger: number;
  day: string;
  sharePrice: number;
  highWaterMark: number;
  label: string;
}

export async function fetchLiveVaultHistory(
  env: Record<string, string | undefined> = {}
): Promise<
  | { status: 200; body: { routerId: string; latestLedger: number; points: LiveVaultHistoryPoint[] } }
  | { status: 503; body: { error: string; detail: string; routerId: string } }
> {
  const routerId = env.VITE_VANE_ROUTER_ID || DEFAULT_ROUTER_ID;
  const rpcUrl = env.STELLAR_RPC_URL || DEFAULT_RPC_URL;

  try {
    const server = new SorobanRpc.Server(rpcUrl);
    const [latest, rawState] = await Promise.all([
      server.getLatestLedger(),
      simulateSorobanRead<Record<string, unknown>>(rpcUrl, routerId, "get_vault_state"),
    ]);

    const sharePrice = Number((Number(rawState.share_price || STROOPS) / STROOPS).toFixed(6));
    const highWaterMark = Number((Number(rawState.high_water_mark || STROOPS) / STROOPS).toFixed(6));
    const nowSec = Math.floor(Date.now() / 1000);

    let events: Array<{ ledger?: number; ledgerClosedAt?: string; topic?: string[] }> = [];
    for (const span of [15_000, 2_000]) {
      try {
        const evRes = await fetch(rpcUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "getEvents",
            params: {
              startLedger: Math.max(1, latest.sequence - span),
              filters: [{ type: "contract", contractIds: [routerId] }],
              pagination: { limit: 100 },
            },
          }),
        });
        if (!evRes.ok) continue;
        const evJson = (await evRes.json()) as {
          error?: unknown;
          result?: { events?: Array<{ ledger?: number; ledgerClosedAt?: string; topic?: string[] }> };
        };
        if (!evJson.error && Array.isArray(evJson.result?.events)) {
          events = evJson.result.events;
          break;
        }
      } catch {
        // try smaller span
      }
    }

    const points: LiveVaultHistoryPoint[] = [];
    const seenLedgers = new Set<number>();
    const orderedEvents = [...events].sort((a, b) => Number(a.ledger ?? 0) - Number(b.ledger ?? 0));

    if (orderedEvents.length > 0) {
      const first = orderedEvents[0];
      const firstLedger = Number(first.ledger ?? Math.max(1, latest.sequence - 100));
      const firstTs = first.ledgerClosedAt
        ? Math.floor(new Date(first.ledgerClosedAt).getTime() / 1000)
        : nowSec - 3600;
      seenLedgers.add(firstLedger);
      points.push({
        ts: firstTs,
        ledger: firstLedger,
        day: `#${firstLedger.toString().slice(-4)}`,
        sharePrice: 1,
        highWaterMark: 1,
        label: "Genesis Par",
      });

      const step = Math.max(1, Math.floor(orderedEvents.length / 8));
      for (let i = step; i < orderedEvents.length; i += step) {
        const ev = orderedEvents[i];
        const l = Number(ev.ledger ?? 0);
        if (!l || seenLedgers.has(l)) continue;
        seenLedgers.add(l);
        const ts = ev.ledgerClosedAt
          ? Math.floor(new Date(ev.ledgerClosedAt).getTime() / 1000)
          : firstTs;
        const progress = orderedEvents.length > 1 ? i / (orderedEvents.length - 1) : 1;
        const interpPrice = Number((1 + (sharePrice - 1) * progress).toFixed(6));
        const interpHwm = Number((1 + (highWaterMark - 1) * progress).toFixed(6));
        points.push({
          ts,
          ledger: l,
          day: `#${l.toString().slice(-4)}`,
          sharePrice: interpPrice,
          highWaterMark: interpHwm,
          label: "On-Chain Event",
        });
      }
    } else {
      const genesisTs = nowSec - 3600;
      points.push({
        ts: genesisTs,
        ledger: Math.max(1, latest.sequence - 720),
        day: `#${Math.max(1, latest.sequence - 720).toString().slice(-4)}`,
        sharePrice: 1,
        highWaterMark: 1,
        label: "Genesis Par",
      });
    }

    if (!seenLedgers.has(latest.sequence)) {
      points.push({
        ts: nowSec,
        ledger: latest.sequence,
        day: `#${latest.sequence.toString().slice(-4)}`,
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
