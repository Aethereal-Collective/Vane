import {
  formatInDisplayCurrency,
  getAssetUsdPrice,
  getDisplayCurrency,
} from "./currency.js";

export type RiskTierLabel = "TIER A" | "TIER B" | "TIER C";

export interface VenueRiskInput {
  id: string;
  name: string;
  protocolTag: string;
  status: "Active" | "WindDown" | "Impaired" | "Removed";
  apyBps: number;
  utilizationBps: number;
  maxUtilBps: number;
  backstopBps: number;
  maxAllocationBps: number;
  maxAbsoluteCap: number;
  realAssets: number;
  /** What the vault put in. realAssets minus principal is the measured gain or loss. */
  principal?: number;
  riskTier: number; // 1, 2, 3
  exitProfile: "Instant" | "Queued" | "Fixed-Term";
  hasClawbackFlag: boolean;
  /** Place in the contract's own withdrawal order, starting at 0. */
  withdrawOrder?: number;
}

export interface RiskEvaluation {
  score: number; // 0 to 100 (higher is safer)
  tierLabel: RiskTierLabel;
  riskAdjustedApyBps: number;
  utilizationHealthy: boolean;
  factors: {
    label: string;
    value: string;
    ok: boolean;
  }[];
}

let livePoolTvlMap: Record<string, number> = {};
let liveYieldSplitMap: Record<string, { baseRatio: number; rewardRatio: number }> = {};

export function setLivePoolTvlMap(map: Record<string, number>) {
  livePoolTvlMap = { ...map };
}

export function setLiveYieldSplitMap(
  map: Record<string, { baseRatio: number; rewardRatio: number }>
) {
  liveYieldSplitMap = { ...map };
}

export function getVenueYieldSplit(v: Pick<VenueRiskInput, "protocolTag" | "apyBps">): {
  baseApyBps: number;
  rewardApyBps: number;
  sourceLabel: string;
} {
  const entry = liveYieldSplitMap[v.protocolTag.toLowerCase()];
  if (entry && Number.isFinite(entry.baseRatio) && Number.isFinite(entry.rewardRatio)) {
    const sum = entry.baseRatio + entry.rewardRatio;
    if (sum > 0) {
      const baseApyBps = Math.round((v.apyBps * entry.baseRatio) / sum);
      const rewardApyBps = Math.max(0, v.apyBps - baseApyBps);
      return {
        baseApyBps,
        rewardApyBps,
        sourceLabel: rewardApyBps > 0 ? "Base + Reward" : "Base Only",
      };
    }
  }
  return {
    baseApyBps: Math.max(0, v.apyBps),
    rewardApyBps: 0,
    sourceLabel: "On-Chain Base",
  };
}

export function getPoolTvlUsd(protocolTag: string): number | null {
  const key = protocolTag.toLowerCase();
  const val = livePoolTvlMap[key];
  return typeof val === "number" && Number.isFinite(val) && val > 0 ? val : null;
}

/** Rate at today's venue yields, after the performance fee. */
export function computeVaultNetApyBps(
  venues: Pick<VenueRiskInput, "status" | "apyBps" | "realAssets" | "maxAllocationBps">[],
  totalAssets: number,
  idleBufferBps = 1_000,
  performanceFeeBps = 1_000
): number {
  const kept = (10_000 - performanceFeeBps) / 10_000;
  if (totalAssets > 0) {
    let sum = 0;
    for (const v of venues) {
      if (v.status === "Active" || v.status === "WindDown") {
        sum += v.apyBps * v.realAssets;
      }
    }
    return Math.round((sum / totalAssets) * kept);
  }

  const active = venues.filter((v) => v.status === "Active" && v.maxAllocationBps > 0);
  if (active.length === 0) return 0;

  let capSum = 0;
  let weightedSum = 0;
  for (const v of active) {
    capSum += v.maxAllocationBps;
    weightedSum += v.apyBps * v.maxAllocationBps;
  }
  if (capSum <= 0) return 0;

  const deployableBps = Math.max(0, 10_000 - idleBufferBps);
  const effectiveDeployBps = Math.min(capSum, deployableBps);
  return Math.round((weightedSum / capSum) * (effectiveDeployBps / 10_000) * kept);
}

export function computeDynamicCapBps(
  venue: Pick<VenueRiskInput, "status" | "maxAllocationBps" | "utilizationBps" | "maxUtilBps">
): number {
  if (
    venue.status !== "Active" ||
    venue.maxAllocationBps <= 0 ||
    venue.utilizationBps > venue.maxUtilBps
  ) {
    return 0;
  }
  const kinkBps = Math.floor((venue.maxUtilBps * 75) / 100);
  if (venue.utilizationBps <= kinkBps) {
    return venue.maxAllocationBps;
  }
  const span = Math.max(1, venue.maxUtilBps - kinkBps);
  const headroom = Math.max(0, venue.maxUtilBps - venue.utilizationBps);
  const taperBps = 2_000 + Math.floor((8_000 * headroom) / span);
  return Math.floor((venue.maxAllocationBps * taperBps) / 10_000);
}

/**
 * Cash above the vault's target that still fits under the pool limits. A deposit is measured against the vault's
 * size before it, so a large one waits here until the keeper's next cycle.
 */
export function cashWaitingForPools(
  venues: Pick<
    VenueRiskInput,
    "status" | "maxAllocationBps" | "maxAbsoluteCap" | "utilizationBps" | "maxUtilBps" | "realAssets"
  >[],
  vault: { totalAssets: number; idleAssets: number; idleBufferBps: number }
): number {
  const spare = vault.idleAssets - (vault.totalAssets * vault.idleBufferBps) / 10_000;
  const room = venues.reduce((sum, v) => {
    const cap = Math.min(
      (vault.totalAssets * computeDynamicCapBps(v)) / 10_000,
      v.maxAbsoluteCap
    );
    return sum + Math.max(0, cap - v.realAssets);
  }, 0);
  return Math.max(0, Math.min(spare, room));
}

export function getTierWeight(riskTier: number): number {
  if (riskTier === 1) return 1.0;
  if (riskTier === 2) return 0.85;
  return 0.70;
}

export function shortVenueName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("soroswap") && lower.includes("busdc")) return "Soroswap bUSDC";
  if (lower.includes("soroswap") && lower.includes("usdc/eurc")) return "Soroswap USDC/EURC";
  if (lower.includes("soroswap") && lower.includes("eurc/usdc")) return "Soroswap EURC/USDC";
  if (lower.includes("soroswap") && lower.includes("eurc/xlm")) return "Soroswap EURC/XLM";
  if (lower.includes("soroswap") && lower.includes("usdc/xlm")) return "Soroswap USDC/XLM";
  if (lower.includes("soroswap") && lower.includes("xlm/usdc")) return "Soroswap XLM/USDC";
  if (lower.includes("soroswap") && lower.includes("usdc")) return "Soroswap USDC";
  if (lower.includes("testnetv2")) return "Blend TestnetV2";
  if (lower.includes("blend")) return "Blend v2.1";
  if (lower.includes("defindex")) return "DeFindex";
  if (lower.includes("aquarius")) return "Aquarius";
  return name.replace(/\b(Pool|LP|Vault)\b/gi, "").trim().split(/\s+/).slice(0, 2).join(" ");
}

export function evaluateVenueRisk(v: VenueRiskInput): RiskEvaluation {
  const utilPct = v.utilizationBps / 100;
  const maxUtilPct = v.maxUtilBps / 100;
  const backstopPct = v.backstopBps / 100;

  let score = 100;

  // 1. Utilization penalty
  const utilizationHealthy = v.utilizationBps <= v.maxUtilBps;
  if (!utilizationHealthy) {
    score -= 35;
  } else if (v.utilizationBps > 8000) {
    score -= 15;
  } else if (v.utilizationBps > 6500) {
    score -= 6;
  }

  // 2. Backstop coverage. Only a live reading counts; a typed-in estimate scores the same as none.
  const backstopLive = hasLiveRate(v);
  if (!backstopLive || v.backstopBps < 1000) {
    score -= 20;
  } else if (v.backstopBps < 1800) {
    score -= 8;
  }

  // 3. Exit liquidity profile
  if (v.exitProfile === "Fixed-Term") {
    score -= 12;
  } else if (v.exitProfile === "Queued") {
    score -= 6;
  }

  // 4. Asset issuer flag
  if (v.hasClawbackFlag) {
    score -= 10;
  }

  // 5. A two-asset pool can return less than was put in even when nothing breaks
  const twoAsset = isLpVenue(v);
  if (twoAsset) score -= 20;

  // 6. Status penalty
  if (v.status === "Impaired") {
    score = 0;
  } else if (v.status === "WindDown") {
    score = Math.min(score, 45);
  }

  score = Math.max(0, Math.min(100, score));

  const tierLabel: RiskTierLabel =
    v.riskTier <= 1 ? "TIER A" : v.riskTier === 2 ? "TIER B" : "TIER C";

  const weight = getTierWeight(v.riskTier);
  const riskAdjustedApyBps = Math.round(v.apyBps * weight);

  return {
    score,
    tierLabel,
    riskAdjustedApyBps,
    utilizationHealthy,
    factors: [
      {
        label: "Utilization",
        value: `${utilPct.toFixed(1)}% / ${maxUtilPct.toFixed(0)}% cap`,
        ok: utilizationHealthy,
      },
      {
        label: "Backstop",
        value: backstopLive ? `${backstopPct.toFixed(1)}% coverage` : "None",
        ok: backstopLive && v.backstopBps >= 1500,
      },
      {
        label: "Asset Exposure",
        value: twoAsset ? "Two assets" : "Deposit asset only",
        ok: !twoAsset,
      },
      {
        label: "Liquidity Exit",
        value: v.exitProfile,
        ok: v.exitProfile === "Instant",
      },
      {
        label: "Pool Depth",
        value: (() => {
          const tvl = getPoolTvlUsd(v.protocolTag);
          return tvl !== null ? formatCompactUsd(tvl) : "On-chain cap";
        })(),
        ok: (() => {
          const tvl = getPoolTvlUsd(v.protocolTag);
          return tvl !== null ? tvl >= 4_000_000 : v.maxAbsoluteCap > 0;
        })(),
      },
    ],
  };
}

/** Only Blend derives its rate and utilization from live reserves. Other adapters store a curator estimate. */
export function hasLiveRate(v: Pick<VenueRiskInput, "protocolTag">): boolean {
  return v.protocolTag.toLowerCase() === "blend";
}

export function isLpVenue(v: Pick<VenueRiskInput, "protocolTag">): boolean {
  return /^(soroswap|aquarius)/.test(v.protocolTag.toLowerCase());
}

/** Measured result since entry in percent, or null when less than 0.1 token was put in: only dust is left. */
export function measuredResultPct(
  v: Pick<VenueRiskInput, "realAssets" | "principal">
): number | null {
  if (!v.principal || v.principal < 1_000_000) return null;
  return ((v.realAssets - v.principal) / v.principal) * 100;
}

export interface WaterFillEntry {
  venue: VenueRiskInput;
  supplyQueueRank: number;
  withdrawQueueRank: number;
  poolTvlUsd: number | null;
  baseRiskAdjApyBps: number;
  marginalApyBps: number;
  allocatedUsd: number;
  allocatedPct: number;
  capUsd: number;
  capHit: boolean;
}

export function computeWaterFillingAllocation(
  venues: VenueRiskInput[],
  totalDepositUsd: number,
  idleBufferBps = 1000
): {
  idleUsd: number;
  idlePct: number;
  entries: WaterFillEntry[];
} {
  const safeTotal = Number.isFinite(totalDepositUsd)
    ? Math.max(0, totalDepositUsd)
    : 0;
  const deployableUsd = Math.max(0, safeTotal - (safeTotal * idleBufferBps) / 10_000);

  const state = venues.map((v) => {
    const poolTvlUsd = getPoolTvlUsd(v.protocolTag);
    const depthAnchor = poolTvlUsd ?? Math.max(100_000, v.maxAbsoluteCap / 10_000_000);
    const baseRiskAdjApyBps = Math.round(v.apyBps * getTierWeight(v.riskTier));
    const eligible = v.status === "Active" && v.utilizationBps <= v.maxUtilBps && v.maxAllocationBps > 0;
    // Same rule as the contract: the lower of the tapered percentage and the absolute cap.
    const capUsd = Math.min((safeTotal * computeDynamicCapBps(v)) / 10_000, v.maxAbsoluteCap / 10_000_000);
    return {
      venue: v,
      poolTvlUsd,
      depthAnchor,
      baseRiskAdjApyBps,
      allocatedUsd: 0,
      capUsd,
      eligible,
    };
  });

  // Iterative Water-Filling across 200 base tranches (pouring remaining capital cleanly)
  const STEPS = 200;
  const tranche = deployableUsd / STEPS;
  let remainingDeployable = deployableUsd;
  let guard = 0;
  if (tranche > 0) {
    while (remainingDeployable > 1e-6 && guard < STEPS * 4) {
      guard += 1;
      let bestIdx = -1;
      let bestMarginal = -1;

      for (let i = 0; i < state.length; i++) {
        const s = state[i];
        if (!s.eligible || s.allocatedUsd >= s.capUsd - 1e-6) continue;
        const marginal = s.baseRiskAdjApyBps * (s.depthAnchor / (s.depthAnchor + s.allocatedUsd * 18));
        if (marginal > bestMarginal) {
          bestMarginal = marginal;
          bestIdx = i;
        }
      }

      if (bestIdx === -1) break;
      const chosen = state[bestIdx];
      const room = chosen.capUsd - chosen.allocatedUsd;
      const fill = Math.min(tranche, room, remainingDeployable);
      if (fill <= 0) break;
      chosen.allocatedUsd += fill;
      remainingDeployable -= fill;
    }
  }

  // Supply Queue rank: descending baseRiskAdjApyBps, tie-broken by higher depthAnchor
  const supplyOrder = [...state]
    .sort((a, b) =>
      b.baseRiskAdjApyBps !== a.baseRiskAdjApyBps
        ? b.baseRiskAdjApyBps - a.baseRiskAdjApyBps
        : b.depthAnchor - a.depthAnchor
    )
    .map((s) => s.venue.id);

  // Withdraw rank: the contract's own order when known. Otherwise Instant exit first, then highest Pool TVL, then lowest APY (preserve high-yield positions)
  const exitPriority = (p: VenueRiskInput["exitProfile"]) =>
    p === "Instant" ? 0 : p === "Queued" ? 1 : 2;
  const withdrawOrder = [...state]
    .sort((a, b) => {
      if (a.venue.withdrawOrder !== undefined && b.venue.withdrawOrder !== undefined) {
        return a.venue.withdrawOrder - b.venue.withdrawOrder;
      }
      const ep = exitPriority(a.venue.exitProfile) - exitPriority(b.venue.exitProfile);
      if (ep !== 0) return ep;
      if (b.depthAnchor !== a.depthAnchor) return b.depthAnchor - a.depthAnchor;
      return a.baseRiskAdjApyBps - b.baseRiskAdjApyBps;
    })
    .map((s) => s.venue.id);

  const entries: WaterFillEntry[] = state.map((s) => {
    const marginalApyBps = Math.round(
      s.baseRiskAdjApyBps * (s.depthAnchor / (s.depthAnchor + s.allocatedUsd * 18))
    );
    const allocatedPct = safeTotal > 0 ? (s.allocatedUsd / safeTotal) * 100 : 0;
    return {
      venue: s.venue,
      supplyQueueRank: supplyOrder.indexOf(s.venue.id) + 1,
      withdrawQueueRank: withdrawOrder.indexOf(s.venue.id) + 1,
      poolTvlUsd: s.poolTvlUsd,
      baseRiskAdjApyBps: s.baseRiskAdjApyBps,
      marginalApyBps,
      allocatedUsd: s.allocatedUsd,
      allocatedPct,
      capUsd: s.capUsd,
      capHit: s.eligible && s.capUsd > 0 && s.allocatedUsd >= s.capUsd * 0.995,
    };
  });

  // What the caps leave over stays in cash.
  const idleUsd = Math.max(0, safeTotal - state.reduce((sum, s) => sum + s.allocatedUsd, 0));
  return {
    idleUsd,
    idlePct: safeTotal > 0 ? (idleUsd / safeTotal) * 100 : idleBufferBps / 100,
    entries,
  };
}

export function formatCompactUsd(usd: number): string {
  return formatInDisplayCurrency(usd, { compact: true });
}

export function formatUsd(raw7: number): string {
  return formatInDisplayCurrency(raw7 / 10_000_000);
}

export function formatAsset(raw7: number, _symbol?: string): string {
  return formatUsd(raw7);
}

export function formatVaultAmount(
  raw7: number,
  opts?: {
    unitPrefix?: string;
    assetSymbol?: string;
    compact?: boolean;
    decimals?: number;
    preserveNative?: boolean;
  }
): string {
  const val = raw7 / 10_000_000;
  const symbol = opts?.assetSymbol ?? "USDC";

  if (!opts?.preserveNative && getDisplayCurrency() !== "USD") {
    const usdVal = val * getAssetUsdPrice(symbol);
    return formatInDisplayCurrency(usdVal, {
      compact: opts?.compact,
      decimals: opts?.decimals,
    });
  }

  const prefix = opts?.unitPrefix ?? "$";
  const decimals = opts?.decimals ?? 2;

  if (opts?.compact && Math.abs(val) >= 1_000) {
    const scaled =
      Math.abs(val) >= 1_000_000
        ? `${(val / 1_000_000).toFixed(1)}M`
        : `${(val / 1_000).toFixed(1)}K`;
    return prefix ? `${prefix}${scaled}` : `${scaled} ${symbol}`;
  }

  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);

  return prefix ? `${prefix}${formatted}` : `${formatted} ${symbol}`;
}

export function formatApy(bps: number): string {
  return `${(bps / 100).toFixed(2)}%`;
}

export function shortAddr(addr: string): string {
  if (!addr || addr.length < 12) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-6)}`;
}
