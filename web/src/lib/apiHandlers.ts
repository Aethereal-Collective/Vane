import {
  Account,
  Address,
  Contract,
  Networks,
  StrKey,
  TransactionBuilder,
  rpc as SorobanRpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { getCache } from "@vercel/functions";
import { buildLiveRiskProfile, type ProtocolRiskProfile } from "./riskGraph.js";

const DEFAULT_ROUTER_ID =
  "CDXF45B2NDV36EF236BYDEWA76SCY77MBFMG5AK7I3W77IS4FJPVAGZB";

const VAULT_ROUTERS: Record<
  "usdc" | "xlm" | "eur",
  { id: "usdc" | "xlm" | "eur"; routerId: string; vaultName: string; assetSymbol: string; shareSymbol: string }
> = {
  usdc: {
    id: "usdc",
    routerId: "CAH4AATIQZSYNI7ATXS6NCEOEHAPQSW6IIJNS6FZCQXG3E5OQQ3GDZUU",
    vaultName: "Vane USDC Vault",
    assetSymbol: "USDC",
    shareSymbol: "vUSDC",
  },
  xlm: {
    id: "xlm",
    routerId: "CDXF45B2NDV36EF236BYDEWA76SCY77MBFMG5AK7I3W77IS4FJPVAGZB",
    vaultName: "Vane XLM Vault",
    assetSymbol: "XLM",
    shareSymbol: "vXLM",
  },
  eur: {
    id: "eur",
    routerId: "CBL3YRUWNB3QBPCCHP54NXXH73X37NNYSLWV6OUZFP2IYEBV7PO4FA7J",
    vaultName: "Vane EUR Vault",
    assetSymbol: "EUR",
    shareSymbol: "vEUR",
  },
};

export function resolveVaultParam(
  vaultParam?: string,
  env: Record<string, string | undefined> = {}
) {
  const key = (vaultParam || "").toLowerCase();
  if (key === "usdc") {
    return {
      ...VAULT_ROUTERS.usdc,
      routerId: env.VITE_VANE_USDC_ROUTER_ID || VAULT_ROUTERS.usdc.routerId,
    };
  }
  if (key === "eur" || key === "eurc") {
    return {
      ...VAULT_ROUTERS.eur,
      routerId: env.VITE_VANE_EUR_ROUTER_ID || VAULT_ROUTERS.eur.routerId,
    };
  }
  if (key === "xlm") {
    return {
      ...VAULT_ROUTERS.xlm,
      routerId: env.VITE_VANE_XLM_ROUTER_ID || env.VITE_VANE_ROUTER_ID || VAULT_ROUTERS.xlm.routerId,
    };
  }
  const fallbackRouter = env.VITE_VANE_ROUTER_ID || DEFAULT_ROUTER_ID;
  if (fallbackRouter === VAULT_ROUTERS.usdc.routerId) return VAULT_ROUTERS.usdc;
  if (fallbackRouter === VAULT_ROUTERS.eur.routerId) return VAULT_ROUTERS.eur;
  return { ...VAULT_ROUTERS.xlm, routerId: fallbackRouter };
}
const DEFAULT_X402_PAY_TO =
  "GDKGQ63QUJY5YJMCXJLQQN4HOMQ2XSL5NVYZZXL4YJSPWBEVHEGFXBCL";
const DEFAULT_TESTNET_USDC_ISSUER =
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const DEFAULT_RPC_URL = "https://soroban-testnet.stellar.org";
const DEFAULT_HORIZON_URL = "https://horizon-testnet.stellar.org";
const REFLECTOR_ORACLE_ID = "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";
const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const STROOPS = 10_000_000;

const DEFILLAMA_SLUG_MAP: Record<string, string[]> = {
  blend: ["blend-pools-v2.1", "blend-pools-v2", "blend-pools"],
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
  method: string,
  args: xdr.ScVal[] = []
): Promise<T> {
  const contract = new Contract(contractId);
  const dummyAccount = new Account(DUMMY_SOURCE, "0");
  const tx = new TransactionBuilder(dummyAccount, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  // Direct JSON-RPC call + results[0].xdr decode avoids @stellar/stellar-sdk
  // crashing on Protocol 30 diagnostic events (ScValType 22).
  // Retry up to 3 times on transient 429 / 5xx / network errors.
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "simulateTransaction",
    params: { transaction: tx.toXDR() },
  });

  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: controller.signal,
      });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`Soroban RPC HTTP ${res.status} for ${method}`);
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
          continue;
        }
        throw lastErr;
      }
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
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes("abort") ||
        msg.includes("fetch") ||
        msg.includes("network") ||
        msg.includes("Soroban RPC HTTP 429") ||
        msg.includes("Soroban RPC HTTP 5");
      if (isTransient && attempt < 2) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`Soroban RPC failed for ${method}`);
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

const DEFILLAMA_YIELD_PROJECT_MAP: Record<string, string[]> = {
  blend: ["blend-pools-v2.1", "blend-pools-v2", "blend-pools"],
  defindex: ["defindex"],
  aquarius: ["aquarius-stellar", "aquarius"],
  soroswap: ["soroswap-amm", "soroswap"],
  soroswap_b: ["soroswap-amm", "soroswap"],
};

async function fetchLiveDefiLlamaYieldSplits(): Promise<
  Record<string, { baseRatio: number; rewardRatio: number }>
> {
  const out: Record<string, { baseRatio: number; rewardRatio: number }> = {};
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch("https://yields.llama.fi/pools", {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return out;
    const json = (await res.json()) as {
      data?: Array<{
        chain?: string;
        project?: string;
        symbol?: string;
        tvlUsd?: number;
        apyBase?: number | null;
        apyReward?: number | null;
      }>;
    };
    const stellarPools = (json.data ?? []).filter(
      (p) => String(p.chain ?? "").toLowerCase() === "stellar"
    );
    for (const [tag, projects] of Object.entries(DEFILLAMA_YIELD_PROJECT_MAP)) {
      const candidates = stellarPools
        .filter((p) => projects.includes(String(p.project ?? "").toLowerCase()))
        .sort((a, b) => Number(b.tvlUsd ?? 0) - Number(a.tvlUsd ?? 0));
      const best = candidates[0];
      if (!best) continue;
      const base = Math.max(0, Number(best.apyBase ?? 0));
      const reward = Math.max(0, Number(best.apyReward ?? 0));
      if (base + reward > 0) {
        out[tag] = { baseRatio: base, rewardRatio: reward };
      }
    }
  } catch {
    // DeFiLlama yields unreachable; leave split empty.
  }
  return out;
}

export interface LiveExposurePayload {
  vaultId?: "usdc" | "xlm" | "eur";
  vault: string;
  assetSymbol?: string;
  shareSymbol?: string;
  network: string;
  routerId: string;
  latestLedger: number;
  protocolVersion: number;
  paused: boolean;
  totalAssets?: number;
  idleAssets?: number;
  totalAssetsUsd: number;
  idleAssetsUsd: number;
  usdPerUnit?: number;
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
    baseApyBps?: number;
    rewardApyBps?: number;
    utilizationBps: number;
    backstopBps: number;
    allocationPct: number;
    capPct: number;
    realAssets?: number;
    principal?: number;
    apySource?: "live-reserve" | "curator-estimate";
    realAssetsUsd: number;
    poolTvlUsd: number | null;
    mainnetReferenceTvlUsd?: number | null;
    adapterId: string;
  }>;
}

export async function fetchLiveOnChainExposure(
  env: Record<string, string | undefined> = {},
  vaultParam?: string
): Promise<
  | { status: 200; body: LiveExposurePayload }
  | { status: 503; body: { error: string; detail: string; routerId: string } }
> {
  const resolvedVault = resolveVaultParam(vaultParam, env);
  const routerId = resolvedVault.routerId;
  const rpcUrl = env.STELLAR_RPC_URL || DEFAULT_RPC_URL;

  try {
    const server = new SorobanRpc.Server(rpcUrl);
    const [latest, rawState, rawAdapters, tvlMap, yieldSplitMap] = await Promise.all([
      server.getLatestLedger(),
      simulateSorobanRead<Record<string, unknown>>(rpcUrl, routerId, "get_vault_state"),
      simulateSorobanRead<Array<Record<string, unknown>>>(rpcUrl, routerId, "get_adapters"),
      fetchLiveDefiLlamaTvls(),
      fetchLiveDefiLlamaYieldSplits(),
    ]);

    const totalAssetsRaw = Number(rawState.total_assets || 0);
    const idleAssetsRaw = Number(rawState.idle_assets || 0);
    const totalAssets = Number((totalAssetsRaw / STROOPS).toFixed(4));
    const idleAssets = Number((idleAssetsRaw / STROOPS).toFixed(4));

    let usdPerUnit = 1;
    if (resolvedVault.id === "xlm" || resolvedVault.id === "eur") {
      try {
        const sym = resolvedVault.id === "xlm" ? "XLM" : "EURC";
        const assetVal = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(sym)]);
        const [dec, spot] = await Promise.all([
          simulateSorobanRead<number>(rpcUrl, REFLECTOR_ORACLE_ID, "decimals").catch(() => 14),
          simulateSorobanRead<{ price?: bigint | number } | null>(rpcUrl, REFLECTOR_ORACLE_ID, "lastprice", [assetVal]).catch(() => null),
        ]);
        if (spot?.price != null) {
          const p = Number(spot.price) / Math.pow(10, Number(dec || 14));
          if (Number.isFinite(p) && p > 0) usdPerUnit = p;
        }
      } catch {
        usdPerUnit = resolvedVault.id === "eur" ? 1.08 : 0.11;
      }
    }

    const totalAssetsUsd = Number((totalAssets * usdPerUnit).toFixed(2));
    const idleAssetsUsd = Number((idleAssets * usdPerUnit).toFixed(2));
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
        const realAssets = Number((realAssetsRaw / STROOPS).toFixed(4));
        const realAssetsUsd = Number((realAssets * usdPerUnit).toFixed(2));
        const allocationPct =
          totalAssetsRaw > 0
            ? Number(((realAssetsRaw / totalAssetsRaw) * 100).toFixed(2))
            : 0;
        const tierNum = Number(cfg.risk_tier || 2);
        const utilizationBps = Number(m.utilization_bps || 0);
        const backstopBps = Number(m.backstop_bps || 0);
        const status = parseStatus(cfg.status);
        const mainnetReferenceTvlUsd = tvlMap[tag] ?? null;
        const poolTvlUsd = tag === "soroswap" ? null : mainnetReferenceTvlUsd;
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

        const apyBps = Number(m.apy_bps || 0);
        const split = yieldSplitMap[tag];
        const baseApyBps =
          split && split.baseRatio + split.rewardRatio > 0
            ? Math.round((apyBps * split.baseRatio) / (split.baseRatio + split.rewardRatio))
            : apyBps;
        const rewardApyBps = Math.max(0, apyBps - baseApyBps);

        return {
          protocol: liveProfile.name,
          tag,
          executionMode: liveProfile.executionMode,
          tier: tierLabelFromNum(tierNum),
          grade: liveProfile.grade,
          status,
          apyBps,
          baseApyBps,
          rewardApyBps,
          utilizationBps,
          backstopBps,
          allocationPct,
          capPct: Number(cfg.max_allocation_bps || 0) / 100,
          realAssets,
          principal: Number((Number(m.principal || 0) / STROOPS).toFixed(4)),
          apySource: tag === "blend" ? "live-reserve" as const : "curator-estimate" as const,
          realAssetsUsd,
          poolTvlUsd,
          mainnetReferenceTvlUsd,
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
        vaultId: resolvedVault.id,
        vault: resolvedVault.vaultName,
        assetSymbol: resolvedVault.assetSymbol,
        shareSymbol: resolvedVault.shareSymbol,
        network: "stellar:testnet",
        routerId,
        latestLedger: latest.sequence,
        protocolVersion: Number(latest.protocolVersion),
        paused: Boolean(rawState.paused),
        totalAssets,
        idleAssets,
        totalAssetsUsd,
        idleAssetsUsd,
        usdPerUnit,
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

export interface ReplayStore {
  has(txHash: string): Promise<boolean> | boolean;
  add(txHash: string): Promise<unknown> | unknown;
}

export interface RiskGraphDeps {
  fetchFn?: typeof fetch;
  spentSet?: Set<string>;
  replayStore?: ReplayStore;
  loadExposureFn?: (
    env: Record<string, string | undefined>,
    vaultParam?: string
  ) => Promise<
    | { status: 200; body: LiveExposurePayload }
    | { status: 503; body: { error: string; detail: string; routerId: string } }
  >;
}

const TX_HASH_RE = /^[0-9a-fA-F]{64}$/;
const SPENT_TX_HASHES = new Set<string>();

function createDefaultReplayStore(): ReplayStore {
  return {
    async has(txHash: string): Promise<boolean> {
      if (SPENT_TX_HASHES.has(txHash)) return true;
      try {
        const cache = getCache({ namespace: "vane-x402" });
        const hit = await cache.get(txHash);
        if (hit !== null && hit !== undefined) {
          SPENT_TX_HASHES.add(txHash);
          return true;
        }
      } catch {
        // Outside Vercel runtime (local dev / Vitest), fall back to in-memory set.
      }
      return false;
    },
    async add(txHash: string): Promise<void> {
      SPENT_TX_HASHES.add(txHash);
      try {
        const cache = getCache({ namespace: "vane-x402" });
        await cache.set(
          txHash,
          { redeemedAt: Date.now() },
          { ttl: 2_592_000, tags: ["x402-spent"] }
        );
      } catch {
        // Ignore when Vercel Runtime Cache is unavailable.
      }
    },
  };
}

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
  deps: RiskGraphDeps = {},
  vaultParam?: string
) {
  const routerId = vaultParam ? resolveVaultParam(vaultParam, env).routerId : (env.VITE_VANE_ROUTER_ID || DEFAULT_ROUTER_ID);
  const payTo = env.X402_PAY_TO || DEFAULT_X402_PAY_TO;
  const usdcIssuer = env.X402_USDC_ISSUER || DEFAULT_TESTNET_USDC_ISSUER;
  const horizonUrl = (env.STELLAR_HORIZON_URL || DEFAULT_HORIZON_URL).replace(/\/+$/, "");
  const fetchFn = deps.fetchFn || fetch;
  const replayStore: ReplayStore =
    deps.replayStore || deps.spentSet || createDefaultReplayStore();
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

  if (await replayStore.has(txHash)) {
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
    let txRes = await fetchFn(`${horizonUrl}/transactions/${txHash}`);
    for (let attempt = 0; attempt < 3 && txRes.status === 404; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      txRes = await fetchFn(`${horizonUrl}/transactions/${txHash}`);
    }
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
    if (txData.created_at) {
      const txAgeMs = Date.now() - Date.parse(txData.created_at);
      if (Number.isFinite(txAgeMs) && txAgeMs > 86_400_000) {
        return {
          status: 402,
          headers: { "X-Payment-Required": JSON.stringify(challenge) },
          body: {
            ...challenge,
            txHash,
            error: "Payment transaction is older than 24 hours.",
          },
        };
      }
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
      if (!Number.isFinite(amt)) return false;
      if (op.asset_type === "native") return amt >= 0.01;
      return op.asset_code === "USDC" && op.asset_issuer === usdcIssuer && amt >= 0.001;
    });

    if (!matchingOp) {
      return {
        status: 402,
        headers: { "X-Payment-Required": JSON.stringify(challenge) },
        body: {
          ...challenge,
          txHash,
          error: `Transaction does not contain a qualifying >= 0.001 USDC or >= 0.01 XLM payment operation to ${payTo}.`,
        },
      };
    }

    await replayStore.add(txHash);
    const exposureRes = await loadExposureFn(env, vaultParam);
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
  env: Record<string, string | undefined> = {},
  days = 30,
  vaultParam?: string
): Promise<
  | { status: 200; body: { routerId: string; latestLedger: number; days: number; points: LiveVaultHistoryPoint[] } }
  | { status: 503; body: { error: string; detail: string; routerId: string } }
> {
  const routerId = resolveVaultParam(vaultParam, env).routerId;
  const rpcUrl = env.STELLAR_RPC_URL || DEFAULT_RPC_URL;
  const horizonUrl = env.STELLAR_HORIZON_URL || DEFAULT_HORIZON_URL;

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
      server.getLatestLedger(),
      simulateSorobanRead<Record<string, unknown>>(rpcUrl, routerId, "get_vault_state"),
    ]);

    const sharePrice = Number((Number(rawState.share_price || STROOPS) / STROOPS).toFixed(6));
    const highWaterMark = Number((Number(rawState.high_water_mark || STROOPS) / STROOPS).toFixed(6));
    const nowSec = Math.floor(Date.now() / 1000);
    const oldestAllowed = Math.max(
      1,
      Number(healthRes?.result?.oldestLedger ?? Math.max(1, latest.sequence - 10_000)) + 25
    );

    const events: Array<{ id?: string; ledger?: number; ledgerClosedAt?: string; topic?: unknown[]; value?: unknown }> = [];
    const seenEventIds = new Set<string>();
    const fetchHistoryWindow = async (startLedger: number, maxPages: number) => {
      let cursor: string | undefined;
      for (let page = 0; page < maxPages; page++) {
        const params: Record<string, unknown> = cursor
          ? {
              cursor,
              filters: [{ type: "contract", contractIds: [routerId] }],
              pagination: { limit: 200 },
            }
          : {
              startLedger,
              filters: [{ type: "contract", contractIds: [routerId] }],
              pagination: { limit: 200 },
            };
        const evRes = await fetch(rpcUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "getEvents",
            params,
          }),
        });
        if (!evRes.ok) break;
        const evJson = (await evRes.json()) as {
          error?: unknown;
          result?: {
            cursor?: string;
            events?: Array<{ id?: string; ledger?: number; ledgerClosedAt?: string; topic?: unknown[]; value?: unknown }>;
          };
        };
        if (evJson.error || !Array.isArray(evJson.result?.events)) break;
        const batch = evJson.result.events;
        for (const item of batch) {
          const key = String(item.id ?? `${item.ledger ?? 0}-${item.ledgerClosedAt ?? ""}`);
          if (!seenEventIds.has(key)) {
            seenEventIds.add(key);
            events.push(item);
          }
        }
        if (batch.length < 200 || !evJson.result.cursor || evJson.result.cursor === cursor) {
          break;
        }
        cursor = evJson.result.cursor;
      }
    };
    try {
      const recentStart = Math.max(oldestAllowed, latest.sequence - 2_500);
      await fetchHistoryWindow(recentStart, 5);
      if (events.length < 80 && recentStart > oldestAllowed) {
        const olderStart = Math.max(oldestAllowed, latest.sequence - 15_000);
        await fetchHistoryWindow(olderStart, 4);
      }
    } catch {
      // continue with collected events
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

    const decodeEventPrice = (ev: { topic?: unknown[]; value?: unknown }): { price: number | null; label: string } => {
      try {
        const topic0 = ev.topic?.[0];
        const tName = typeof topic0 === "string" ? String(scValToNative(xdr.ScVal.fromXDR(topic0, "base64"))) : "";
        if (typeof ev.value === "string") {
          const val = scValToNative(xdr.ScVal.fromXDR(ev.value, "base64"));
          if (val && typeof val === "object" && "new_share_price" in val) {
            const p = Number((val as { new_share_price?: number | bigint }).new_share_price) / STROOPS;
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
        day: new Date(firstTs * 1000).toISOString().slice(5, 10),
        sharePrice: 1,
        highWaterMark: 1,
        label: "Genesis Par",
      });

      let runningHwm = 1;
      for (const ev of orderedEvents) {
        const { price, label } = decodeEventPrice(ev);
        if (price === null) continue;
        runningHwm = Math.max(runningHwm, price);
        const l = Number(ev.ledger ?? 0);
        const ts = ev.ledgerClosedAt
          ? Math.floor(new Date(ev.ledgerClosedAt).getTime() / 1000)
          : firstTs;
        const keyLedger = l || firstLedger;
        if (seenLedgers.has(keyLedger)) continue;
        seenLedgers.add(keyLedger);
        points.push({
          ts,
          ledger: keyLedger,
          day: `${new Date(ts * 1000).toISOString().slice(5, 10)} ${new Date(ts * 1000).toISOString().slice(11, 16)}`,
          sharePrice: price,
          highWaterMark: runningHwm,
          label: `On-Chain ${label}`,
        });
      }
    } else {
      const genesisTs = nowSec - 3600;
      points.push({
        ts: genesisTs,
        ledger: Math.max(1, latest.sequence - 720),
        day: new Date(genesisTs * 1000).toISOString().slice(5, 10),
        sharePrice: 1,
        highWaterMark: 1,
        label: "Genesis Par",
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
  usdcInPeg: boolean;
  eurcInRange: boolean;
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
    keeperHeartbeatActive: boolean;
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
}): LiveSafetyAlertReport {
  const alerts: SafetyAlertItem[] = [];
  if (input.paused) {
    alerts.push({
      severity: "critical",
      title: "Vault deposits paused",
      detail: "Safety circuit breaker is active. Withdrawals remain open.",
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
  const allRolesSeparated = distinctRoleCount >= 3;

  if (alerts.length === 0) {
    alerts.push({
      severity: "info",
      title: "All active pools healthy",
      detail: "No safety pauses, no isolated active caps, and no pending limit increases.",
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
      keeperHeartbeatActive:
        input.lastRebalanceTs > 0 &&
        Math.floor(Date.now() / 1000) - input.lastRebalanceTs <= 86_400,
    },
    alerts,
  };
}

export async function fetchLiveSafetyAlerts(
  env: Record<string, string | undefined> = {},
  vaultParam?: string
): Promise<
  | { status: 200; body: LiveSafetyAlertReport }
  | { status: 503; body: { error: string; detail: string; routerId: string } }
> {
  const routerId = resolveVaultParam(vaultParam, env).routerId;
  const rpcUrl = env.STELLAR_RPC_URL || DEFAULT_RPC_URL;

  try {
    const server = new SorobanRpc.Server(rpcUrl);
    const [latest, rawState, rawAdapters, rawRoles] = await Promise.all([
      server.getLatestLedger(),
      simulateSorobanRead<Record<string, unknown>>(rpcUrl, routerId, "get_vault_state"),
      simulateSorobanRead<Array<Record<string, unknown>>>(rpcUrl, routerId, "get_adapters"),
      simulateSorobanRead<Record<string, unknown>>(rpcUrl, routerId, "get_roles").catch(
        () => ({} as Record<string, unknown>)
      ),
    ]);

    const isolatedVenues: string[] = [];
    const pendingTimelocks: Array<{ type: "upgrade" | "cap"; label: string; executableAt: number }> = [];

    const pendingUpgrade = await simulateSorobanRead<{ executable_at?: number | bigint } | null>(
      rpcUrl,
      routerId,
      "pending_upgrade"
    ).catch(() => null);

    let pegGuard: PegGuardStatus | null = null;
    let oracleFeeds: OracleFeedsStatus | null = null;
    try {
      const makeOtherAsset = (sym: string) =>
        xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(sym)]);
      const usdcAsset = makeOtherAsset("USDC");
      const xlmAsset = makeOtherAsset("XLM");
      const eurcAsset = makeOtherAsset("EURC");
      const [dec, spot, xlmSpot, eurcSpot, hist] = await Promise.all([
        simulateSorobanRead<number>(rpcUrl, REFLECTOR_ORACLE_ID, "decimals"),
        simulateSorobanRead<{ price: bigint | number; timestamp: bigint | number } | null>(
          rpcUrl,
          REFLECTOR_ORACLE_ID,
          "lastprice",
          [usdcAsset]
        ),
        simulateSorobanRead<{ price: bigint | number; timestamp: bigint | number } | null>(
          rpcUrl,
          REFLECTOR_ORACLE_ID,
          "lastprice",
          [xlmAsset]
        ).catch(() => null),
        simulateSorobanRead<{ price: bigint | number; timestamp: bigint | number } | null>(
          rpcUrl,
          REFLECTOR_ORACLE_ID,
          "lastprice",
          [eurcAsset]
        ).catch(() => null),
        simulateSorobanRead<Array<{ price: bigint | number; timestamp: bigint | number }> | null>(
          rpcUrl,
          REFLECTOR_ORACLE_ID,
          "prices",
          [usdcAsset, xdr.ScVal.scvU32(5)]
        ).catch(() => null),
      ]);
      const scale = 10 ** Number(dec || 14);
      const nowSec = Math.floor(Date.now() / 1000);
      const usdcUsd = spot && spot.price != null ? Number((Number(spot.price) / scale).toFixed(6)) : null;
      const xlmUsd = xlmSpot && xlmSpot.price != null ? Number((Number(xlmSpot.price) / scale).toFixed(6)) : null;
      const eurcUsd = eurcSpot && eurcSpot.price != null ? Number((Number(eurcSpot.price) / scale).toFixed(6)) : null;
      const updatedAt = Number(spot?.timestamp || xlmSpot?.timestamp || eurcSpot?.timestamp || 0);
      const ageSecs = updatedAt > 0 ? Math.max(0, nowSec - updatedAt) : 0;
      const usdcInPeg = usdcUsd !== null ? usdcUsd >= 0.985 && usdcUsd <= 1.015 : true;
      const eurcInRange = eurcUsd !== null ? eurcUsd >= 0.8 && eurcUsd <= 1.4 : true;

      if (usdcUsd !== null || xlmUsd !== null || eurcUsd !== null) {
        oracleFeeds = {
          contractId: REFLECTOR_ORACLE_ID,
          usdcUsd,
          xlmUsd,
          eurcUsd,
          updatedAt,
          ageSecs,
          usdcInPeg,
          eurcInRange,
        };
      }

      if (spot && spot.price != null && usdcUsd !== null) {
        const twapList = Array.isArray(hist) && hist.length > 0 ? hist : [spot];
        const twapUsd =
          twapList.reduce((acc, p) => acc + Number(p.price) / scale, 0) / twapList.length;
        const fresh = ageSecs <= 1800;
        const healthy = usdcInPeg && fresh;
        const reason = !usdcInPeg
          ? `USDC spot $${usdcUsd.toFixed(4)} breached $0.985-$1.015 peg band.`
          : !fresh
            ? `Price feed stale (${Math.round(ageSecs / 60)}m old).`
            : undefined;
        pegGuard = {
          priceUsd: usdcUsd,
          twapUsd: Number(twapUsd.toFixed(6)),
          updatedAt,
          ageSecs,
          healthy,
          ...(reason ? { reason } : {}),
        };
      }
    } catch {
      pegGuard = null;
      oracleFeeds = null;
    }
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
          simulateSorobanRead<Record<string, unknown>>(rpcUrl, adapterId, "metrics").catch(
            () => ({} as Record<string, unknown>)
          ),
          simulateSorobanRead<{ max_allocation_bps?: number; executable_at?: number | bigint } | null>(
            rpcUrl,
            routerId,
            "get_pending_cap",
            [new Address(adapterId).toScVal()]
          ).catch(() => null),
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
      })
    );

    let ttlHealth: TtlHealthStatus | null = null;
    try {
      const contractIds = [
        routerId,
        ...rawAdapters.map((a) => String(a.adapter || "")).filter(Boolean),
      ];
      const ledgerKeys = contractIds.map((cid) => new Contract(cid).getFootprint().toXDR("base64"));
      const ttlRes = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getLedgerEntries",
          params: { keys: ledgerKeys },
        }),
      });
      if (ttlRes.ok) {
        const ttlJson = (await ttlRes.json()) as {
          result?: { entries?: Array<{ liveUntilLedgerSeq?: number }> };
        };
        const entries = ttlJson.result?.entries ?? [];
        if (entries.length > 0) {
          const minRem = Math.min(
            ...entries.map((e) => Math.max(0, Number(e.liveUntilLedgerSeq || 0) - latest.sequence))
          );
          ttlHealth = {
            minRemainingLedgers: minRem,
            minRemainingDays: Math.round((minRem / 17_280) * 10) / 10,
            checkedContracts: entries.length,
            healthy: minRem >= 120_960,
          };
        }
      }
    } catch {
      ttlHealth = null;
    }

    let issuerFlags: IssuerAssetFlags[] = [];
    try {
      const horizonUrl = env.STELLAR_HORIZON_URL || DEFAULT_HORIZON_URL;
      const issuers: Array<{ assetSymbol: "USDC" | "EURC"; issuer: string }> = [
        { assetSymbol: "USDC", issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" },
        { assetSymbol: "EURC", issuer: "GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO" },
      ];
      const fetched = await Promise.all(
        issuers.map(async (item): Promise<IssuerAssetFlags | null> => {
          try {
            const res = await fetch(`${horizonUrl}/accounts/${item.issuer}`);
            if (!res.ok) return null;
            const acct = (await res.json()) as {
              flags?: {
                auth_required?: boolean;
                auth_revocable?: boolean;
                auth_immutable?: boolean;
                auth_clawback_enabled?: boolean;
              };
            };
            const f = acct.flags ?? {};
            const authClawbackEnabled = Boolean(f.auth_clawback_enabled);
            return {
              assetSymbol: item.assetSymbol,
              issuer: item.issuer,
              isNative: false,
              authRequired: Boolean(f.auth_required),
              authRevocable: Boolean(f.auth_revocable),
              authImmutable: Boolean(f.auth_immutable),
              authClawbackEnabled,
              clawbackSafe: !authClawbackEnabled,
            };
          } catch {
            return null;
          }
        })
      );
      issuerFlags = [
        {
          assetSymbol: "XLM",
          issuer: null,
          isNative: true,
          authRequired: false,
          authRevocable: false,
          authImmutable: true,
          authClawbackEnabled: false,
          clawbackSafe: true,
        },
        ...fetched.filter((x): x is IssuerAssetFlags => x !== null),
      ];
    } catch {
      issuerFlags = [];
    }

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
  env: Record<string, string | undefined> = {}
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
      const res = await fetch(
        `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: env.TELEGRAM_CHAT_ID,
            text: summaryText,
          }),
        }
      );
      telegramSent = res.ok;
    } catch {
      telegramSent = false;
    }
  }

  return { discordSent, telegramSent };
}
