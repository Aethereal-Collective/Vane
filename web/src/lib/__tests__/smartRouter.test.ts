import { describe, expect, it } from "vitest";
import {
  classifyImpactSeverity,
  getRouteTopology,
  rankSmartRoutes,
} from "../smartRouter";

describe("Smart Route Aggregator (Jumper / LI.FI style)", () => {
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

  it("classifies price impact severity across LI.FI safety thresholds", () => {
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
    expect(bundle!.routes).toHaveLength(3);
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
});
