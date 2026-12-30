import { swapPayout } from "./smartRouter";
import { withRehearsalHeadroom, withVaultHeadroom } from "./headroom";
import {
  Address,
  Asset,
  Contract,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
  rpc as SorobanRpc,
  Account,
} from "@stellar/stellar-sdk";
import {
  INDEXER_URL,
  NETWORK_CONFIG,
  VANE_CONTRACTS,
  VANE_ZAPPER_ID,
  VAULT_LIST,
  VAULTS,
  type NetworkMode,
  type VaultId,
  type VaultRegistryEntry,
} from "./config";
import { withRpcRetry } from "./rpcRetry.js";
import {
  computeVaultNetApyBps,
  setLivePoolTvlMap,
  setLiveYieldSplitMap,
  type VenueRiskInput,
} from "./risk";
import {
  getRouteTopology,
  rankSmartRoutes,
  sdexImpactBps,
  type SdexBenchmarkQuote,
  type SdexPathHop,
  type SmartRouteBundle,
} from "./smartRouter";
import { ensureWalletAccess, signTransactionXdr } from "./wallet";

let currentVaultId: VaultId = "xlm";

export function setActiveVaultId(id: VaultId) {
  currentVaultId = id;
}

export function getActiveVaultId(): VaultId {
  return currentVaultId;
}

export function getActiveVault(): VaultRegistryEntry {
  return VAULTS[currentVaultId];
}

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

const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

function getServer(network: NetworkMode) {
  return new SorobanRpc.Server(NETWORK_CONFIG[network].rpcUrl);
}

function simulateRead<T>(
  network: NetworkMode,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = []
): Promise<T> {
  return withRpcRetry(() => simulateOnce<T>(network, contractId, method, args));
}

async function simulateOnce<T>(
  network: NetworkMode,
  contractId: string,
  method: string,
  args: xdr.ScVal[]
): Promise<T> {
  const rpcUrl = NETWORK_CONFIG[network].rpcUrl;
  const contract = new Contract(contractId);
  const dummyAccount = new Account(DUMMY_SOURCE, "0");
  const tx = new TransactionBuilder(dummyAccount, {
    fee: "100",
    networkPassphrase: NETWORK_CONFIG[network].networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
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

function parseAdapterStatus(raw: unknown): "Active" | "WindDown" | "Impaired" | "Removed" {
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

function getExitProfile(tag: string): "Instant" | "Queued" | "Fixed-Term" {
  if (tag === "spectra") return "Fixed-Term";
  if (tag === "zenex" || tag === "axis") return "Queued";
  return "Instant";
}

export async function fetchLiveNetworkInfo(network: NetworkMode) {
  const server = getServer(network);
  const latest = await withRpcRetry(() => server.getLatestLedger());
  return {
    latestLedger: latest.sequence,
    protocolVersion: Number(latest.protocolVersion),
  };
}

const SNAPSHOT_CACHE_PREFIX = "vane-snapshot-v3-";
const snapshotMemCache = new Map<
  VaultId,
  { vault: LiveVaultState; venues: VenueRiskInput[] }
>();

export function readCachedSnapshot(vaultId: VaultId = currentVaultId): { vault: LiveVaultState; venues: VenueRiskInput[] } | null {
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
  vaultId: VaultId = currentVaultId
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
  if (currentVaultId !== "xlm") return null;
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

    const totalAssets = Math.round(Number(body.totalAssets ?? body.totalAssetsUsd ?? 0) * 10_000_000);
    const idleAssets = Math.round(Number(body.idleAssets ?? body.idleAssetsUsd ?? 0) * 10_000_000);
    const sharePrice = Math.round(Number(body.sharePrice || 1) * 10_000_000);
    const highWaterMark = Math.round(Number(body.highWaterMark || 1) * 10_000_000);

    const snap = {
      vault: {
        asset: VANE_CONTRACTS.assetId,
        paused: Boolean(body.paused),
        totalAssets,
        idleAssets,
        totalShares: sharePrice > 0 ? Math.round((totalAssets * 10_000_000) / sharePrice) : totalAssets,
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

export interface ExitLeg {
  adapter: string;
  claimed: number;
  recoverable: number;
  recoverableBps: number;
  /** Set only for a venue that holds nothing because its last test failed. */
  refusal?: ExitRefusal;
}

/** The vault tested this venue's exit, too little came back, and it sent nothing. */
export interface ExitRefusal {
  amount: number;
  recoveredBps: number;
  requiredBps: number;
  at: string;
  txHash: string;
}

/** Latest refusal per venue in the last 10 hours or so. Extra evidence only, so a failed read returns none. */
async function fetchExitRefusals(routerId: string): Promise<Map<string, ExitRefusal>> {
  const latest = new Map<string, ExitRefusal>();
  try {
    const server = new SorobanRpc.Server(NETWORK_CONFIG.testnet.rpcUrl);
    const { sequence } = await server.getLatestLedger();
    const { events } = await server.getEvents({
      startLedger: sequence - 7_000,
      filters: [
        {
          type: "contract",
          contractIds: [routerId],
          topics: [[xdr.ScVal.scvSymbol("exit_refused").toXDR("base64"), "*"]],
        },
      ],
      limit: 200,
    });
    for (const e of events) {
      const v = scValToNative(e.value) as { amount: bigint; recovered_bps: number; required_bps: number };
      latest.set(String(scValToNative(e.topic[1])), {
        amount: Number(v.amount),
        recoveredBps: v.recovered_bps,
        requiredBps: v.required_bps,
        at: e.ledgerClosedAt,
        txHash: e.txHash,
      });
    }
  } catch {
    // The live exit test above this still stands without the history.
  }
  return latest;
}

export interface ExitReport {
  idle: number;
  claimed: number;
  recoverable: number;
  coverageBps: number;
  minExitBps: number;
  legs: ExitLeg[];
}

/** Simulates a full withdrawal from every venue on chain. Each one is rolled back by the contract. */
export async function fetchExitReport(vaultId: VaultId): Promise<ExitReport> {
  const routerId = VAULTS[vaultId].routerId;
  const [state, adapters, minExitBps] = await Promise.all([
    simulateRead<Record<string, unknown>>("testnet", routerId, "get_vault_state"),
    simulateRead<Array<Record<string, unknown>>>("testnet", routerId, "get_adapters"),
    simulateRead<number>("testnet", routerId, "min_exit_bps"),
  ]);
  const refusals = fetchExitRefusals(routerId);
  const legs = await Promise.all(
    adapters
      .filter((a) => ["Active", "WindDown", "Impaired"].includes(parseAdapterStatus(a.status)))
      .map(async (a): Promise<ExitLeg> => {
        if (parseAdapterStatus(a.status) === "Impaired") {
          // Out of the share price until the guardian recovers it, but still depositors' money.
          const stuck = await simulateRead<bigint>("testnet", String(a.adapter), "real_assets").catch(() => 0n);
          return { adapter: String(a.adapter), claimed: Number(stuck), recoverable: 0, recoverableBps: 0 };
        }
        const leg = await simulateRead<Record<string, unknown>>("testnet", routerId, "exit_leg", [
          new Address(String(a.adapter)).toScVal(),
        ]);
        const claimed = Number(leg.claimed);
        return {
          adapter: String(leg.adapter),
          refusal: claimed > 0 ? undefined : (await refusals).get(String(leg.adapter)),
          claimed,
          recoverable: Number(leg.recoverable),
          recoverableBps: Number(leg.recoverable_bps),
        };
      })
  );
  const idle = Number(state.idle_assets);
  const claimed = legs.reduce((sum, l) => sum + l.claimed, idle);
  const recoverable = legs.reduce((sum, l) => sum + l.recoverable, idle);
  return {
    idle,
    claimed,
    recoverable,
    coverageBps: claimed > 0 ? Math.floor((recoverable * 10_000) / claimed) : 10_000,
    minExitBps: Number(minExitBps),
    legs,
  };
}

export async function fetchVaultSnapshot(
  network: NetworkMode,
  vaultOverride?: VaultId
): Promise<{ vault: LiveVaultState; venues: VenueRiskInput[] }> {
  const targetVault = vaultOverride ? VAULTS[vaultOverride] : getActiveVault();
  if (network !== "testnet" || !targetVault.routerId) {
    throw new Error(
      `Vault router for ${targetVault.shareSymbol} is unavailable.`
    );
  }

  const [netInfo, rawState, rawAdapters, hasClawbackFlag, withdrawQueue] = await Promise.all([
    fetchLiveNetworkInfo(network),
    simulateRead<Record<string, unknown>>(
      "testnet",
      targetVault.routerId,
      "get_vault_state"
    ),
    simulateRead<Array<Record<string, unknown>>>(
      "testnet",
      targetVault.routerId,
      "get_adapters"
    ),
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
      const m = await simulateRead<Record<string, unknown>>(
        "testnet",
        adapterAddr,
        "metrics"
      );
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
    })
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

export async function fetchAllVaultSummaries(
  network: NetworkMode
): Promise<VaultSummaryItem[]> {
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
        snap.vault.performanceFeeBps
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
    })
  );
  return settled
    .filter(
      (r): r is PromiseFulfilledResult<VaultSummaryItem> =>
        r.status === "fulfilled"
    )
    .map((r) => r.value);
}

export async function fetchUserBalances(
  userAddress: string,
  vaultIdOverride?: VaultId
): Promise<{ vaultShares: number; assetBalance: number; pendingRedeem: number }> {
  const active = vaultIdOverride ? VAULTS[vaultIdOverride] : getActiveVault();
  if (!active.routerId || !userAddress) {
    return { vaultShares: 0, assetBalance: 0, pendingRedeem: 0 };
  }
  const [shares, pending] = await Promise.all([
    simulateRead<bigint>(
      "testnet",
      active.routerId,
      "balance_of",
      [new Address(userAddress).toScVal()]
    ),
    simulateRead<bigint>(
      "testnet",
      active.routerId,
      "pending_redeem_of",
      [new Address(userAddress).toScVal()]
    ),
  ]);
  let assetBalance = 0;
  if (active.assetId) {
    try {
      const bal = await simulateRead<bigint>(
        "testnet",
        active.assetId,
        "balance",
        [new Address(userAddress).toScVal()]
      );
      assetBalance = Number(bal);
    } catch {
      assetBalance = 0;
    }
  }
  return {
    vaultShares: Number(shares),
    assetBalance,
    pendingRedeem: Number(pending),
  };
}

export async function checkLivePriceAnchor(): Promise<boolean> {
  const active = getActiveVault();
  if (!active.routerId) return true;
  try {
    return await simulateRead<boolean>(
      "testnet",
      active.routerId,
      "check_price_anchor"
    );
  } catch {
    return true;
  }
}

const ROUTER_ERROR_MESSAGES: Record<number, string> = {
  3: "Vault deposits are currently paused by the Guardian safety circuit breaker.",
  4: "Enter an amount greater than zero.",
  5: "Swap output moved past your slippage limit or authorization check failed. Increase slippage tolerance and retry.",
  8: "Maximum adapter limit reached on this vault.",
  9: "Pool slippage limit exceeded for this trade size. Try a smaller amount or higher slippage.",
  10: "Adapter allocation cap exceeded.",
  11: "Pool utilization is above safety threshold. Try a smaller amount.",
  12: "Insufficient vault shares for this withdrawal.",
  13: "Instant liquidity is currently insufficient for this withdrawal amount. Try a smaller amount or use the async withdrawal queue.",
  16: "Vault Price Anchor safety guard triggered due to rapid underlying pool movement. Try again shortly.",
  23: "Output fell below your slippage limit. Increase slippage tolerance or lower the trade size.",
  30: "Vault deposit limit reached.",
  31: "Protocol group allocation cap reached.",
  114: "Pool liquidity shifted during swap calculation. Retry or try a slightly different amount.",
};

function formatContractError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err);
  const contractMatch = raw.match(/Error\(Contract,\s*#(\d+)\)/i);
  if (contractMatch) {
    const code = Number(contractMatch[1]);
    if (ROUTER_ERROR_MESSAGES[code]) {
      return new Error(ROUTER_ERROR_MESSAGES[code]);
    }
  }
  if (/Error\(Budget,\s*ExceededLimit\)/i.test(raw)) {
    return new Error(
      "This is too much work for one Stellar transaction. Split a large withdrawal into smaller parts. For a deposit from another token, pick Direct Pool or Stellar SDEX."
    );
  }
  if (/tx_insufficient_balance|op_underfunded/i.test(raw)) {
    return new Error(
      "Insufficient XLM balance to cover amount plus Stellar network reserve (keep at least 2 XLM)."
    );
  }
  if (/op_no_destination_trust/i.test(raw)) {
    return new Error("Destination asset trustline is missing in your wallet.");
  }
  if (/Error\(Auth,\s*InvalidAction\)/i.test(raw)) {
    return new Error(
      "Wallet authorization failed. Confirm the connected account and network (Test Net) in your wallet."
    );
  }
  return err instanceof Error ? err : new Error(raw);
}

// Long enough to unlock a wallet, grant access and read the request.
const TX_VALID_SECONDS = 180;
export const UNCONFIRMED = "The result is not confirmed yet";

async function submitContractCall(
  userAddress: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[]
): Promise<string> {
  const server = getServer("testnet");
  await ensureWalletAccess(userAddress);
  const account = await withRpcRetry(() => server.getAccount(userAddress));
  const contract = new Contract(contractId);

  const tx = new TransactionBuilder(account, {
    fee: "500000",
    networkPassphrase: NETWORK_CONFIG.testnet.networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(TX_VALID_SECONDS)
    .build();

  let prepared: ReturnType<TransactionBuilder["build"]>;
  try {
    const simulated = await withRpcRetry(() => server.simulateTransaction(tx));
    const router = VAULT_LIST.find((v) => v.routerId === contractId) ?? (method.startsWith("zap_") ? getActiveVault() : null);
    const sim =
      router && /^(deposit|withdraw|zap_)/.test(method)
        ? await withVaultHeadroom(server, NETWORK_CONFIG.testnet.networkPassphrase, userAddress, router.routerId, simulated)
        : withRehearsalHeadroom(simulated);
    prepared = SorobanRpc.assembleTransaction(tx, sim).build();
  } catch (err) {
    throw formatContractError(err);
  }

  const signedXdr = await signTransactionXdr(
    prepared.toXDR(),
    userAddress,
    NETWORK_CONFIG.testnet.networkPassphrase
  );
  const signedTx = TransactionBuilder.fromXDR(
    signedXdr,
    NETWORK_CONFIG.testnet.networkPassphrase
  );

  const hash = Array.from(signedTx.hash(), (b) => b.toString(16).padStart(2, "0")).join("");
  for (let attempt = 0; ; attempt++) {
    // A dropped answer does not mean the network missed the transaction, so its status decides.
    const sent = await server.sendTransaction(signedTx).catch(() => null);
    if (sent?.status === "ERROR") {
      const code = JSON.stringify(sent.errorResult ?? "unknown");
      if (code.includes("tx_too_late")) {
        throw new Error("The approval window ran out before the transaction was sent. No funds moved. Try again.");
      }
      throw formatContractError(new Error(`Transaction rejected: ${code}`));
    }
    if (sent?.status !== "TRY_AGAIN_LATER") break;
    if (attempt === 4) {
      throw new Error("Stellar is busy and did not accept the transaction. No funds moved. Try again in a minute.");
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  await waitForLanding(server, hash);
  return hash;
}

/** Resolves only when the transaction succeeded. Every other ending throws with what is known. */
async function waitForLanding(server: SorobanRpc.Server, hash: string): Promise<void> {
  const deadline = Date.now() + (TX_VALID_SECONDS + 30) * 1000;
  const expiresAt = Math.floor(Date.now() / 1000) + TX_VALID_SECONDS;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1500));
    const status = await server.getTransaction(hash).catch(() => null);
    if (status?.status === "SUCCESS") return;
    if (status?.status === "FAILED") {
      throw new Error(
        `Stellar rolled the transaction back, so only the network fee was spent. The vault may have changed while you were signing. Try again. Transaction: ${hash}`
      );
    }
    if (status?.status === "NOT_FOUND" && Number(status.latestLedgerCloseTime) > expiresAt) {
      throw new Error("The transaction expired before Stellar included it. No funds moved. Try again.");
    }
  }
  throw new Error(
    `${UNCONFIRMED} because the network is not answering. Check your balance before you try again. Transaction: ${hash}`
  );
}

export async function fetchSacBalance(userAddress: string, assetId: string): Promise<number> {
  if (!userAddress || !assetId) return 0;
  try {
    const raw = await simulateRead<number | bigint>("testnet", assetId, "balance", [
      new Address(userAddress).toScVal(),
    ]);
    return Number(raw || 0);
  } catch {
    return 0;
  }
}

export async function fetchZapDepositQuote(
  network: NetworkMode,
  tokenIn: string,
  amountStroops: number,
  targetRouterId: string,
  pairId: string
): Promise<{ amountOut: number; estimatedShares: number } | null> {
  if (network !== "testnet" || !VANE_ZAPPER_ID || !tokenIn || !targetRouterId || !pairId || amountStroops <= 0) {
    return null;
  }
  try {
    const raw = await simulateRead<Record<string, unknown>>(
      network,
      VANE_ZAPPER_ID,
      "preview_zap_deposit",
      [
        new Address(tokenIn).toScVal(),
        nativeToScVal(BigInt(Math.round(amountStroops)), { type: "i128" }),
        new Address(targetRouterId).toScVal(),
        new Address(pairId).toScVal(),
      ]
    );
    return {
      amountOut: Number(raw.amount_out ?? 0),
      estimatedShares: Number(raw.estimated_shares ?? 0),
    };
  } catch {
    return null;
  }
}

const CLASSIC_ASSETS_TESTNET: Record<VaultId, { type: string; code?: string; issuer?: string }> = {
  xlm: { type: "native" },
  usdc: {
    type: "credit_alphanum4",
    code: "USDC",
    issuer: "GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56",
  },
  eur: {
    type: "credit_alphanum4",
    code: "EURC",
    issuer: "GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO",
  },
};

async function fetchSdexBenchmark(
  network: NetworkMode,
  fromVaultId: VaultId,
  toVaultId: VaultId,
  amountStroops: number
): Promise<SdexBenchmarkQuote | null> {
  if (network !== "testnet" || amountStroops <= 0) return null;
  const src = CLASSIC_ASSETS_TESTNET[fromVaultId];
  const dst = CLASSIC_ASSETS_TESTNET[toVaultId];
  if (!src || !dst) return null;
  const amountStr = (amountStroops / 10_000_000).toFixed(7);
  const dstStr = dst.type === "native" ? "native" : `${dst.code}:${dst.issuer}`;
  const params = new URLSearchParams({
    source_asset_type: src.type,
    source_amount: amountStr,
    destination_assets: dstStr,
  });
  if (src.type !== "native" && src.code && src.issuer) {
    params.set("source_asset_code", src.code);
    params.set("source_asset_issuer", src.issuer);
  }
  // A hundredth of the trade shows the price before the trade moves it. Below 0.1 a stray tiny offer would set the price.
  const probe = new URLSearchParams(params);
  const probeStroops = Math.min(amountStroops, Math.max(1_000_000, Math.floor(amountStroops / 100)));
  probe.set("source_amount", (probeStroops / 10_000_000).toFixed(7));
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 6000);
  try {
    const url = `${NETWORK_CONFIG[network].horizonUrl}/paths/strict-send`;
    const [res, probeOut] = await Promise.all([
      fetch(`${url}?${params.toString()}`, { signal: ctrl.signal }),
      fetch(`${url}?${probe.toString()}`, { signal: ctrl.signal })
        .then((p) => (p.ok ? p.json() : null))
        .then((j: { _embedded?: { records?: Array<{ destination_amount?: string }> } } | null) =>
          Math.max(0, ...(j?._embedded?.records ?? []).map((x) => Number(x.destination_amount ?? 0)))
        )
        .catch(() => 0),
    ]);
    if (!res.ok) return null;
    const json = (await res.json()) as {
      _embedded?: {
        records?: Array<{
          destination_amount?: string;
          path?: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string }>;
        }>;
      };
    };
    const records = json._embedded?.records ?? [];
    if (records.length === 0) return null;
    let bestRec = records[0];
    let bestAmt = Number(bestRec.destination_amount ?? 0);
    for (const r of records) {
      const val = Number(r.destination_amount ?? 0);
      if (val > bestAmt) {
        bestAmt = val;
        bestRec = r;
      }
    }
    const stroops = Math.round(bestAmt * 10_000_000);
    if (!Number.isFinite(stroops) || stroops <= 0) return null;
    const pathAssets: SdexPathHop[] = (bestRec.path ?? []).map((p) => ({
      assetType: p.asset_type,
      ...(p.asset_code ? { assetCode: p.asset_code } : {}),
      ...(p.asset_issuer ? { assetIssuer: p.asset_issuer } : {}),
    }));
    const pathLabels = [
      VAULTS[fromVaultId].assetSymbol,
      ...(bestRec.path ?? []).map((p) => (p.asset_type === "native" ? "XLM" : p.asset_code || "Asset")),
      VAULTS[toVaultId].assetSymbol,
    ];
    const priceImpactBps =
      probeOut > 0
        ? sdexImpactBps(probeStroops, probeOut * 10_000_000, amountStroops, stroops)
        : undefined;
    return { amountOutStroops: stroops, pathLabels, pathAssets, priceImpactBps };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

function isRouteUnexecutableError(errText: string): boolean {
  return /Error\(Budget,\s*ExceededLimit\)|Error\(Contract,\s*#(16|114|117|3|5|9)\)/i.test(errText);
}

async function preflightZapRouteOk(
  network: NetworkMode,
  walletAddr: string,
  method: string,
  args: xdr.ScVal[],
  hasSufficientBalance = false
): Promise<boolean> {
  try {
    const rpcUrl = NETWORK_CONFIG[network].rpcUrl;
    const contract = new Contract(VANE_ZAPPER_ID);
    const tx = new TransactionBuilder(new Account(walletAddr, "0"), {
      fee: "100",
      networkPassphrase: NETWORK_CONFIG[network].networkPassphrase,
    })
      .addOperation(contract.call(method, ...args))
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
    if (!res.ok) return true;
    const json = (await res.json()) as { result?: { error?: string } };
    if (json.result?.error) {
      if (hasSufficientBalance || isRouteUnexecutableError(json.result.error)) {
        return false;
      }
    }
    return true;
  } catch {
    return true;
  }
}

export async function fetchSmartZapRoutes(
  network: NetworkMode,
  fromVaultId: VaultId,
  toVaultId: VaultId,
  amountStroops: number,
  slippageBps: number,
  walletAddr?: string,
  hasSufficientBalance = false
): Promise<SmartRouteBundle | null> {
  if (network !== "testnet" || !VANE_ZAPPER_ID || amountStroops <= 0) return null;
  const topology = getRouteTopology(fromVaultId, toVaultId);
  if (!topology) return null;

  const fromVault = VAULTS[fromVaultId];
  const midVault = VAULTS[topology.midVaultId];
  const toVault = VAULTS[toVaultId];

  try {
    const roundedAmt = BigInt(Math.round(amountStroops));
    const [raw, sdexBenchmark] = await Promise.all([
      simulateRead<Record<string, unknown>>(network, VANE_ZAPPER_ID, "quote_best_route", [
        new Address(fromVault.assetId).toScVal(),
        nativeToScVal(roundedAmt, { type: "i128" }),
        new Address(toVault.routerId).toScVal(),
        new Address(topology.directPair).toScVal(),
        new Address(topology.pairA).toScVal(),
        new Address(midVault.assetId).toScVal(),
        new Address(topology.pairB).toScVal(),
      ]),
      fetchSdexBenchmark(network, fromVaultId, toVaultId, amountStroops),
    ]);

    let directAmountOut = Number(raw.direct_amount_out ?? 0);
    let multiHopAmountOut = Number(raw.multi_hop_amount_out ?? 0);
    let splitAmountOut = Number(raw.split_amount_out ?? 0);
    const splitDirectBps = Number(raw.split_direct_bps ?? 0);

    if (walletAddr && StrKey.isValidEd25519PublicKey(walletAddr)) {
      const userVal = new Address(walletAddr).toScVal();
      const fromVal = new Address(fromVault.assetId).toScVal();
      const amtVal = nativeToScVal(roundedAmt, { type: "i128" });
      const routerVal = new Address(toVault.routerId).toScVal();
      const minOne = nativeToScVal(1n, { type: "i128" });

      const [directOk, multiOk, splitOk] = await Promise.all([
        directAmountOut > 0
          ? preflightZapRouteOk(
              network,
              walletAddr,
              "zap_deposit",
              [
                userVal,
                fromVal,
                amtVal,
                routerVal,
                new Address(topology.directPair).toScVal(),
                minOne,
                minOne,
              ],
              hasSufficientBalance
            )
          : Promise.resolve(false),
        multiHopAmountOut > 0
          ? preflightZapRouteOk(
              network,
              walletAddr,
              "zap_deposit_multi_hop",
              [
                userVal,
                fromVal,
                amtVal,
                routerVal,
                new Address(topology.pairA).toScVal(),
                new Address(midVault.assetId).toScVal(),
                new Address(topology.pairB).toScVal(),
                minOne,
                minOne,
              ],
              hasSufficientBalance
            )
          : Promise.resolve(false),
        splitAmountOut > 0 && splitDirectBps > 0 && splitDirectBps < 10_000
          ? preflightZapRouteOk(
              network,
              walletAddr,
              "zap_deposit_split",
              [
                userVal,
                fromVal,
                amtVal,
                nativeToScVal(splitDirectBps, { type: "u32" }),
                routerVal,
                new Address(topology.directPair).toScVal(),
                new Address(topology.pairA).toScVal(),
                new Address(midVault.assetId).toScVal(),
                new Address(topology.pairB).toScVal(),
                minOne,
                minOne,
              ],
              hasSufficientBalance
            )
          : Promise.resolve(false),
      ]);

      if (!directOk) directAmountOut = 0;
      if (!multiOk) multiHopAmountOut = 0;
      if (!splitOk) splitAmountOut = 0;
    }

    const rawBestAmountOut = Number(raw.best_amount_out ?? 0);
    const rawBestShares = Number(raw.best_estimated_shares ?? 0);
    const sdexWithShares =
      sdexBenchmark && sdexBenchmark.amountOutStroops > 0
        ? {
            ...sdexBenchmark,
            estimatedShares:
              sdexBenchmark.estimatedShares && sdexBenchmark.estimatedShares > 0
                ? sdexBenchmark.estimatedShares
                : rawBestAmountOut > 0 && rawBestShares > 0
                  ? Math.floor((sdexBenchmark.amountOutStroops * rawBestShares) / rawBestAmountOut)
                  : sdexBenchmark.amountOutStroops,
          }
        : sdexBenchmark;

    const survivingCandidates = [
      {
        out: directAmountOut,
        shares: Number(raw.direct_estimated_shares ?? 0),
        impact: Number(raw.direct_price_impact_bps ?? 0),
      },
      {
        out: multiHopAmountOut,
        shares: Number(raw.multi_hop_estimated_shares ?? 0),
        impact: Number(raw.multi_hop_price_impact_bps ?? 0),
      },
      {
        out: splitAmountOut,
        shares: Number(raw.split_estimated_shares ?? 0),
        impact: Number(raw.split_price_impact_bps ?? 0),
      },
    ].filter((c) => c.out > 0);
    survivingCandidates.sort((a, b) => b.out - a.out);
    const bestSurviving = survivingCandidates[0];

    return rankSmartRoutes(
      {
        bestKind: Number(raw.best_kind ?? 0),
        bestDirectBps: Number(raw.best_direct_bps ?? 10_000),
        bestAmountOut: bestSurviving ? bestSurviving.out : 0,
        bestEstimatedShares: bestSurviving ? bestSurviving.shares : 0,
        bestPriceImpactBps: bestSurviving ? bestSurviving.impact : 0,
        directAmountOut,
        directEstimatedShares: Number(raw.direct_estimated_shares ?? 0),
        directPriceImpactBps: Number(raw.direct_price_impact_bps ?? 0),
        multiHopAmountOut,
        multiHopEstimatedShares: Number(raw.multi_hop_estimated_shares ?? 0),
        multiHopPriceImpactBps: Number(raw.multi_hop_price_impact_bps ?? 0),
        splitAmountOut,
        splitEstimatedShares: Number(raw.split_estimated_shares ?? 0),
        splitDirectBps,
        splitPriceImpactBps: Number(raw.split_price_impact_bps ?? 0),
      },
      topology,
      slippageBps,
      sdexWithShares
    );
  } catch {
    return null;
  }
}

function buildClassicAsset(vaultId: VaultId): Asset {
  const cfg = CLASSIC_ASSETS_TESTNET[vaultId];
  if (cfg.type === "native" || !cfg.code || !cfg.issuer) return Asset.native();
  return new Asset(cfg.code, cfg.issuer);
}

function buildPathHopAsset(hop: SdexPathHop): Asset {
  if (hop.assetType === "native" || !hop.assetCode || !hop.assetIssuer) return Asset.native();
  return new Asset(hop.assetCode, hop.assetIssuer);
}

export async function executeSdexSwapAndDeposit(params: {
  userAddress: string;
  fromVaultId: VaultId;
  toVaultId: VaultId;
  amountStroops: number;
  minSwappedOut: number;
  pathAssets: SdexPathHop[];
  onProgress?: (stepMsg: string) => void;
}): Promise<string> {
  const { userAddress, fromVaultId, toVaultId, amountStroops, minSwappedOut, pathAssets, onProgress } = params;
  const horizonUrl = NETWORK_CONFIG.testnet.horizonUrl;
  const passphrase = NETWORK_CONFIG.testnet.networkPassphrase;
  const toVault = VAULTS[toVaultId];

  onProgress?.("Step 1/2: Approve Stellar SDEX swap in your wallet...");

  await ensureWalletAccess(userAddress);
  const acctRes = await fetch(`${horizonUrl}/accounts/${encodeURIComponent(userAddress)}`);
  if (!acctRes.ok) {
    throw new Error(`Horizon account lookup failed (${acctRes.status}). Fund account on Testnet first.`);
  }
  const acctJson = (await acctRes.json()) as {
    sequence: string;
    balances?: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string }>;
  };
  const sourceAccount = new Account(userAddress, acctJson.sequence);
  const destAsset = buildClassicAsset(toVaultId);

  const txBuilder = new TransactionBuilder(sourceAccount, {
    fee: "500000",
    networkPassphrase: passphrase,
  });

  if (!destAsset.isNative()) {
    const hasTrustline = (acctJson.balances ?? []).some(
      (b) => b.asset_code === destAsset.getCode() && b.asset_issuer === destAsset.getIssuer()
    );
    if (!hasTrustline) {
      txBuilder.addOperation(Operation.changeTrust({ asset: destAsset }));
    }
  }

  const tx = txBuilder
    .addOperation(
      Operation.pathPaymentStrictSend({
        sendAsset: buildClassicAsset(fromVaultId),
        sendAmount: (amountStroops / 10_000_000).toFixed(7),
        destination: userAddress,
        destAsset,
        destMin: (Math.max(1, Math.floor(minSwappedOut)) / 10_000_000).toFixed(7),
        path: pathAssets.map(buildPathHopAsset),
      })
    )
    .setTimeout(TX_VALID_SECONDS)
    .build();

  const signedSwapXdr = await signTransactionXdr(tx.toXDR(), userAddress, passphrase);
  const submitRes = await fetch(`${horizonUrl}/transactions`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `tx=${encodeURIComponent(signedSwapXdr)}`,
  });
  if (submitRes.status === 504) {
    throw new Error(
      `${UNCONFIRMED} because the network is slow. The swap may still go through. Check your balance before you try again.`
    );
  }
  if (!submitRes.ok) {
    const errText = await submitRes.text().catch(() => "");
    throw new Error(`SDEX swap failed (${submitRes.status}): ${errText.slice(0, 180)}`);
  }

  // Deposit what the swap paid out, never a balance difference: a failed balance read would deposit everything.
  const submitted = (await submitRes.json().catch(() => null)) as { result_xdr?: string } | null;
  let depositStroops = swapPayout(submitted?.result_xdr) ?? Math.max(1, Math.floor(minSwappedOut));
  const afterBal = await fetchSacBalance(userAddress, toVault.assetId);
  if (toVaultId === "xlm" && afterBal > 20_000_000) {
    depositStroops = Math.min(depositStroops, afterBal - 20_000_000);
  }

  onProgress?.("Step 2/2: Approve vault deposit in your wallet...");
  try {
    return await submitContractCall(userAddress, toVault.routerId, "deposit", [
      new Address(userAddress).toScVal(),
      nativeToScVal(BigInt(depositStroops), { type: "i128" }),
    ]);
  } catch (err) {
    const reason = (err as { message?: string } | null)?.message || "The deposit was not completed.";
    if (reason.startsWith(UNCONFIRMED)) throw err;
    throw new Error(
      `The swap went through, the deposit did not. Your ${(depositStroops / 10_000_000).toFixed(4)} ${toVault.assetSymbol} is in your wallet. Pay with ${toVault.assetSymbol} to finish the deposit. Reason: ${reason}`
    );
  }
}

export async function executeZapDeposit(
  userAddress: string,
  tokenIn: string,
  amountStroops: number,
  targetRouterId: string,
  pairId: string,
  minSwappedOut: number,
  minSharesOut: number
): Promise<string> {
  return submitContractCall(userAddress, VANE_ZAPPER_ID, "zap_deposit", [
    new Address(userAddress).toScVal(),
    new Address(tokenIn).toScVal(),
    nativeToScVal(BigInt(Math.round(amountStroops)), { type: "i128" }),
    new Address(targetRouterId).toScVal(),
    new Address(pairId).toScVal(),
    nativeToScVal(BigInt(Math.max(1, Math.floor(minSwappedOut))), { type: "i128" }),
    nativeToScVal(BigInt(Math.max(1, Math.floor(minSharesOut))), { type: "i128" }),
  ]);
}

export async function executeZapDepositMultiHop(
  userAddress: string,
  tokenIn: string,
  amountStroops: number,
  targetRouterId: string,
  pairA: string,
  midToken: string,
  pairB: string,
  minSwappedOut: number,
  minSharesOut: number
): Promise<string> {
  return submitContractCall(userAddress, VANE_ZAPPER_ID, "zap_deposit_multi_hop", [
    new Address(userAddress).toScVal(),
    new Address(tokenIn).toScVal(),
    nativeToScVal(BigInt(Math.round(amountStroops)), { type: "i128" }),
    new Address(targetRouterId).toScVal(),
    new Address(pairA).toScVal(),
    new Address(midToken).toScVal(),
    new Address(pairB).toScVal(),
    nativeToScVal(BigInt(Math.max(1, Math.floor(minSwappedOut))), { type: "i128" }),
    nativeToScVal(BigInt(Math.max(1, Math.floor(minSharesOut))), { type: "i128" }),
  ]);
}

export async function executeZapDepositSplit(
  userAddress: string,
  tokenIn: string,
  amountStroops: number,
  directBps: number,
  targetRouterId: string,
  directPair: string,
  pairA: string,
  midToken: string,
  pairB: string,
  minSwappedOut: number,
  minSharesOut: number
): Promise<string> {
  return submitContractCall(userAddress, VANE_ZAPPER_ID, "zap_deposit_split", [
    new Address(userAddress).toScVal(),
    new Address(tokenIn).toScVal(),
    nativeToScVal(BigInt(Math.round(amountStroops)), { type: "i128" }),
    nativeToScVal(Math.max(1, Math.min(9999, Math.floor(directBps))), { type: "u32" }),
    new Address(targetRouterId).toScVal(),
    new Address(directPair).toScVal(),
    new Address(pairA).toScVal(),
    new Address(midToken).toScVal(),
    new Address(pairB).toScVal(),
    nativeToScVal(BigInt(Math.max(1, Math.floor(minSwappedOut))), { type: "i128" }),
    nativeToScVal(BigInt(Math.max(1, Math.floor(minSharesOut))), { type: "i128" }),
  ]);
}

export async function ensureVaultAssetTrustline(
  userAddress: string,
  vaultId: VaultId,
  onProgress?: (stepMsg: string) => void
): Promise<boolean> {
  if (vaultId === "xlm") return false;
  const horizonUrl = NETWORK_CONFIG.testnet.horizonUrl;
  const passphrase = NETWORK_CONFIG.testnet.networkPassphrase;
  const destAsset = buildClassicAsset(vaultId);
  if (destAsset.isNative()) return false;

  await ensureWalletAccess(userAddress);
  const acctRes = await fetch(`${horizonUrl}/accounts/${encodeURIComponent(userAddress)}`);
  if (!acctRes.ok) return false;
  const acctJson = (await acctRes.json()) as {
    sequence: string;
    balances?: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string }>;
  };
  const hasTrustline = (acctJson.balances ?? []).some(
    (b) => b.asset_code === destAsset.getCode() && b.asset_issuer === destAsset.getIssuer()
  );
  if (hasTrustline) return false;

  const sym = VAULTS[vaultId].assetSymbol;
  onProgress?.(`Step 1/2: Approve ${sym} trustline in your wallet...`);

  const sourceAccount = new Account(userAddress, acctJson.sequence);
  const tx = new TransactionBuilder(sourceAccount, {
    fee: "500000",
    networkPassphrase: passphrase,
  })
    .addOperation(Operation.changeTrust({ asset: destAsset }))
    .setTimeout(TX_VALID_SECONDS)
    .build();

  const signedXdr = await signTransactionXdr(tx.toXDR(), userAddress, passphrase);
  const submitRes = await fetch(`${horizonUrl}/transactions`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `tx=${encodeURIComponent(signedXdr)}`,
  });
  if (!submitRes.ok) {
    const errText = await submitRes.text().catch(() => "");
    throw new Error(`Failed to enable ${sym} trustline (${submitRes.status}): ${errText.slice(0, 160)}`);
  }

  onProgress?.(`Step 2/2: Approve ${sym} withdrawal in your wallet...`);
  return true;
}

export async function executeHarvest(userAddress: string, vaultId: VaultId): Promise<string> {
  return submitContractCall(userAddress, VAULTS[vaultId].routerId, "harvest_and_accrue", []);
}

export async function executeRequestRedeem(userAddress: string, sharesRaw: number, vaultId: VaultId): Promise<string> {
  const shares = BigInt(Math.round(sharesRaw));
  return submitContractCall(userAddress, VAULTS[vaultId].routerId, "request_redeem", [
    new Address(userAddress).toScVal(),
    nativeToScVal(shares, { type: "i128" }),
  ]);
}

export async function executeFulfillRedeem(userAddress: string, vaultId: VaultId): Promise<string> {
  return submitContractCall(userAddress, VAULTS[vaultId].routerId, "fulfill_redeem", [
    new Address(userAddress).toScVal(),
  ]);
}

export async function executeCancelRedeem(userAddress: string, vaultId: VaultId): Promise<string> {
  return submitContractCall(userAddress, VAULTS[vaultId].routerId, "cancel_redeem", [
    new Address(userAddress).toScVal(),
  ]);
}

export async function executeTransferShares(
  fromAddress: string,
  toAddress: string,
  sharesRaw: number,
  vaultId: VaultId
): Promise<string> {
  const shares = BigInt(Math.round(sharesRaw));
  return submitContractCall(fromAddress, VAULTS[vaultId].routerId, "transfer", [
    new Address(fromAddress).toScVal(),
    new Address(toAddress).toScVal(),
    nativeToScVal(shares, { type: "i128" }),
  ]);
}

export interface UserPositionData {
  shares: number;
  pendingRedeemShares: number;
  costBasisAssets: number;
  currentValueAssets: number;
  unrealizedPnlAssets: number;
}

export async function fetchUserPosition(
  walletAddr: string,
  vaultIdOverride?: VaultId
): Promise<UserPositionData | null> {
  const active = vaultIdOverride ? VAULTS[vaultIdOverride] : getActiveVault();
  if (!walletAddr || !active.routerId) return null;
  try {
    const raw = await simulateRead<Record<string, unknown>>(
      "testnet",
      active.routerId,
      "get_user_position",
      [new Address(walletAddr).toScVal()]
    );
    return {
      shares: Number(raw.shares ?? 0),
      pendingRedeemShares: Number(raw.pending_redeem_shares ?? 0),
      costBasisAssets: Number(raw.cost_basis_assets ?? 0),
      currentValueAssets: Number(raw.current_value_assets ?? 0),
      unrealizedPnlAssets: Number(raw.unrealized_pnl_assets ?? 0),
    };
  } catch {
    return null;
  }
}

export async function executeDepositWithPartner(
  userAddress: string,
  amountStroops: number,
  minSharesOut: number,
  partnerId: number,
  vaultId: VaultId
): Promise<string> {
  const amt = BigInt(Math.round(amountStroops));
  const minOut = BigInt(Math.max(1, Math.floor(minSharesOut)));
  return submitContractCall(userAddress, VAULTS[vaultId].routerId, "deposit_with_partner", [
    new Address(userAddress).toScVal(),
    nativeToScVal(amt, { type: "i128" }),
    nativeToScVal(minOut, { type: "i128" }),
    nativeToScVal(Math.max(0, Math.floor(partnerId)), { type: "u32" }),
  ]);
}

export async function executeWithdrawMin(
  userAddress: string,
  sharesRaw: number,
  minAssetsOut: number,
  partnerId: number,
  vaultId: VaultId
): Promise<string> {
  const shares = BigInt(Math.round(sharesRaw));
  const minOut = BigInt(Math.max(1, Math.floor(minAssetsOut)));
  return submitContractCall(userAddress, VAULTS[vaultId].routerId, "withdraw_min", [
    new Address(userAddress).toScVal(),
    nativeToScVal(shares, { type: "i128" }),
    nativeToScVal(minOut, { type: "i128" }),
    nativeToScVal(Math.max(0, Math.floor(partnerId)), { type: "u32" }),
  ]);
}

export async function executeWithdrawAssets(
  userAddress: string,
  assetsRaw: number,
  maxSharesInRaw: number,
  vaultId: VaultId
): Promise<string> {
  const assets = BigInt(Math.round(assetsRaw));
  const maxSharesIn = BigInt(Math.max(1, Math.ceil(maxSharesInRaw)));
  return submitContractCall(userAddress, VAULTS[vaultId].routerId, "withdraw_assets", [
    new Address(userAddress).toScVal(),
    nativeToScVal(assets, { type: "i128" }),
    nativeToScVal(maxSharesIn, { type: "i128" }),
  ]);
}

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
  latestSequence: number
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
  vaultIdOverride?: VaultId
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
      Number(healthRes?.result?.oldestLedger ?? Math.max(1, latestSequence - 10_000)) + 25
    );

    const rawEvents = await fetchRecentContractEvents(
      rpcUrl,
      activeVault.routerId,
      oldestAllowed,
      latestSequence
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

export interface VaultRoles {
  owner: string;
  curator: string;
  allocator: string;
  guardian: string;
  feeReceiver: string;
  protocolTreasury: string;
}

const cachedVaultRolesByRouter: Record<string, VaultRoles> = {};

function rolesCacheKey(): string {
  return `vane_roles_v1_${getActiveVault().routerId || "default"}`;
}

export function readCachedVaultRoles(): VaultRoles | null {
  const rid = getActiveVault().routerId || "default";
  if (cachedVaultRolesByRouter[rid]) return cachedVaultRolesByRouter[rid];
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(rolesCacheKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as VaultRoles;
    if (parsed?.owner && parsed?.guardian) {
      cachedVaultRolesByRouter[rid] = parsed;
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeCachedVaultRoles(roles: VaultRoles, rid: string): void {
  cachedVaultRolesByRouter[rid] = roles;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(rolesCacheKey(), JSON.stringify(roles));
  } catch {
    // Ignore storage write errors
  }
}

export async function fetchVaultRoles(vaultId: VaultId): Promise<VaultRoles | null> {
  const { routerId } = VAULTS[vaultId];
  if (!routerId) return null;
  try {
    const raw = await simulateRead<Record<string, unknown>>(
      "testnet",
      routerId,
      "get_roles"
    );
    const resolved: VaultRoles = {
      owner: String(raw.owner ?? ""),
      curator: String(raw.curator ?? ""),
      allocator: String(raw.allocator ?? ""),
      guardian: String(raw.guardian ?? ""),
      feeReceiver: String(raw.fee_receiver ?? ""),
      protocolTreasury: String(raw.protocol_treasury ?? ""),
    };
    if (resolved.owner && resolved.guardian) {
      writeCachedVaultRoles(resolved, routerId);
    }
    return resolved;
  } catch {
    try {
      const res = await fetch(`/api/v1/alerts/check?vault=${vaultId}`);
      if (res.ok) {
        const json = (await res.json()) as {
          roleSeparation?: {
            owner?: string;
            curator?: string;
            allocator?: string;
            guardian?: string;
          };
        };
        const rs = json.roleSeparation;
        if (rs?.owner && rs?.curator && rs?.allocator && rs?.guardian) {
          const fallback: VaultRoles = {
            owner: rs.owner,
            curator: rs.curator,
            allocator: rs.allocator,
            guardian: rs.guardian,
            feeReceiver: "",
            protocolTreasury: "",
          };
          writeCachedVaultRoles(fallback, routerId);
          return fallback;
        }
      }
    } catch {
      // Ignore fallback fetch errors
    }
    return readCachedVaultRoles();
  }
}

export async function executeEmergencyPause(userAddress: string, paused: boolean): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "emergency_pause", [
    nativeToScVal(paused, { type: "bool" }),
  ]);
}

export async function executeForceMarkImpaired(userAddress: string, adapter: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "force_mark_impaired", [
    new Address(adapter).toScVal(),
  ]);
}

export async function executeMarkImpairedAndUnwind(
  userAddress: string,
  adapter: string
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "mark_impaired_and_unwind", [
    new Address(adapter).toScVal(),
  ]);
}

export async function executeResetPriceAnchor(userAddress: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "reset_price_anchor", []);
}

export async function executeCheckPriceAnchor(userAddress: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "check_price_anchor", []);
}

/** One venue per transaction: the router rehearses its exit first, and sends nothing if the test fails. */
export async function executeRouteTo(userAddress: string, adapterId: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "route_to", [
    new Address(adapterId).toScVal(),
    nativeToScVal(10n ** 18n, { type: "i128" }),
  ]);
}

export async function fundTestnetAccount(
  userAddress: string
): Promise<{ ok: boolean; message: string }> {
  if (!userAddress) return { ok: false, message: "Connect a wallet first." };
  try {
    const res = await fetch(
      `https://friendbot.stellar.org/?addr=${encodeURIComponent(userAddress)}`
    );
    if (res.ok) {
      return { ok: true, message: "Account funded successfully." };
    }
    if (res.status === 400) {
      return {
        ok: true,
        message:
          "Account is already initialized.",
      };
    }
    return { ok: false, message: `Account funding returned HTTP ${res.status}.` };
  } catch {
    return { ok: false, message: "Network error reaching funding service." };
  }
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
      if (v.protocolTag && typeof v.poolTvlUsd === "number" && Number.isFinite(v.poolTvlUsd) && v.poolTvlUsd > 0) {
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

export async function executeSetAdapterCaps(
  userAddress: string,
  adapter: string,
  maxAllocationBps: number,
  maxAbsoluteCapStroops: bigint,
  statusCode: 0 | 1 | 2 | 3
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "set_adapter_caps", [
    new Address(adapter).toScVal(),
    nativeToScVal(maxAllocationBps, { type: "u32" }),
    nativeToScVal(maxAbsoluteCapStroops, { type: "i128" }),
    nativeToScVal(statusCode, { type: "u32" }),
  ]);
}

export async function executeSubmitCapIncrease(
  userAddress: string,
  adapter: string,
  maxAllocationBps: number,
  maxAbsoluteCapStroops: bigint,
  statusCode: 0 | 1 | 2 | 3 = 0
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "submit_cap_increase", [
    new Address(adapter).toScVal(),
    nativeToScVal(maxAllocationBps, { type: "u32" }),
    nativeToScVal(maxAbsoluteCapStroops, { type: "i128" }),
    nativeToScVal(statusCode, { type: "u32" }),
  ]);
}

export async function executeAcceptCapIncrease(
  userAddress: string,
  adapter: string
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "accept_cap_increase", [
    new Address(adapter).toScVal(),
  ]);
}

export async function executeRevokePendingCap(
  userAddress: string,
  adapter: string
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "revoke_pending_cap", [
    new Address(adapter).toScVal(),
  ]);
}

export async function executeRemoveAdapter(
  userAddress: string,
  adapter: string
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "remove_adapter", [
    new Address(adapter).toScVal(),
  ]);
}

export async function executeSetProfitUnlockPeriod(
  userAddress: string,
  seconds: number
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "set_profit_unlock_period", [
    nativeToScVal(BigInt(Math.max(0, Math.floor(seconds))), { type: "u64" }),
  ]);
}

export async function executeSetIdleBufferBps(
  userAddress: string,
  bps: number
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "set_idle_buffer_bps", [
    nativeToScVal(Math.max(0, Math.min(5000, Math.floor(bps))), { type: "u32" }),
  ]);
}

export async function executeProposeOwner(
  userAddress: string,
  newOwner: string
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "propose_owner", [
    new Address(newOwner).toScVal(),
  ]);
}

export async function executeAcceptOwner(userAddress: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "accept_owner", []);
}

export async function executeSweepExcessTokens(
  userAddress: string,
  to: string
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "sweep_excess_tokens", [
    new Address(to).toScVal(),
  ]);
}

export async function executeSweepOtherToken(
  userAddress: string,
  tokenAddr: string,
  to: string
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "sweep_other_token", [
    new Address(tokenAddr).toScVal(),
    new Address(to).toScVal(),
  ]);
}

export async function executeSetWithdrawQueue(
  userAddress: string,
  queue: string[]
): Promise<string> {
  const vecScVal = xdr.ScVal.scvVec(queue.map((addr) => new Address(addr).toScVal()));
  return submitContractCall(userAddress, getActiveVault().routerId, "set_withdraw_queue", [
    vecScVal,
  ]);
}

export async function executeSetDepositLimit(
  userAddress: string,
  limitStroops: bigint
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "set_deposit_limit", [
    nativeToScVal(limitStroops, { type: "i128" }),
  ]);
}

export async function executeSetGroupCap(
  userAddress: string,
  group: string,
  maxGroupBps: number
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "set_group_cap", [
    nativeToScVal(group, { type: "symbol" }),
    nativeToScVal(maxGroupBps, { type: "u32" }),
  ]);
}

export async function executeSetAdapterGroup(
  userAddress: string,
  adapterId: string,
  group: string
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "set_adapter_group", [
    new Address(adapterId).toScVal(),
    nativeToScVal(group, { type: "symbol" }),
  ]);
}

export async function executeForceDeallocate(
  userAddress: string,
  adapterId: string,
  amountStroops: bigint
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "force_deallocate", [
    new Address(userAddress).toScVal(),
    new Address(adapterId).toScVal(),
    nativeToScVal(amountStroops, { type: "i128" }),
  ]);
}

function hexToBytes32(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error("WASM hash must be a 64-character hex string");
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function executeSubmitUpgrade(
  userAddress: string,
  wasmHashHex: string
): Promise<string> {
  const hashBytes = hexToBytes32(wasmHashHex);
  return submitContractCall(userAddress, getActiveVault().routerId, "submit_upgrade", [
    xdr.ScVal.scvBytes(Buffer.from(hashBytes)),
  ]);
}

export async function executeAcceptUpgrade(userAddress: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "accept_upgrade", []);
}

export async function executeRevokePendingUpgrade(userAddress: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "revoke_pending_upgrade", []);
}

export async function fundTestnetFriendbot(address: string): Promise<void> {
  const res = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(address)}`);
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`Friendbot request failed (${res.status}): ${txt.slice(0, 120)}`);
  }
}

export async function executeX402Payment(walletAddr: string, payTo: string): Promise<string> {
  const { Asset, Networks, Operation } = await import("@stellar/stellar-sdk");
  const horizonUrl = NETWORK_CONFIG.testnet.horizonUrl;
  await ensureWalletAccess(walletAddr);
  const accRes = await fetch(`${horizonUrl}/accounts/${walletAddr}`, { cache: "no-store" });
  if (!accRes.ok) {
    throw new Error("Account not funded yet. Fund your account first.");
  }
  const accJson = (await accRes.json()) as { sequence: string };
  const sourceAcc = new Account(walletAddr, accJson.sequence);
  const tx = new TransactionBuilder(sourceAcc, {
    fee: "500000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.payment({
        destination: payTo,
        asset: Asset.native(),
        amount: "0.0100000",
      })
    )
    .setTimeout(TX_VALID_SECONDS)
    .build();

  const signedXdr = await signTransactionXdr(tx.toXDR(), walletAddr);
  const submitRes = await fetch(`${horizonUrl}/transactions`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ tx: signedXdr }),
  });
  if (submitRes.status === 504) {
    throw new Error(
      `${UNCONFIRMED} because the network is slow. The payment may still go through. Check your balance before you pay again.`
    );
  }
  const submitJson = (await submitRes.json()) as { hash?: string; successful?: boolean; title?: string };
  if (!submitRes.ok || !submitJson.hash) {
    throw new Error(submitJson.title || `Horizon x402 payment failed (${submitRes.status})`);
  }
  return submitJson.hash;
}

export interface IndexedHistoryPoint {
  ts: number;
  day: string;
  price: number;
  hwm: number;
}

export function encodePartnerMuxedAddress(contractId: string, muxedId: number): string {
  if (!contractId || !Number.isFinite(muxedId) || muxedId < 0) return "";
  try {
    const rawContract = StrKey.decodeContract(contractId);
    const idBuf = new Uint8Array(8);
    let val = BigInt(Math.floor(muxedId));
    for (let i = 7; i >= 0; i--) {
      idBuf[i] = Number(val & 0xffn);
      val >>= 8n;
    }
    const payload = new Uint8Array(1 + rawContract.length + 8);
    payload[0] = 22 << 3;
    payload.set(rawContract, 1);
    payload.set(idBuf, 1 + rawContract.length);

    let crc = 0;
    for (const byte of payload) {
      crc ^= byte << 8;
      for (let i = 0; i < 8; i++) {
        crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
      }
    }
    const full = new Uint8Array(payload.length + 2);
    full.set(payload, 0);
    full[payload.length] = crc & 0xff;
    full[payload.length + 1] = (crc >> 8) & 0xff;

    const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = 0;
    let acc = 0;
    let out = "";
    for (const b of full) {
      acc = (acc << 8) | b;
      bits += 8;
      while (bits >= 5) {
        out += alpha[(acc >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) {
      out += alpha[(acc << (5 - bits)) & 31];
    }
    return out;
  } catch {
    return "";
  }
}

export async function fetchPartnerVolumeUsd(
  network: NetworkMode,
  partnerId: number
): Promise<{ directUsd: number; muxedUsd: number } | null> {
  if (network !== "testnet" || !getActiveVault().routerId || !Number.isFinite(partnerId) || partnerId <= 0) {
    return null;
  }
  try {
    const idU32 = nativeToScVal(Math.floor(partnerId), { type: "u32" });
    const idU64 = nativeToScVal(Math.floor(partnerId), { type: "u64" });
    const [directRaw, muxedRaw] = await Promise.all([
      simulateRead<number | bigint>(network, getActiveVault().routerId, "partner_volume", [idU32]),
      simulateRead<number | bigint>(network, getActiveVault().routerId, "muxed_volume", [idU64]),
    ]);
    return {
      directUsd: Number(directRaw ?? 0) / 10_000_000,
      muxedUsd: Number(muxedRaw ?? 0) / 10_000_000,
    };
  } catch {
    return null;
  }
}

export interface Protocol30Status {
  pqKeyConfigured: boolean;
  pqNonce: number;
  muxedId: number;
  muxedAddress: string;
  muxedVolumeUsd: number;
}

function crc16Xmodem(buf: Uint8Array): number {
  let crc = 0;
  for (const byte of buf) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function base32Encode(buf: Uint8Array): string {
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += alpha[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += alpha[(value << (5 - bits)) & 31];
  return out;
}

function encodeMuxedContractAddress(contractId: string, muxedId: number): string {
  const rawContract = StrKey.decodeContract(contractId);
  const idBytes = new Uint8Array(8);
  new DataView(idBytes.buffer).setBigUint64(0, BigInt(muxedId), false);
  const payload = new Uint8Array(1 + rawContract.length + 8);
  payload[0] = 22 << 3;
  payload.set(rawContract, 1);
  payload.set(idBytes, 1 + rawContract.length);
  const crc = crc16Xmodem(payload);
  const full = new Uint8Array(payload.length + 2);
  full.set(payload, 0);
  full[payload.length] = crc & 0xff;
  full[payload.length + 1] = (crc >> 8) & 0xff;
  return base32Encode(full);
}

export async function fetchProtocol30Status(
  network: NetworkMode
): Promise<Protocol30Status | null> {
  const routerId = getActiveVault().routerId;
  if (network !== "testnet" || !routerId) return null;
  try {
    const [pqKey, pqNonce, muxedVol] = await Promise.all([
      simulateRead<unknown>(network, routerId, "guardian_pq_key"),
      simulateRead<number | bigint>(network, routerId, "guardian_pq_nonce"),
      simulateRead<number | bigint>(network, routerId, "muxed_volume", [
        nativeToScVal(1042, { type: "u64" }),
      ]),
    ]);
    return {
      pqKeyConfigured: pqKey !== null && pqKey !== undefined,
      pqNonce: Number(pqNonce ?? 0),
      muxedId: 1042,
      muxedAddress: encodeMuxedContractAddress(routerId, 1042),
      muxedVolumeUsd: Number(muxedVol ?? 0) / 10_000_000,
    };
  } catch {
    return null;
  }
}

export interface PendingGovernanceAlert {
  type: "owner" | "cap" | "upgrade";
  label: string;
  executableAt: number | null;
}

export async function fetchPendingGovernance(
  network: NetworkMode,
  adapterIds: string[],
  vaultIdOverride?: VaultId
): Promise<PendingGovernanceAlert[]> {
  const activeVault = vaultIdOverride ? VAULTS[vaultIdOverride] : getActiveVault();
  if (network !== "testnet" || !activeVault.routerId) return [];
  const alerts: PendingGovernanceAlert[] = [];
  try {
    const [pendingOwner, pendingUpgrade] = await Promise.all([
      simulateRead<string | null>(network, activeVault.routerId, "pending_owner"),
      simulateRead<{ executable_at?: number | bigint } | null>(
        network,
        activeVault.routerId,
        "pending_upgrade"
      ),
    ]);
    if (pendingOwner) {
      alerts.push({
        type: "owner",
        label: `Pending Owner handoff to ${pendingOwner.slice(0, 6)}...${pendingOwner.slice(-4)}`,
        executableAt: null,
      });
    }
    if (pendingUpgrade && typeof pendingUpgrade === "object" && pendingUpgrade.executable_at != null) {
      alerts.push({
        type: "upgrade",
        label: "Router WASM upgrade queued (24h exit window open)",
        executableAt: Number(pendingUpgrade.executable_at),
      });
    }
  } catch {
    // ignore transient read failure
  }

  await Promise.all(
    adapterIds.map(async (adapterId) => {
      try {
        const cap = await simulateRead<{
          max_allocation_bps?: number;
          executable_at?: number | bigint;
        } | null>(network, activeVault.routerId, "get_pending_cap", [
          new Address(adapterId).toScVal(),
        ]);
        if (cap && typeof cap === "object" && cap.executable_at != null) {
          alerts.push({
            type: "cap",
            label: `Cap hike queued for ${adapterId.slice(0, 6)}... (${Number(cap.max_allocation_bps ?? 0) / 100}%)`,
            executableAt: Number(cap.executable_at),
          });
        }
      } catch {
        // ignore
      }
    })
  );
  return alerts;
}

export async function fetchIndexerHistory(
  days = 30,
  vaultIdOverride?: VaultId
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

export async function fetchLiveQuote(
  network: NetworkMode,
  mode: "deposit" | "withdraw_assets" | "redeem_shares",
  rawStroops: number,
  vaultIdOverride?: VaultId
): Promise<number> {
  const safeStroops = Math.floor(rawStroops);
  if (!Number.isFinite(safeStroops) || safeStroops <= 0) return 0;

  const targetVault = vaultIdOverride ? VAULTS[vaultIdOverride] : getActiveVault();
  const method =
    mode === "deposit"
      ? "preview_deposit"
      : mode === "withdraw_assets"
        ? "preview_withdraw"
        : "preview_redeem";

  const out = await simulateRead<bigint | number>(
    network,
    targetVault.routerId,
    method,
    [nativeToScVal(BigInt(safeStroops), { type: "i128" })]
  );
  return Number(out);
}

export interface LiveAttackProbeResult {
  id: string;
  title: string;
  target: string;
  contractId: string;
  expectedGuard: string;
  passed: boolean;
  latencyMs: number;
  rawOutcome: string;
}

async function simulateRawProbe(
  network: NetworkMode,
  contractId: string,
  method: string,
  args: xdr.ScVal[]
): Promise<{ ok: boolean; latencyMs: number; rawOutcome: string }> {
  const t0 = performance.now();
  const rpcUrl = NETWORK_CONFIG[network].rpcUrl;
  const contract = new Contract(contractId);
  const dummyAccount = new Account(DUMMY_SOURCE, "0");
  const tx = new TransactionBuilder(dummyAccount, {
    fee: "100",
    networkPassphrase: NETWORK_CONFIG[network].networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const ask = async () => {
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
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const answer = (await res.json()) as {
      error?: { message?: string };
      result?: {
        error?: string;
        results?: Array<{ xdr?: string }>;
      };
    };
    if (answer.error) throw new Error(answer.error.message || "RPC error");
    return answer;
  };
  let json: Awaited<ReturnType<typeof ask>>;
  try {
    json = await withRpcRetry(ask);
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - t0),
      rawOutcome: err instanceof Error ? err.message : String(err),
    };
  }
  const latencyMs = Math.round(performance.now() - t0);
  if (json.result?.error) {
    return { ok: false, latencyMs, rawOutcome: json.result.error };
  }
  const retvalXdr = json.result?.results?.[0]?.xdr;
  if (!retvalXdr) {
    return { ok: true, latencyMs, rawOutcome: "void" };
  }
  const decoded = scValToNative(xdr.ScVal.fromXDR(retvalXdr, "base64"));
  return { ok: true, latencyMs, rawOutcome: String(decoded) };
}

/**
 * Simulation records the required signatures without checking them, so the owner and curator probes below
 * run as if the real key had signed. A block there means the contract stops the key holder too.
 */
export async function runLiveOnChainAttackLab(
  network: NetworkMode = "testnet"
): Promise<LiveAttackProbeResult[]> {
  const xlmRouter = VAULTS.xlm.routerId;
  const [nonce, adapters] = await Promise.all([
    simulateRead<bigint>(network, xlmRouter, "guardian_pq_nonce"),
    simulateRead<Array<Record<string, unknown>>>(network, xlmRouter, "get_adapters"),
  ]);
  const target = adapters[0];
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
  const u32 = (n: number) => nativeToScVal(n, { type: "u32" });

  const probes: Array<{
    id: string;
    title: string;
    method: string;
    args: xdr.ScVal[];
    expectedGuard: string;
    expect: string;
  }> = [
    {
      id: "cap87-pq",
      title: "Pause the vault with a forged post-quantum signature",
      method: "pq_emergency_pause",
      // The live nonce, so the call reaches signature verification.
      args: [
        nativeToScVal(true, { type: "bool" }),
        nativeToScVal(BigInt(nonce), { type: "u64" }),
        nativeToScVal(deadline, { type: "u64" }),
        nativeToScVal(new Uint8Array(3309), { type: "bytes" }),
      ],
      expectedGuard: "ML-DSA-65 verification fails",
      expect: "Error(Crypto",
    },
    {
      id: "owner-fee",
      title: "Owner key doubles the fee without notice",
      method: "set_performance_fee_bps",
      args: [u32(2_000)],
      expectedGuard: "TimelockRequired (#19)",
      expect: "Error(Contract, #19)",
    },
    {
      id: "curator-cap",
      title: "Curator key sends everything to one venue",
      method: "set_adapter_caps",
      args: [
        new Address(String(target.adapter)).toScVal(),
        u32(10_000),
        nativeToScVal(BigInt(String(target.max_absolute_cap)) * 10n, { type: "i128" }),
        u32(0),
      ],
      expectedGuard: "TimelockRequired (#19)",
      expect: "Error(Contract, #19)",
    },
    {
      id: "curator-exit-floor",
      title: "Curator key switches off the exit test",
      method: "set_min_exit_bps",
      args: [u32(0)],
      expectedGuard: "TimelockRequired (#19)",
      expect: "Error(Contract, #19)",
    },
    {
      id: "max-rate-ceiling",
      title: "Curator key lifts the yield speed limit past 200%",
      method: "set_max_rate_bps",
      args: [u32(25_000)],
      expectedGuard: "InvalidConfig (#5)",
      expect: "Error(Contract, #5)",
    },
  ];

  return Promise.all(
    probes.map(async ({ method, args, expect, ...probe }) => {
      const r = await simulateRawProbe(network, xlmRouter, method, args);
      return {
        ...probe,
        target: "vXLM Router",
        contractId: xlmRouter,
        passed: !r.ok && r.rawOutcome.includes(expect),
        latencyMs: r.latencyMs,
        rawOutcome: r.rawOutcome,
      };
    })
  );
}
