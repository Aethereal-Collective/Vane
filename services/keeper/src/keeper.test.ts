import { describe, expect, it } from "vitest";
import { checkStorageLifetime, isReflectorUsdcHealthy, isTtlHealthy } from "./health";
import { minMoveStroops } from "./keeper";
import {
  effectiveCapStroops,
  planBufferRefill,
  planWaterFillRebalances,
  riskAdjustedScore,
  type VaultStateSnapshot,
  type VenueSnapshot,
} from "./waterfill";

const SCALE = 10_000_000n;

function makeVault(overrides: Partial<VaultStateSnapshot> = {}): VaultStateSnapshot {
  return {
    paused: false,
    totalAssets: 10_000n * SCALE,
    idleAssets: 1_000n * SCALE,
    sharePrice: SCALE,
    highWaterMark: SCALE,
    idleBufferBps: 1000,
    ...overrides,
  };
}

function makeVenue(id: string, overrides: Partial<VenueSnapshot> = {}): VenueSnapshot {
  return {
    adapter: id,
    name: id,
    status: "Active",
    riskTier: 1,
    apyBps: 700,
    utilizationBps: 5000,
    maxUtilBps: 9000,
    maxAllocationBps: 2500,
    maxAbsoluteCap: 50_000n * SCALE,
    realAssets: 1_000n * SCALE,
    ...overrides,
  };
}

describe("Vane Keeper Water-Filling Planner", () => {
  it("computes risk-adjusted score and tapers dynamic cap with utilization", () => {
    expect(riskAdjustedScore(800, 1)).toBe(80_000);
    expect(riskAdjustedScore(800, 2)).toBe(68_000);
    expect(riskAdjustedScore(800, 3)).toBe(56_000);

    const v = makeVenue("A", { maxAllocationBps: 2000, maxAbsoluteCap: 1_500n * SCALE });
    expect(effectiveCapStroops(v, 10_000n * SCALE)).toBe(1_500n * SCALE);

    const tapered = effectiveCapStroops(
      makeVenue("T", { maxAllocationBps: 5000, utilizationBps: 8500, maxUtilBps: 9000 }),
      10_000n * SCALE
    );
    expect(tapered).toBeGreaterThan(1_800n * SCALE);
    expect(tapered).toBeLessThan(2_000n * SCALE);

    const breached = effectiveCapStroops(
      makeVenue("B", { maxAllocationBps: 5000, utilizationBps: 9100, maxUtilBps: 9000 }),
      10_000n * SCALE
    );
    expect(breached).toBe(0n);
  });

  it("drains WindDown or over-utilized venues into top-scoring healthy venue", () => {
    const vault = makeVault();
    const venues: VenueSnapshot[] = [
      makeVenue("CADAPTER_OLD", { status: "WindDown", apyBps: 900, realAssets: 1_000n * SCALE }),
      makeVenue("CADAPTER_HIGH_UTIL", { utilizationBps: 9500, maxUtilBps: 9000, realAssets: 500n * SCALE }),
      makeVenue("CADAPTER_BEST", { apyBps: 820, realAssets: 500n * SCALE, maxAllocationBps: 3000 }),
    ];

    const moves = planWaterFillRebalances(vault, venues, {
      minMoveStroops: 25n * SCALE,
      maxMovesPerCycle: 4,
    });

    expect(moves.length).toBe(2);
    expect(moves[0].fromAdapter).toBe("CADAPTER_HIGH_UTIL");
    expect(moves[0].toAdapter).toBe("CADAPTER_BEST");
    expect(moves[0].amountStroops).toBe(500n * SCALE);
    expect(moves[1].fromAdapter).toBe("CADAPTER_OLD");
    expect(moves[1].amountStroops).toBe(1_000n * SCALE);
  });

  it("a tiny excess in one venue does not block a full drain behind it", () => {
    const moves = planWaterFillRebalances(makeVault(), [
      makeVenue("OVER_BY_ONE", { apyBps: 100, realAssets: 2_501n * SCALE }),
      makeVenue("WINDDOWN", { status: "WindDown", apyBps: 900, realAssets: 800n * SCALE }),
      makeVenue("ROOM", { apyBps: 820, realAssets: 500n * SCALE }),
    ]);
    expect(moves[0]).toMatchObject({ fromAdapter: "WINDDOWN", amountStroops: 800n * SCALE });
  });

  it("leaves a margin below the limit, because interest grows before the move lands", () => {
    const [move] = planWaterFillRebalances(makeVault(), [
      makeVenue("WINDDOWN", { status: "WindDown", realAssets: 5_000n * SCALE }),
      makeVenue("ROOM", { apyBps: 820, realAssets: 500n * SCALE, maxAllocationBps: 3000 }),
    ]);
    expect(move.amountStroops).toBe(2_497n * SCALE);
  });

  it("refills the cash buffer from venues above their limit, and stops at the target", () => {
    const vault = makeVault({ idleAssets: 800n * SCALE, idleBufferBps: 3500 });
    const venues = [
      makeVenue("UNDER", { realAssets: 1_000n * SCALE }),
      makeVenue("OVER_SMALL", { realAssets: 4_000n * SCALE }),
      makeVenue("OVER_BIG", { realAssets: 4_200n * SCALE }),
    ];
    expect(planBufferRefill(vault, venues, 25n * SCALE)).toEqual([
      { adapter: "OVER_BIG", name: "OVER_BIG", amountStroops: 1_700n * SCALE },
      { adapter: "OVER_SMALL", name: "OVER_SMALL", amountStroops: 1_000n * SCALE },
    ]);
    expect(planBufferRefill({ ...vault, idleAssets: 3_500n * SCALE }, venues, 25n * SCALE)).toEqual([]);
    expect(planBufferRefill({ ...vault, paused: true }, venues, 25n * SCALE)).toEqual([]);
  });

  it("never moves capital when vault is paused or out of Impaired adapters", () => {
    const pausedMoves = planWaterFillRebalances(makeVault({ paused: true }), [
      makeVenue("A", { status: "WindDown", realAssets: 500n * SCALE }),
      makeVenue("B", { realAssets: 0n }),
    ]);
    expect(pausedMoves).toHaveLength(0);

    const impairedMoves = planWaterFillRebalances(makeVault(), [
      makeVenue("A", { status: "Impaired", realAssets: 500n * SCALE }),
      makeVenue("B", { realAssets: 0n }),
    ]);
    expect(impairedMoves).toHaveLength(0);
  });

  it("enforces Reflector USDC peg bounds and staleness window", () => {
    expect(isReflectorUsdcHealthy(1.0, 120)).toBe(true);
    expect(isReflectorUsdcHealthy(0.986, 1799)).toBe(true);
    expect(isReflectorUsdcHealthy(0.97, 60)).toBe(false);
    expect(isReflectorUsdcHealthy(1.02, 60)).toBe(false);
    expect(isReflectorUsdcHealthy(1.0, 2500)).toBe(false);
    expect(isTtlHealthy(2_000_000)).toBe(true);
    expect(isTtlHealthy(100_000)).toBe(false);
  });

  it("takes a fractional smallest move and falls back to 25 on nonsense", () => {
    expect(minMoveStroops("0.05")).toBe(500_000n);
    expect(minMoveStroops("1.5")).toBe(15_000_000n);
    for (const raw of [undefined, "", "0", "-3", "abc"]) expect(minMoveStroops(raw)).toBe(250_000_000n);
  });
});

describe("router storage lifetime alert", () => {
  const router = "CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3";
  const titles = async (liveUntilLedgerSeq?: number) => {
    const sent: string[] = [];
    await checkStorageLifetime(
      {
        getLatestLedger: async () => ({ sequence: 1_000 }),
        getLedgerEntries: async () => ({ entries: [{ liveUntilLedgerSeq }] }),
      } as unknown as Parameters<typeof checkStorageLifetime>[0],
      router,
      async (a) => void sent.push(`${a.severity} ${a.title}`)
    );
    return sent;
  };

  it("stays quiet with months left, warns when it runs low, and says when it cannot tell", async () => {
    expect(await titles(2_500_000)).toEqual([]);
    expect(await titles(100_000)).toEqual(["WARN Router Contract Storage TTL Low"]);
    expect(await titles(20_000)).toEqual(["CRITICAL Router Contract Storage TTL Low"]);
    expect(await titles(undefined)).toEqual(["WARN Router storage lifetime could not be read"]);
  });
});
