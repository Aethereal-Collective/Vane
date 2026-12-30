export interface VaultStateSnapshot {
  paused: boolean;
  totalAssets: bigint;
  idleAssets: bigint;
  sharePrice: bigint;
  highWaterMark: bigint;
  idleBufferBps: number;
}

export interface VenueSnapshot {
  adapter: string;
  name: string;
  status: "Active" | "WindDown" | "Impaired" | "Removed";
  riskTier: number;
  apyBps: number;
  utilizationBps: number;
  maxUtilBps: number;
  maxAllocationBps: number;
  maxAbsoluteCap: bigint;
  realAssets: bigint;
}

export interface RebalanceMove {
  fromAdapter: string;
  toAdapter: string;
  amountStroops: bigint;
  reason: string;
}

export interface PlannerConfig {
  minMoveStroops: bigint;
  maxMovesPerCycle: number;
}

const SCALE_STROOPS = 10_000_000n;

export function riskAdjustedScore(apyBps: number, riskTier: number, utilizationBps = 0): number {
  const weight = riskTier === 1 ? 100 : riskTier === 2 ? 85 : 70;
  const headroom = Math.max(1, 10_000 - utilizationBps);
  return Math.round((apyBps * weight * headroom) / 10_000);
}

export function effectiveCapStroops(v: VenueSnapshot, totalAssets: bigint): bigint {
  if (v.status !== "Active" || v.maxAllocationBps <= 0 || v.maxAbsoluteCap <= 0n) {
    return 0n;
  }
  if (v.utilizationBps > v.maxUtilBps) {
    return 0n;
  }
  const relCap = (totalAssets * BigInt(v.maxAllocationBps)) / 10_000n;
  const hardCap = relCap < v.maxAbsoluteCap ? relCap : v.maxAbsoluteCap;
  const kinkBps = Math.floor((v.maxUtilBps * 75) / 100);
  if (v.utilizationBps <= kinkBps) {
    return hardCap;
  }
  const span = Math.max(1, v.maxUtilBps - kinkBps);
  const headroom = Math.max(0, v.maxUtilBps - v.utilizationBps);
  const taperBps = 2_000n + (8_000n * BigInt(headroom)) / BigInt(span);
  return (hardCap * taperBps) / 10_000n;
}

/**
 * Money above a venue's limit goes back to cash while the vault holds less cash than its target.
 * Withdrawals spend cash first, so without this step the promised buffer never comes back.
 */
export function planBufferRefill(
  vault: VaultStateSnapshot,
  venues: VenueSnapshot[],
  minMoveStroops: bigint
): { adapter: string; name: string; amountStroops: bigint }[] {
  if (vault.paused) return [];
  let shortfall = (vault.totalAssets * BigInt(vault.idleBufferBps)) / 10_000n - vault.idleAssets;
  const refills: { adapter: string; name: string; amountStroops: bigint }[] = [];
  const over = venues
    .filter((v) => v.status === "Active" || v.status === "WindDown")
    .map((v) => ({ v, excess: v.realAssets - effectiveCapStroops(v, vault.totalAssets) }))
    .sort((a, b) => (a.excess < b.excess ? 1 : -1));
  for (const { v, excess } of over) {
    const amountStroops = excess < shortfall ? excess : shortfall;
    if (amountStroops < minMoveStroops) continue;
    refills.push({ adapter: v.adapter, name: v.name, amountStroops });
    shortfall -= amountStroops;
  }
  return refills;
}

// Interest keeps growing between planning and execution, so a move that fills a limit exactly gets rejected.
const CAP_MARGIN_BPS = 10n;

export function planWaterFillRebalances(
  vault: VaultStateSnapshot,
  venues: VenueSnapshot[],
  cfg: PlannerConfig = { minMoveStroops: 25n * SCALE_STROOPS, maxMovesPerCycle: 4 }
): RebalanceMove[] {
  if (vault.paused || vault.totalAssets <= 0n) {
    return [];
  }

  const working = venues.map((v) => ({
    ...v,
    cap: effectiveCapStroops(v, vault.totalAssets),
    score: riskAdjustedScore(v.apyBps, v.riskTier, v.utilizationBps),
    current: v.realAssets,
  }));

  const moves: RebalanceMove[] = [];

  // 1. Prioritize draining WindDown or over-utilized or over-cap venues into healthy highest-score venues
  for (let round = 0; round < cfg.maxMovesPerCycle; round++) {
    const sources = working
      .filter((s) => {
        if (s.status === "Impaired" || s.status === "Removed") return false;
        const mustDrain = s.status === "WindDown" || s.utilizationBps > s.maxUtilBps || s.current > s.cap;
        if (mustDrain) return s.current >= cfg.minMoveStroops;
        return s.current >= cfg.minMoveStroops;
      })
      .sort((a, b) => {
        const aMust = a.status === "WindDown" || a.utilizationBps > a.maxUtilBps || a.current > a.cap ? 1 : 0;
        const bMust = b.status === "WindDown" || b.utilizationBps > b.maxUtilBps || b.current > b.cap ? 1 : 0;
        if (aMust !== bMust) return bMust - aMust;
        return a.score - b.score;
      });

    const targets = working
      .filter((t) => t.status === "Active" && t.utilizationBps <= t.maxUtilBps && t.cap > t.current)
      .sort((a, b) => b.score - a.score);

    if (sources.length === 0 || targets.length === 0) break;

    // The first source that has a worthwhile move; a small excess must not block a bigger drain behind it.
    let pick: { src: (typeof working)[number]; dst: (typeof working)[number]; rawMove: bigint } | null = null;
    for (const src of sources) {
      const dst = targets.find((t) => t.adapter !== src.adapter);
      if (!dst) continue;
      const drainAll = src.status === "WindDown" || src.utilizationBps > src.maxUtilBps;
      const overCap = src.current > src.cap;
      // Skip yield-chasing if score gain is negligible (< 4000 weighted bps = ~0.40% Tier-1 APY)
      if (!drainAll && !overCap && dst.score - src.score < 4_000) continue;
      const available = !drainAll && overCap ? src.current - src.cap : src.current;
      const room = dst.cap - (dst.cap * CAP_MARGIN_BPS) / 10_000n - dst.current;
      const amount = available < room ? available : room;
      if (amount < cfg.minMoveStroops) continue;
      pick = { src, dst, rawMove: amount };
      break;
    }
    if (!pick) break;
    const { src, dst, rawMove } = pick;
    const srcMustDrain =
      src.status === "WindDown" || src.utilizationBps > src.maxUtilBps || src.current > src.cap;
    const scoreGain = dst.score - src.score;

    src.current -= rawMove;
    dst.current += rawMove;

    moves.push({
      fromAdapter: src.adapter,
      toAdapter: dst.adapter,
      amountStroops: rawMove,
      reason: srcMustDrain
        ? `Risk guardrail drain (${src.status}, util ${src.utilizationBps}bps) -> ${dst.name}`
        : `Yield optimization (+${(scoreGain / 100).toFixed(1)} score) -> ${dst.name}`,
    });
  }

  return moves;
}
