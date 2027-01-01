import { rpc as SorobanRpc, xdr } from "@stellar/stellar-sdk";
import { computeVaultNetApyBps } from "../risk.js";
import { buildLiveRiskProfile } from "../riskGraph.js";
import { withRpcRetry } from "../rpcRetry.js";
import { readContract } from "../soroban/read.js";
import { DEFAULT_RPC_URL, REFLECTOR_ORACLE_ID, STROOPS } from "./constants.js";
import { resolveVaultParam } from "./vaults.js";

const DEFILLAMA_SLUG_MAP: Record<string, string[]> = {
  blend: ["blend-pools-v2.1", "blend-pools-v2", "blend-pools"],
  defindex: ["defindex"],
  aquarius: ["aquarius-stellar"],
  soroswap: ["soroswap-amm", "soroswap"],
  soroswap_b: ["soroswap-amm", "soroswap"],
};

export function parseStatus(raw: unknown): "Active" | "WindDown" | "Impaired" | "Removed" {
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

let tvlCache: { at: number; data: Record<string, number> } | null = null;

/** The index is several megabytes and changes hourly, so one server instance reads it at most every five minutes. */
async function fetchLiveDefiLlamaTvls(): Promise<Record<string, number>> {
  if (tvlCache && Date.now() - tvlCache.at < 300_000) return tvlCache.data;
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
    tvlCache = { at: Date.now(), data: out };
  } catch {
    // DeFiLlama unreachable; leave poolTvlUsd null rather than fabricating numbers.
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
  totalAssetsUsd: number | null;
  idleAssetsUsd: number | null;
  usdPerUnit?: number | null;
  /** Cash in the vault now. */
  idleBufferPct: number;
  /** Cash the vault aims to hold. */
  targetBufferPct: number;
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
    realAssetsUsd: number | null;
    poolTvlUsd: number | null;
    mainnetReferenceTvlUsd?: number | null;
    adapterId: string;
  }>;
}

export async function fetchLiveOnChainExposure(
  env: Record<string, string | undefined> = {},
  vaultParam?: string,
): Promise<
  | { status: 200; body: LiveExposurePayload }
  | { status: 503; body: { error: string; detail: string; routerId: string } }
> {
  const resolvedVault = resolveVaultParam(vaultParam, env);
  const routerId = resolvedVault.routerId;
  const rpcUrl = env.STELLAR_RPC_URL || DEFAULT_RPC_URL;

  try {
    const server = new SorobanRpc.Server(rpcUrl);
    const [latest, rawState, rawAdapters, tvlMap] = await Promise.all([
      withRpcRetry(() => server.getLatestLedger()),
      readContract<Record<string, unknown>>(rpcUrl, routerId, "get_vault_state"),
      readContract<Array<Record<string, unknown>>>(rpcUrl, routerId, "get_adapters"),
      fetchLiveDefiLlamaTvls(),
    ]);

    const totalAssetsRaw = Number(rawState.total_assets || 0);
    const idleAssetsRaw = Number(rawState.idle_assets || 0);
    const totalAssets = Number((totalAssetsRaw / STROOPS).toFixed(4));
    const idleAssets = Number((idleAssetsRaw / STROOPS).toFixed(4));

    // USDC is counted at one dollar. Other assets need a live price; without one the dollar fields are null.
    let usdPerUnit: number | null = resolvedVault.id === "usdc" ? 1 : null;
    if (usdPerUnit === null) {
      try {
        const sym = resolvedVault.id === "xlm" ? "XLM" : "EURC";
        const assetVal = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(sym)]);
        const [dec, spot] = await Promise.all([
          readContract<number>(rpcUrl, REFLECTOR_ORACLE_ID, "decimals"),
          readContract<{ price?: bigint | number } | null>(
            rpcUrl,
            REFLECTOR_ORACLE_ID,
            "lastprice",
            [assetVal],
          ),
        ]);
        const p = Number(spot?.price ?? 0) / Math.pow(10, Number(dec));
        if (Number.isFinite(p) && p > 0) usdPerUnit = p;
      } catch {
        usdPerUnit = null;
      }
    }
    const toUsd = (units: number) =>
      usdPerUnit === null ? null : Number((units * usdPerUnit).toFixed(2));

    const totalAssetsUsd = toUsd(totalAssets);
    const idleAssetsUsd = toUsd(idleAssets);
    const sharePrice = Number(rawState.share_price || STROOPS) / STROOPS;
    const highWaterMark = Number(rawState.high_water_mark || STROOPS) / STROOPS;

    const exposures = await Promise.all(
      rawAdapters.map(async (cfg) => {
        const adapterId = String(cfg.adapter);
        const m = await readContract<Record<string, unknown>>(rpcUrl, adapterId, "metrics");
        const tag = String(m.protocol_tag || "stellar").toLowerCase();
        const realAssetsRaw = Number(m.real_assets || 0);
        const realAssets = Number((realAssetsRaw / STROOPS).toFixed(4));
        const realAssetsUsd = toUsd(realAssets);
        const allocationPct =
          totalAssetsRaw > 0 ? Number(((realAssetsRaw / totalAssetsRaw) * 100).toFixed(2)) : 0;
        const tierNum = Number(cfg.risk_tier || 2);
        const utilizationBps = Number(m.utilization_bps || 0);
        const backstopBps = Number(m.backstop_bps || 0);
        const status = parseStatus(cfg.status);
        const mainnetReferenceTvlUsd = tvlMap[tag] ?? null;
        // The venues here are testnet pools; the only TVL index covers mainnet, so it is reported apart.
        const poolTvlUsd = null;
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
        return {
          protocol: liveProfile.name,
          tag,
          executionMode: liveProfile.executionMode,
          tier: tierLabelFromNum(tierNum),
          grade: liveProfile.grade,
          status,
          apyBps,
          baseApyBps: apyBps,
          rewardApyBps: 0,
          utilizationBps,
          backstopBps,
          allocationPct,
          capPct: Number(cfg.max_allocation_bps || 0) / 100,
          realAssets,
          principal: Number((Number(m.principal || 0) / STROOPS).toFixed(4)),
          apySource: tag === "blend" ? ("live-reserve" as const) : ("curator-estimate" as const),
          realAssetsUsd,
          poolTvlUsd,
          mainnetReferenceTvlUsd,
          adapterId,
        };
      }),
    );

    const blendedApyBps = computeVaultNetApyBps(
      exposures.map((e) => ({
        status: e.status,
        apyBps: e.apyBps,
        realAssets: e.realAssets,
        maxAllocationBps: Math.round(e.capPct * 100),
      })),
      totalAssets,
      Number(rawState.idle_buffer_bps ?? 1000),
      Number(rawState.performance_fee_bps ?? 1000),
    );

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
            : Number(rawState.idle_buffer_bps ?? 1000) / 100,
        targetBufferPct: Number(rawState.idle_buffer_bps ?? 1000) / 100,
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
