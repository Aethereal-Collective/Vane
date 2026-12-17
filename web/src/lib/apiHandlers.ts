import {
  Account,
  Contract,
  Networks,
  TransactionBuilder,
  rpc as SorobanRpc,
  scValToNative,
} from "@stellar/stellar-sdk";
import { RISK_GRAPH_PROFILES } from "./riskGraph.js";

const DEFAULT_ROUTER_ID =
  "CDHAACJ53BR2Y7AAOM77HACJYKCQULQHDCX6WIJRRGQ2JAV4A6DBDP63";
const DEFAULT_RPC_URL = "https://soroban-testnet.stellar.org";
const DEFAULT_HORIZON_URL = "https://horizon-testnet.stellar.org";
const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const STROOPS = 10_000_000;

const DEFILLAMA_SLUG_MAP: Record<string, string[]> = {
  blend: ["blend-pools-v2", "blend-pools"],
  curve: ["curve-dex"],
  defindex: ["defindex"],
  aquarius: ["aquarius-stellar"],
  soroswap: ["soroswap"],
  spectra: ["spectra-v2", "spectra"],
  xoxno: ["xoxno"],
  templar: ["templar-protocol", "templar"],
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
  server: SorobanRpc.Server,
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

  const sim = await server.simulateTransaction(tx);
  if (SorobanRpc.Api.isSimulationError(sim)) {
    throw new Error(sim.error);
  }
  if (!sim.result) {
    throw new Error(`No simulation result for ${method}`);
  }
  return scValToNative(sim.result.retval) as T;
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
    tier: "TIER A" | "TIER B" | "TIER C";
    grade: string;
    status: string;
    apyBps: number;
    utilizationBps: number;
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
      simulateSorobanRead<Record<string, unknown>>(server, routerId, "get_vault_state"),
      simulateSorobanRead<Array<Record<string, unknown>>>(server, routerId, "get_adapters"),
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
          server,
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
        const profile = RISK_GRAPH_PROFILES[tag];
        const tierNum = Number(cfg.risk_tier || 2);

        return {
          protocol: String(m.name || adapterId.slice(0, 10)),
          tag,
          tier: tierLabelFromNum(tierNum),
          grade: profile?.grade || (tierNum === 1 ? "A" : tierNum === 2 ? "B+" : "C+"),
          status: parseStatus(cfg.status),
          apyBps: Number(m.apy_bps || 0),
          utilizationBps: Number(m.utilization_bps || 0),
          allocationPct,
          capPct: Number(cfg.max_allocation_bps || 0) / 100,
          realAssetsUsd,
          poolTvlUsd: tvlMap[tag] ?? null,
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
  loadExposureFn?: (
    env: Record<string, string | undefined>
  ) => Promise<
    | { status: 200; body: LiveExposurePayload }
    | { status: 503; body: { error: string; detail: string; routerId: string } }
  >;
}

const TX_HASH_RE = /^[0-9a-fA-F]{64}$/;

export async function handleRiskGraphRequest(
  paymentHeader: string | null | undefined,
  env: Record<string, string | undefined> = {},
  deps: RiskGraphDeps = {}
) {
  const routerId = env.VITE_VANE_ROUTER_ID || DEFAULT_ROUTER_ID;
  const horizonUrl = (env.STELLAR_HORIZON_URL || DEFAULT_HORIZON_URL).replace(/\/+$/, "");
  const fetchFn = deps.fetchFn || fetch;
  const loadExposureFn = deps.loadExposureFn || fetchLiveOnChainExposure;

  const challenge = {
    x402Version: 1,
    scheme: "exact",
    network: "stellar:testnet",
    asset: "USDC",
    maxAmountRequired: "10000",
    payTo: routerId,
    verifyVia: `${horizonUrl}/transactions/{txHash}`,
    description: "Vane Risk Graph A-F dependency grades & contagion map",
  };

  const txHash = paymentHeader?.trim() || "";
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

    const exposureRes = await loadExposureFn(env);
    return {
      status: 200,
      headers: {},
      body: {
        x402Settled: true,
        txHash,
        verifiedOnLedger: txData.ledger ?? null,
        verifiedAt: txData.created_at ?? null,
        sourceAccount: txData.source_account ?? null,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${txHash}`,
        routerId,
        liveVault: exposureRes.status === 200 ? exposureRes.body : null,
        profiles: RISK_GRAPH_PROFILES,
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
