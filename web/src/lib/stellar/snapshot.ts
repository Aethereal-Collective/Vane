import {
  INDEXER_URL,
  NETWORK_CONFIG,
  type NetworkMode,
  VANE_CONTRACTS,
  VAULT_LIST,
  type VaultId,
  VAULTS,
} from "../config.js";
import {
  computeVaultNetApyBps,
  setLivePoolTvlMap,
  setLiveYieldSplitMap,
  type VenueRiskInput,
} from "../risk.js";
import { getActiveVault, getActiveVaultId } from "./active-vault.js";
import { getExitProfile } from "./exit-report.js";
import { fetchLiveNetworkInfo, parseAdapterStatus, simulateRead } from "./rpc.js";

export interface LiveVaultState {
  asset: string;
  paused: boolean;
  totalAssets: number;
  idleAssets: number;
  totalShares: number;
  sharePrice: number;
  highWaterMark: number;
  performanceFeeBps: number;
  idleBufferBps: number;
  adapterCount: number;
  totalFeesMinted: number;
  lastRebalanceTs: number;
  latestLedger: number;
  protocolVersion: number;
  isLiveOnChain: boolean;
}

const SNAPSHOT_CACHE_PREFIX = "vane-snapshot-v3-";

const snapshotMemCache = new Map<VaultId, { vault: LiveVaultState; venues: VenueRiskInput[] }>();

export function readCachedSnapshot(
  vaultId: VaultId = getActiveVaultId(),
): { vault: LiveVaultState; venues: VenueRiskInput[] } | null {
  const mem = snapshotMemCache.get(vaultId);
  if (mem) return mem;
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(`${SNAPSHOT_CACHE_PREFIX}${vaultId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      vault?: LiveVaultState;
      venues?: VenueRiskInput[];
    };
    if (!parsed?.vault || !Array.isArray(parsed?.venues)) {
      return null;
    }
    const snap = { vault: parsed.vault, venues: parsed.venues };
    snapshotMemCache.set(vaultId, snap);
    return snap;
  } catch {
    return null;
  }
}

export function saveCachedSnapshot(
  snap: { vault: LiveVaultState; venues: VenueRiskInput[] },
  vaultId: VaultId = getActiveVaultId(),
) {
  snapshotMemCache.set(vaultId, snap);
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(`${SNAPSHOT_CACHE_PREFIX}${vaultId}`, JSON.stringify(snap));
  } catch {
    // ignore storage errors
  }
}

export async function fetchFastExposureSnapshot(): Promise<{
  vault: LiveVaultState;
  venues: VenueRiskInput[];
} | null> {
  if (getActiveVaultId() !== "xlm") return null;
  try {
    const res = await fetch("/api/v1/vault/exposure", { cache: "no-store" });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      latestLedger?: number;
      protocolVersion?: number;
      paused?: boolean;
      totalAssets?: number;
      idleAssets?: number;
      totalAssetsUsd?: number;
      idleAssetsUsd?: number;
      targetBufferPct?: number;
      sharePrice?: number;
      highWaterMark?: number;
      exposures?: Array<{
        protocol: string;
        tag: string;
        tier: "TIER A" | "TIER B" | "TIER C";
        status: string;
        apyBps: number;
        baseApyBps?: number;
        rewardApyBps?: number;
        utilizationBps: number;
        backstopBps: number;
        capPct: number;
        realAssets?: number;
        realAssetsUsd: number;
        poolTvlUsd: number | null;
        principal?: number;
        adapterId: string;
      }>;
    };
    if (!Array.isArray(body.exposures) || body.exposures.length === 0) return null;

    const tvlMap: Record<string, number> = {};
    const splitMap: Record<string, { baseRatio: number; rewardRatio: number }> = {};

    const venues: VenueRiskInput[] = body.exposures.map((e) => {
      const tag = String(e.tag || "stellar").toLowerCase();
      if (typeof e.poolTvlUsd === "number" && e.poolTvlUsd > 0) {
        tvlMap[tag] = e.poolTvlUsd;
      }
      if (
        typeof e.baseApyBps === "number" &&
        typeof e.rewardApyBps === "number" &&
        e.baseApyBps + e.rewardApyBps > 0
      ) {
        splitMap[tag] = { baseRatio: e.baseApyBps, rewardRatio: e.rewardApyBps };
      }
      const tierNum = e.tier === "TIER A" ? 1 : e.tier === "TIER B" ? 2 : 3;
      const status = parseAdapterStatus(e.status);
      return {
        id: e.adapterId,
        name: e.protocol,
        protocolTag: tag,
        status,
        apyBps: Number(e.apyBps || 0),
        utilizationBps: Number(e.utilizationBps || 0),
        maxUtilBps: tierNum === 1 ? 9000 : tierNum === 2 ? 8500 : 8000,
        backstopBps: Number(e.backstopBps || 0),
        maxAllocationBps: Math.round(Number(e.capPct || 0) * 100),
        maxAbsoluteCap: 0,
        realAssets: Math.round(Number(e.realAssets ?? e.realAssetsUsd ?? 0) * 10_000_000),
        riskTier: tierNum,
        principal:
          typeof e.principal === "number" ? Math.round(e.principal * 10_000_000) : undefined,
        exitProfile: getExitProfile(tag),
        // The fast path serves only the native XLM vault, which has no issuer.
        hasClawbackFlag: false,
      };
    });

    if (Object.keys(tvlMap).length > 0) setLivePoolTvlMap(tvlMap);
    if (Object.keys(splitMap).length > 0) setLiveYieldSplitMap(splitMap);

    const totalAssets = Math.round(
      Number(body.totalAssets ?? body.totalAssetsUsd ?? 0) * 10_000_000,
    );
    const idleAssets = Math.round(Number(body.idleAssets ?? body.idleAssetsUsd ?? 0) * 10_000_000);
    const sharePrice = Math.round(Number(body.sharePrice || 1) * 10_000_000);
    const highWaterMark = Math.round(Number(body.highWaterMark || 1) * 10_000_000);

    const snap = {
      vault: {
        asset: VANE_CONTRACTS.assetId,
        paused: Boolean(body.paused),
        totalAssets,
        idleAssets,
        totalShares:
          sharePrice > 0 ? Math.round((totalAssets * 10_000_000) / sharePrice) : totalAssets,
        sharePrice,
        highWaterMark,
        performanceFeeBps: 1000,
        idleBufferBps: Math.round(Number(body.targetBufferPct ?? 10) * 100),
        adapterCount: venues.length,
        totalFeesMinted: 0,
        lastRebalanceTs: 0,
        latestLedger: Number(body.latestLedger || 0),
        protocolVersion: Number(body.protocolVersion || 30),
        isLiveOnChain: true,
      },
      venues,
    };
    saveCachedSnapshot(snap);
    return snap;
  } catch {
    return null;
  }
}

const ISSUERS: Partial<Record<VaultId, string>> = {
  usdc: "GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56",
  eur: "GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO",
};

const clawbackCache = new Map<VaultId, boolean>();

/** Reads the issuer's clawback flag from Horizon. If the issuer cannot be read, assume it is on. */
async function fetchClawbackEnabled(vaultId: VaultId): Promise<boolean> {
  const issuer = ISSUERS[vaultId];
  if (!issuer) return false;
  const cached = clawbackCache.get(vaultId);
  if (cached !== undefined) return cached;
  try {
    const res = await fetch(`${NETWORK_CONFIG.testnet.horizonUrl}/accounts/${issuer}`);
    if (!res.ok) return true;
    const account = (await res.json()) as { flags?: { auth_clawback_enabled?: boolean } };
    const enabled = Boolean(account.flags?.auth_clawback_enabled);
    clawbackCache.set(vaultId, enabled);
    return enabled;
  } catch {
    return true;
  }
}

export async function fetchVaultSnapshot(
  network: NetworkMode,
  vaultOverride?: VaultId,
): Promise<{ vault: LiveVaultState; venues: VenueRiskInput[] }> {
  const targetVault = vaultOverride ? VAULTS[vaultOverride] : getActiveVault();
  if (network !== "testnet" || !targetVault.routerId) {
    throw new Error(`Vault router for ${targetVault.shareSymbol} is unavailable.`);
  }

  const [netInfo, rawState, rawAdapters, hasClawbackFlag, withdrawQueue] = await Promise.all([
    fetchLiveNetworkInfo(network),
    simulateRead<Record<string, unknown>>("testnet", targetVault.routerId, "get_vault_state"),
    simulateRead<Array<Record<string, unknown>>>("testnet", targetVault.routerId, "get_adapters"),
    fetchClawbackEnabled(targetVault.id),
    simulateRead<string[]>("testnet", targetVault.routerId, "get_withdraw_queue").catch(() => null),
  ]);
  // The contract withdraws in queue order, then from venues outside the queue in the order they were added.
  const withdrawRank = (addr: string, index: number) => {
    const q = withdrawQueue?.indexOf(addr) ?? -1;
    return q >= 0 ? q : (withdrawQueue?.length ?? 0) + index;
  };

  const venues: VenueRiskInput[] = await Promise.all(
    rawAdapters.map(async (cfg, index) => {
      const adapterAddr = String(cfg.adapter);
      const m = await simulateRead<Record<string, unknown>>("testnet", adapterAddr, "metrics");
      const tag = String(m.protocol_tag || "stellar");
      return {
        id: adapterAddr,
        withdrawOrder: withdrawQueue ? withdrawRank(adapterAddr, index) : undefined,
        name: String(m.name || adapterAddr.slice(0, 10)),
        protocolTag: tag,
        status: parseAdapterStatus(cfg.status),
        apyBps: Number(m.apy_bps || 0),
        utilizationBps: Number(m.utilization_bps || 0),
        maxUtilBps: Number(cfg.max_util_bps || 9000),
        backstopBps: Number(m.backstop_bps || 0),
        maxAllocationBps: Number(cfg.max_allocation_bps || 0),
        maxAbsoluteCap: Number(cfg.max_absolute_cap || 0),
        realAssets: Number(m.real_assets || 0),
        principal: Number(m.principal || 0),
        riskTier: Number(cfg.risk_tier || 2),
        exitProfile: getExitProfile(tag),
        hasClawbackFlag,
      };
    }),
  );

  const result = {
    vault: {
      asset: String(rawState.asset || targetVault.assetId),
      paused: Boolean(rawState.paused),
      totalAssets: Number(rawState.total_assets || 0),
      idleAssets: Number(rawState.idle_assets || 0),
      totalShares: Number(rawState.total_shares || 0),
      sharePrice: Number(rawState.share_price || 10_000_000),
      highWaterMark: Number(rawState.high_water_mark || 10_000_000),
      performanceFeeBps: Number(rawState.performance_fee_bps || 1000),
      idleBufferBps: Number(rawState.idle_buffer_bps || 1000),
      adapterCount: Number(rawState.adapter_count || venues.length),
      totalFeesMinted: Number(rawState.total_fees_minted || 0),
      lastRebalanceTs: Number(rawState.last_rebalance_ts || 0),
      latestLedger: netInfo.latestLedger,
      protocolVersion: netInfo.protocolVersion,
      isLiveOnChain: true,
    },
    venues,
  };
  saveCachedSnapshot(result, targetVault.id);
  return result;
}

export interface VaultSummaryItem {
  id: VaultId;
  totalAssets: number;
  blendedApyBps: number;
  activeVenues: number;
  totalVenues: number;
  sharePrice: number;
  paused: boolean;
}

export async function fetchAllVaultSummaries(network: NetworkMode): Promise<VaultSummaryItem[]> {
  if (network !== "testnet") return [];
  const settled = await Promise.allSettled(
    VAULT_LIST.map(async (v) => {
      if (!v.routerId) {
        return {
          id: v.id,
          totalAssets: 0,
          blendedApyBps: 0,
          activeVenues: 0,
          totalVenues: 0,
          sharePrice: 10_000_000,
          paused: false,
        };
      }
      const snap = await fetchVaultSnapshot(network, v.id);
      const activeVenues = snap.venues.filter((x) => x.status === "Active");
      const weightedApy = computeVaultNetApyBps(
        snap.venues,
        snap.vault.totalAssets,
        snap.vault.idleBufferBps,
        snap.vault.performanceFeeBps,
      );
      return {
        id: v.id,
        totalAssets: snap.vault.totalAssets,
        blendedApyBps: weightedApy,
        activeVenues: activeVenues.length,
        totalVenues: snap.venues.length,
        sharePrice: snap.vault.sharePrice,
        paused: snap.vault.paused,
      };
    }),
  );
  return settled
    .filter((r): r is PromiseFulfilledResult<VaultSummaryItem> => r.status === "fulfilled")
    .map((r) => r.value);
}

export async function fetchLivePoolTvl(): Promise<Record<string, number> | null> {
  try {
    const endpoint = INDEXER_URL
      ? `${INDEXER_URL.replace(/\/+$/, "")}/v1/venues/tvl`
      : "/api/v1/vault/exposure";
    const res = await fetch(endpoint);
    if (!res.ok) return null;
    const body = (await res.json()) as {
      venues?: Array<{ protocolTag: string; poolTvlUsd: number | null }>;
      exposures?: Array<{
        tag: string;
        poolTvlUsd: number | null;
        baseApyBps?: number;
        rewardApyBps?: number;
      }>;
    };
    const out: Record<string, number> = {};
    const splitOut: Record<string, { baseRatio: number; rewardRatio: number }> = {};
    for (const v of body.venues || []) {
      if (
        v.protocolTag &&
        typeof v.poolTvlUsd === "number" &&
        Number.isFinite(v.poolTvlUsd) &&
        v.poolTvlUsd > 0
      ) {
        out[v.protocolTag.toLowerCase()] = v.poolTvlUsd;
      }
    }
    for (const e of body.exposures || []) {
      const tagKey = e.tag?.toLowerCase();
      if (!tagKey) continue;
      if (typeof e.poolTvlUsd === "number" && Number.isFinite(e.poolTvlUsd) && e.poolTvlUsd > 0) {
        out[tagKey] = e.poolTvlUsd;
      }
      if (
        typeof e.baseApyBps === "number" &&
        typeof e.rewardApyBps === "number" &&
        e.baseApyBps + e.rewardApyBps > 0
      ) {
        splitOut[tagKey] = { baseRatio: e.baseApyBps, rewardRatio: e.rewardApyBps };
      }
    }
    if (Object.keys(splitOut).length > 0) {
      setLiveYieldSplitMap(splitOut);
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}
