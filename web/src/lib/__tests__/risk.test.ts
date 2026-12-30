import { describe, expect, it } from "vitest";
import {
  computeDynamicCapBps,
  cashWaitingForPools,
  computeWaterFillingAllocation,
  measuredResultPct,
  evaluateVenueRisk,
  formatUsd,
  getVenueYieldSplit,
  setLiveYieldSplitMap,
  type VenueRiskInput,
} from "../risk";
import { RISK_GRAPH_PROFILES } from "../riskGraph";

const SAMPLE_VENUES: VenueRiskInput[] = [
  {
    id: "C_BLEND",
    name: "Blend FixedV2 Pool",
    protocolTag: "blend",
    status: "Active",
    apyBps: 720,
    utilizationBps: 6400,
    maxUtilBps: 9000,
    backstopBps: 1850,
    maxAllocationBps: 2500,
    maxAbsoluteCap: 250_000_0000000,
    realAssets: 525_0000000,
    riskTier: 1,
    exitProfile: "Instant",
    hasClawbackFlag: false,
  },
  {
    id: "C_AQUARIUS",
    name: "Aquarius Stable Pool",
    protocolTag: "aquarius",
    status: "Active",
    apyBps: 640,
    utilizationBps: 4800,
    maxUtilBps: 9000,
    backstopBps: 2200,
    maxAllocationBps: 2000,
    maxAbsoluteCap: 200_000_0000000,
    realAssets: 350_0000000,
    riskTier: 1,
    exitProfile: "Instant",
    hasClawbackFlag: false,
  },
  {
    id: "C_TEMPLAR",
    name: "Templar Precept Lending",
    protocolTag: "templar",
    status: "Active",
    apyBps: 750,
    utilizationBps: 5800,
    maxUtilBps: 9000,
    backstopBps: 1900,
    maxAllocationBps: 2000,
    maxAbsoluteCap: 200_000_0000000,
    realAssets: 490_0000000,
    riskTier: 1,
    exitProfile: "Instant",
    hasClawbackFlag: false,
  },
  {
    id: "C_SPECTRA",
    name: "Spectra Fixed-Rate RWA",
    protocolTag: "spectra",
    status: "Active",
    apyBps: 840,
    utilizationBps: 4200,
    maxUtilBps: 8500,
    backstopBps: 1500,
    maxAllocationBps: 1200,
    maxAbsoluteCap: 120_000_0000000,
    realAssets: 315_0000000,
    riskTier: 2,
    exitProfile: "Fixed-Term",
    hasClawbackFlag: false,
  },
  {
    id: "C_SOROSWAP",
    name: "Soroswap Stable LP",
    protocolTag: "soroswap",
    status: "Active",
    apyBps: 810,
    utilizationBps: 6300,
    maxUtilBps: 8500,
    backstopBps: 1350,
    maxAllocationBps: 1200,
    maxAbsoluteCap: 120_000_0000000,
    realAssets: 280_0000000,
    riskTier: 2,
    exitProfile: "Instant",
    hasClawbackFlag: false,
  },
  {
    id: "C_ZENEX",
    name: "Zenex Perps Vault",
    protocolTag: "zenex",
    status: "Active",
    apyBps: 1120,
    utilizationBps: 7100,
    maxUtilBps: 8000,
    backstopBps: 1100,
    maxAllocationBps: 600,
    maxAbsoluteCap: 60_000_0000000,
    realAssets: 192_5000000,
    riskTier: 3,
    exitProfile: "Queued",
    hasClawbackFlag: false,
  },
];

describe("Vane Water-Filling & Risk Engine", () => {
  it("counts only the cash that is above target and still fits the pools", () => {
    const pool = {
      status: "Active" as const, maxAllocationBps: 4000, maxAbsoluteCap: 1e12, utilizationBps: 0, maxUtilBps: 9000, realAssets: 100,
    };
    const vault = { totalAssets: 1000, idleAssets: 900, idleBufferBps: 3500 };
    expect(cashWaitingForPools([pool], vault)).toBe(300);
    expect(cashWaitingForPools([{ ...pool, maxAbsoluteCap: 150 }], vault)).toBe(50);
    expect(cashWaitingForPools([pool], { ...vault, idleAssets: 300 })).toBe(0);
  });

  it("conserves 100% of deposit across idle buffer and venues from $100 to $10M", () => {
    for (const depositUsd of [100, 1000, 10_000, 100_000, 500_000, 10_000_000]) {
      const res = computeWaterFillingAllocation(SAMPLE_VENUES, depositUsd, 1000);
      const sumVenues = res.entries.reduce((acc, e) => acc + e.allocatedUsd, 0);
      expect(res.idleUsd + sumVenues).toBeCloseTo(depositUsd, 4);
      expect(res.idlePct).toBeGreaterThanOrEqual(9.99);
    }
  });

  it("keeps money in cash once a venue reaches its absolute cap", () => {
    const venue = { ...SAMPLE_VENUES[0], utilizationBps: 0, maxAllocationBps: 4000, maxAbsoluteCap: 160_0000000 };
    const res = computeWaterFillingAllocation([venue], 10_000, 1000);
    expect(res.entries[0].allocatedUsd).toBeCloseTo(160, 4);
    expect(res.idleUsd).toBeCloseTo(9_840, 4);
  });

  it("uses the withdrawal order of the contract and hides the result of a dust position", () => {
    const venues = SAMPLE_VENUES.map((v, i) => ({ ...v, withdrawOrder: SAMPLE_VENUES.length - 1 - i }));
    const ranks = computeWaterFillingAllocation(venues, 10_000, 1000).entries.map((e) => e.withdrawQueueRank);
    expect(ranks).toEqual(venues.map((v) => v.withdrawOrder + 1));
    expect(measuredResultPct({ realAssets: 0, principal: 554_000 })).toBeNull();
    expect(measuredResultPct({ realAssets: 0, principal: 5_000_000 })).toBe(-100);
  });

  it("strictly enforces per-venue hard allocation caps and computes dynamic utilization-tapered caps", () => {
    expect(
      computeDynamicCapBps({
        status: "Active",
        maxAllocationBps: 4000,
        utilizationBps: 5000,
        maxUtilBps: 9000,
      })
    ).toBe(4000);
    const tapered = computeDynamicCapBps({
      status: "Active",
      maxAllocationBps: 4000,
      utilizationBps: 8500,
      maxUtilBps: 9000,
    });
    expect(tapered).toBeGreaterThan(1400);
    expect(tapered).toBeLessThan(1600);
    expect(
      computeDynamicCapBps({
        status: "WindDown",
        maxAllocationBps: 4000,
        utilizationBps: 9700,
        maxUtilBps: 9000,
      })
    ).toBe(0);

    const res = computeWaterFillingAllocation(SAMPLE_VENUES, 100_000, 1000);
    for (const entry of res.entries) {
      const maxPct = entry.venue.maxAllocationBps / 100;
      expect(entry.allocatedPct).toBeLessThanOrEqual(maxPct + 0.05);
    }
  });

  it("routes zero capital to impaired or over-utilized venues", () => {
    const stressed: VenueRiskInput[] = SAMPLE_VENUES.map((v, i) => {
      if (i === 0) return { ...v, status: "Impaired" };
      if (i === 1) return { ...v, utilizationBps: 9500, maxUtilBps: 9000 };
      return v;
    });
    const res = computeWaterFillingAllocation(stressed, 50_000, 1000);
    expect(res.entries[0].allocatedUsd).toBe(0);
    expect(res.entries[1].allocatedUsd).toBe(0);
    expect(evaluateVenueRisk(stressed[0]).score).toBe(0);
    expect(evaluateVenueRisk(stressed[1]).utilizationHealthy).toBe(false);
  });

  it("handles zero, negative, NaN, and empty venue inputs without throwing or returning NaN", () => {
    for (const bad of [0, -100, Number.NaN]) {
      const res = computeWaterFillingAllocation(SAMPLE_VENUES, bad, 1000);
      expect(Number.isNaN(res.idleUsd)).toBe(false);
      expect(res.idleUsd).toBe(0);
      for (const e of res.entries) {
        expect(Number.isNaN(e.allocatedUsd)).toBe(false);
        expect(e.allocatedUsd).toBe(0);
      }
    }
    const empty = computeWaterFillingAllocation([], 10_000, 1000);
    expect(empty.entries).toHaveLength(0);
  });

  it("formats USD stroop amounts cleanly without XLM references", () => {
    expect(formatUsd(3500_0248669)).toBe("$3,500.02");
    expect(formatUsd(0)).toBe("$0.00");
  });

  it("maintains 5 live-CPI graded Risk Graph profiles with 5 dependency layers and zero em-dash strings", () => {
    const profiles = Object.values(RISK_GRAPH_PROFILES);
    expect(profiles).toHaveLength(5);
    for (const p of profiles) {
      expect(p.executionMode).toBe("live-cpi");
      expect(p.stack).toHaveLength(5);
      expect(p.closedLoop.receiverVaultOnly).toBe(true);
      expect(p.closedLoop.zeroApprovalReset).toBe(true);
      expect(p.closedLoop.noArbitraryCalls).toBe(true);
      expect(p.closedLoop.rollingPriceAnchor).toBe(true);
      const serialized = JSON.stringify(p);
      expect(serialized).not.toContain("—");
    }
  });

  it("keeps tierLabel unified with on-chain riskTier during WindDown and computes Base/Reward APY splits", () => {
    const windDownTier1: VenueRiskInput = {
      ...SAMPLE_VENUES[0],
      status: "WindDown",
      riskTier: 1,
      utilizationBps: 9790,
    };
    const evaluated = evaluateVenueRisk(windDownTier1);
    expect(evaluated.tierLabel).toBe("TIER A");
    expect(evaluated.score).toBeLessThanOrEqual(45);

    setLiveYieldSplitMap({ blend: { baseRatio: 3, rewardRatio: 1 } });
    const split = getVenueYieldSplit({ protocolTag: "blend", apyBps: 800 });
    expect(split.baseApyBps).toBe(600);
    expect(split.rewardApyBps).toBe(200);
    setLiveYieldSplitMap({});

    const fallbackSplit = getVenueYieldSplit({ protocolTag: "unmapped", apyBps: 650 });
    expect(fallbackSplit.baseApyBps).toBe(650);
    expect(fallbackSplit.rewardApyBps).toBe(0);
  });

  it("orders Withdraw Queue with Instant venues ahead of Queued and Fixed-Term", () => {
    const res = computeWaterFillingAllocation(SAMPLE_VENUES, 50_000, 1000);
    const instantRanks = res.entries
      .filter((e) => e.venue.exitProfile === "Instant")
      .map((e) => e.withdrawQueueRank);
    const nonInstantRanks = res.entries
      .filter((e) => e.venue.exitProfile !== "Instant")
      .map((e) => e.withdrawQueueRank);
    expect(Math.max(...instantRanks)).toBeLessThan(Math.min(...nonInstantRanks));
  });
});
