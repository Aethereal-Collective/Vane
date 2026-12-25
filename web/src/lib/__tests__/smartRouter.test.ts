import { describe, expect, it } from "vitest";
import {
  classifyImpactSeverity,
  getRouteTopology,
  rankSmartRoutes,
} from "../smartRouter";

describe("Vane Smart Route Aggregator", () => {
  it("resolves 2-hop topology for all 6 cross-asset vault pairs and rejects same-asset", () => {
    expect(getRouteTopology("usdc", "usdc")).toBeNull();
    const pairs: Array<["usdc" | "xlm" | "eur", "usdc" | "xlm" | "eur", "usdc" | "xlm" | "eur"]> = [
      ["usdc", "xlm", "eur"],
      ["xlm", "usdc", "eur"],
      ["usdc", "eur", "xlm"],
      ["eur", "usdc", "xlm"],
      ["xlm", "eur", "usdc"],
      ["eur", "xlm", "usdc"],
    ];
    for (const [from, to, expectedMid] of pairs) {
      const topo = getRouteTopology(from, to);
      expect(topo).not.toBeNull();
      expect(topo?.midVaultId).toBe(expectedMid);
      expect(topo?.directPair).toBeTruthy();
      expect(topo?.pairA).toBeTruthy();
      expect(topo?.pairB).toBeTruthy();
    }
  });

  it("classifies price impact severity across price impact safety thresholds", () => {
    expect(classifyImpactSeverity(30)).toBe("low");
    expect(classifyImpactSeverity(150)).toBe("moderate");
    expect(classifyImpactSeverity(500)).toBe("high");
    expect(classifyImpactSeverity(1800)).toBe("critical");
  });

  it("ranks Multi-Hop above thin Direct pool, computes savings, and tags Lowest Impact", () => {
    const topo = getRouteTopology("xlm", "eur")!;
    const bundle = rankSmartRoutes(
      {
        bestKind: 1,
        bestDirectBps: 0,
        bestAmountOut: 272_399,
        bestEstimatedShares: 352_110,
        bestPriceImpactBps: 130,
        directAmountOut: 69_649,
        directEstimatedShares: 90_030,
        directPriceImpactBps: 163,
        multiHopAmountOut: 272_399,
        multiHopEstimatedShares: 352_110,
        multiHopPriceImpactBps: 130,
        splitAmountOut: 232_311,
        splitEstimatedShares: 300_291,
        splitDirectBps: 2_000,
        splitPriceImpactBps: 113,
      },
      topo,
      50,
      { amountOutStroops: 100, pathLabels: ["XLM", "USDC", "EUR"] }
    );

    expect(bundle).not.toBeNull();
    expect(bundle!.routes).toHaveLength(4);
    expect(bundle!.bestRoute.kind).toBe("multi_hop");
    expect(bundle!.bestRoute.isBestReturn).toBe(true);
    expect(bundle!.bestRoute.tags).toContain("Best Return");
    expect(bundle!.savingsVsRunnerUpPct).toBeCloseTo(((272_399 - 232_311) / 232_311) * 100, 3);

    const lowestImpact = bundle!.routes.find((r) => r.isLowestImpact);
    expect(lowestImpact?.kind).toBe("split");
    expect(lowestImpact?.tags).toContain("Lowest Impact");

    // 0.5% slippage (50 bps)
    expect(bundle!.bestRoute.minSwappedOut).toBe(Math.floor(272_399 * 0.995));
    expect(bundle!.bestRoute.minSharesOut).toBe(Math.floor(352_110 * 0.995));
    expect(bundle!.sdexBenchmark?.amountOutStroops).toBe(100);
  });

  it("promotes Native SDEX Orderbook to #1 Best Return when Horizon orderbook beats AMM pools", () => {
    const topo = getRouteTopology("usdc", "xlm")!;
    const bundle = rankSmartRoutes(
      {
        bestKind: 1,
        bestDirectBps: 0,
        bestAmountOut: 760_000_000,
        bestEstimatedShares: 680_000_000,
        bestPriceImpactBps: 180,
        directAmountOut: 220_000_000,
        directEstimatedShares: 200_000_000,
        directPriceImpactBps: 350,
        multiHopAmountOut: 760_000_000,
        multiHopEstimatedShares: 680_000_000,
        multiHopPriceImpactBps: 180,
        splitAmountOut: 670_000_000,
        splitEstimatedShares: 600_000_000,
        splitDirectBps: 2_000,
        splitPriceImpactBps: 160,
      },
      topo,
      50,
      {
        amountOutStroops: 845_000_000,
        pathLabels: ["USDC", "XLM"],
        pathAssets: [{ assetType: "native" }],
      }
    );

    expect(bundle).not.toBeNull();
    expect(bundle!.bestRoute.kind).toBe("sdex");
    expect(bundle!.bestRoute.label).toBe("Stellar SDEX Orderbook");
    expect(bundle!.bestRoute.tags).toContain("Best Return");
    expect(bundle!.bestRoute.tags).toContain("Native SDEX");
    expect(bundle!.bestRoute.tags).toContain("2-TX");
    expect(bundle!.bestRoute.sdexPathAssets).toEqual([{ assetType: "native" }]);
    expect(bundle!.bestRoute.minSwappedOut).toBe(Math.floor(845_000_000 * 0.995));
  });
});
