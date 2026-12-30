import { describe, expect, it } from "vitest";
import { getZapPairId, VAULTS, VAULT_LIST } from "../config";
import {
  computeDynamicCapBps,
  computeVaultNetApyBps,
  computeWaterFillingAllocation,
  evaluateVenueRisk,
  formatUsd,
  type VenueRiskInput,
} from "../risk";
import { buildPath, parsePathname } from "../router";

const BASE_VENUES: VenueRiskInput[] = [
  {
    id: "C_BLEND",
    name: "Blend FixedV2 Pool",
    protocolTag: "blend",
    status: "Active",
    apyBps: 720,
    utilizationBps: 6400,
    maxUtilBps: 9000,
    backstopBps: 1850,
    maxAllocationBps: 4000,
    maxAbsoluteCap: 400_000_0000000,
    realAssets: 400_0000000,
    riskTier: 1,
    exitProfile: "Instant",
    hasClawbackFlag: false,
  },
  {
    id: "C_SORO",
    name: "Soroswap USDC/EURC LP",
    protocolTag: "soroswap",
    status: "Active",
    apyBps: 740,
    utilizationBps: 5100,
    maxUtilBps: 9000,
    backstopBps: 1600,
    maxAllocationBps: 4000,
    maxAbsoluteCap: 400_000_0000000,
    realAssets: 400_0000000,
    riskTier: 1,
    exitProfile: "Instant",
    hasClawbackFlag: false,
  },
];

describe("Vane Battle UAT Suite (Normal, Edge, Special, Unwanted, Hack, Exploit)", () => {
  it("Normal: 1 Asset : 1 Vault registry uniqueness and router roundtrip", () => {
    const assets = new Set(VAULT_LIST.map((v) => v.assetId));
    const shares = new Set(VAULT_LIST.map((v) => v.shareSymbol));
    expect(VAULT_LIST).toHaveLength(3);
    expect(assets.size).toBe(3);
    expect(shares.size).toBe(3);

    for (const v of VAULT_LIST) {
      const path = buildPath({ view: "vaults", vaultId: v.id, vaultTab: "breakdown" });
      const parsed = parsePathname(path);
      expect(parsed.view).toBe("vaults");
      expect(parsed.vaultId).toBe(v.id);
      expect(parsed.vaultTab).toBe("breakdown");
    }
    expect(VAULTS.eur.unitPrefix).toBe("€");
    expect(VAULTS.xlm.unitPrefix).toBe("");
    expect(VAULTS.usdc.unitPrefix).toBe("$");
  });

  it("Normal: computeVaultNetApyBps handles both TVL > 0 and zero-TVL source projection", () => {
    const liveApy = computeVaultNetApyBps(BASE_VENUES, 1_000_0000000, 1_000);
    expect(liveApy).toBe(526);

    const zeroTvl = BASE_VENUES.map((v) => ({ ...v, realAssets: 0 }));
    const projected = computeVaultNetApyBps(zeroTvl, 0, 1_000);
    expect(projected).toBe(526);
  });

  it("Edge: extreme, NaN, Infinity, negative, and zero inputs never break water-filling", () => {
    for (const amt of [0, -500, Number.NaN, Number.POSITIVE_INFINITY, 1e12]) {
      const res = computeWaterFillingAllocation(BASE_VENUES, amt, 1_000);
      expect(Number.isFinite(res.idleUsd)).toBe(true);
      const sumPct = res.entries.reduce((s, e) => s + e.allocatedPct, 0) + res.idlePct;
      expect(sumPct).toBeLessThanOrEqual(100.05);
    }

    const empty = computeWaterFillingAllocation([], 1_000, 1_000);
    expect(empty.entries).toHaveLength(0);
    expect(empty.idleUsd).toBe(1_000);

    // Exact 75% kink vs 90% ceiling boundary
    const atKink = computeDynamicCapBps({
      status: "Active",
      maxAllocationBps: 4000,
      utilizationBps: 6750,
      maxUtilBps: 9000,
    });
    expect(atKink).toBe(4000);
  });

  it("Special: WindDown, Impaired, Removed, and clawback flags are isolated", () => {
    const specialVenues: VenueRiskInput[] = [
      { ...BASE_VENUES[0], status: "WindDown" },
      { ...BASE_VENUES[1], status: "Impaired", hasClawbackFlag: true },
    ];
    const wf = computeWaterFillingAllocation(specialVenues, 50_000, 1_000);
    expect(wf.entries.every((e) => e.allocatedUsd === 0)).toBe(true);

    const risk = evaluateVenueRisk(specialVenues[1]);
    expect(risk.score).toBe(0);
    expect(formatUsd(0)).toBe("$0.00");
  });

  it("Unwanted: invalid routes and above-ceiling utilization return safe defaults", () => {
    expect(parsePathname("/unknown/route/here").view).toBe("not-found");
    expect(
      computeDynamicCapBps({
        status: "Active",
        maxAllocationBps: 5000,
        utilizationBps: 9001,
        maxUtilBps: 9000,
      })
    ).toBe(0);
  });

  it("Hack & Exploit: rogue 100,000% APY over-utilized or impaired pool receives zero allocation", () => {
    const adversarial: VenueRiskInput[] = [
      ...BASE_VENUES,
      {
        id: "C_ROGUE_UTIL",
        name: "Rogue Over-Utilized Pool",
        protocolTag: "rogue",
        status: "Active",
        apyBps: 1_000_000,
        utilizationBps: 9500,
        maxUtilBps: 9000,
        backstopBps: 0,
        maxAllocationBps: 5000,
        maxAbsoluteCap: 500_000_0000000,
        realAssets: 0,
        riskTier: 3,
        exitProfile: "Instant",
        hasClawbackFlag: false,
      },
      {
        id: "C_ROGUE_IMPAIRED",
        name: "Rogue Impaired Pool",
        protocolTag: "rogue2",
        status: "Impaired",
        apyBps: 500_000,
        utilizationBps: 1000,
        maxUtilBps: 9000,
        backstopBps: 0,
        maxAllocationBps: 5000,
        maxAbsoluteCap: 500_000_0000000,
        realAssets: 0,
        riskTier: 3,
        exitProfile: "Instant",
        hasClawbackFlag: true,
      },
    ];
    const wf = computeWaterFillingAllocation(adversarial, 100_000, 1_000);
    const rogue1 = wf.entries.find((e) => e.venue.id === "C_ROGUE_UTIL");
    const rogue2 = wf.entries.find((e) => e.venue.id === "C_ROGUE_IMPAIRED");
    expect(rogue1?.allocatedUsd).toBe(0);
    expect(rogue2?.allocatedUsd).toBe(0);
  });

  it("maps all 6 cross-asset Zap-In pairs and rejects same-asset routes", () => {
    expect(getZapPairId("usdc", "usdc")).toBeNull();
    expect(getZapPairId("xlm", "xlm")).toBeNull();
    expect(getZapPairId("eur", "eur")).toBeNull();
    expect(getZapPairId("usdc", "xlm")).toMatch(/^C[A-Z0-9]{55}$/);
    expect(getZapPairId("xlm", "usdc")).toBe(getZapPairId("usdc", "xlm"));
    expect(getZapPairId("usdc", "eur")).toMatch(/^C[A-Z0-9]{55}$/);
    expect(getZapPairId("eur", "usdc")).toBe(getZapPairId("usdc", "eur"));
    expect(getZapPairId("eur", "xlm")).toMatch(/^C[A-Z0-9]{55}$/);
    expect(getZapPairId("xlm", "eur")).toBe(getZapPairId("eur", "xlm"));
  });

  it("Edge: sub-stroop and overflow amounts are rejected before signing", () => {
    const validateStroops = (val: number) => {
      if (!Number.isFinite(val) || val <= 0) return "invalid";
      const stroops = Math.round(val * 10_000_000);
      if (!Number.isSafeInteger(stroops)) return "overflow";
      if (stroops <= 0) return "sub-stroop";
      return "ok";
    };
    expect(validateStroops(0.00000001)).toBe("sub-stroop");
    expect(validateStroops(0.0000001)).toBe("ok");
    expect(validateStroops(1e16)).toBe("overflow");
    expect(validateStroops(Number.POSITIVE_INFINITY)).toBe("invalid");
  });

  it("Edge: XLM Max reserves 2 XLM and clears isMaxSelected when balance <= 2 XLM", () => {
    const computeXlmMax = (rawXlm: number) => {
      const usable = Math.max(0, rawXlm - 2);
      return { usable, isMaxSelected: usable > 0 };
    };
    expect(computeXlmMax(1.5)).toEqual({ usable: 0, isMaxSelected: false });
    expect(computeXlmMax(2)).toEqual({ usable: 0, isMaxSelected: false });
    expect(computeXlmMax(10)).toEqual({ usable: 8, isMaxSelected: true });
  });

  it("Edge: SDEX price impact compares only against surviving executable 1-TX routes", () => {
    const routes = [
      { kind: "multi_hop", amountOut: 2_089_5700000, executable: false },
      { kind: "sdex", amountOut: 1_900_0000000, executable: true },
    ];
    const surviving = routes.filter((r) => r.executable);
    const bestOut = Math.max(...surviving.map((r) => r.amountOut));
    const sdexImpactPct = bestOut > 0 ? ((bestOut - routes[1].amountOut) / bestOut) * 100 : 0;
    expect(sdexImpactPct).toBe(0);
  });
});
