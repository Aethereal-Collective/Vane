import { xdr } from "@stellar/stellar-sdk";
import { SOROSWAP_ZAP_PAIRS, VAULTS, type VaultId } from "./config";

export type ZapRouteKind = "direct" | "multi_hop" | "split" | "sdex";
export type ImpactSeverity = "low" | "moderate" | "high" | "critical";

export interface SdexPathHop {
  assetType: string;
  assetCode?: string;
  assetIssuer?: string;
}

export interface RouteTopology {
  fromVaultId: VaultId;
  toVaultId: VaultId;
  midVaultId: VaultId;
  directPair: string;
  pairA: string;
  pairB: string;
}

export interface OnChainBestRouteComparison {
  bestKind: number;
  bestDirectBps: number;
  bestAmountOut: number;
  bestEstimatedShares: number;
  bestPriceImpactBps: number;
  directAmountOut: number;
  directEstimatedShares: number;
  directPriceImpactBps: number;
  multiHopAmountOut: number;
  multiHopEstimatedShares: number;
  multiHopPriceImpactBps: number;
  splitAmountOut: number;
  splitEstimatedShares: number;
  splitDirectBps: number;
  splitPriceImpactBps: number;
}

export interface SdexBenchmarkQuote {
  amountOutStroops: number;
  pathLabels: string[];
  pathAssets?: SdexPathHop[];
  estimatedShares?: number;
  priceImpactBps?: number;
}

export interface SmartRouteCandidate {
  id: string;
  kind: ZapRouteKind;
  label: string;
  pathLabel: string;
  hops: number;
  directBps: number;
  amountOut: number;
  estimatedShares: number;
  priceImpactBps: number;
  priceImpactPct: number;
  impactUnknown?: boolean;
  impactSeverity: ImpactSeverity;
  minSwappedOut: number;
  minSharesOut: number;
  tags: Array<"Best Return" | "Lowest Impact" | "1-Hop" | "2-Hop" | "Split" | "Native SDEX" | "2-TX">;
  isBestReturn: boolean;
  isLowestImpact: boolean;
  sdexPathAssets?: SdexPathHop[];
}

export interface SmartRouteBundle {
  routes: SmartRouteCandidate[];
  bestRoute: SmartRouteCandidate;
  savingsVsRunnerUpPct: number;
  sdexBenchmark?: SdexBenchmarkQuote | null;
}

const ALL_VAULT_IDS: VaultId[] = ["usdc", "xlm", "eur"];

export function getRouteTopology(fromVaultId: VaultId, toVaultId: VaultId): RouteTopology | null {
  if (fromVaultId === toVaultId) return null;
  const midVaultId = ALL_VAULT_IDS.find((id) => id !== fromVaultId && id !== toVaultId);
  if (!midVaultId) return null;
  const directPair = SOROSWAP_ZAP_PAIRS[`${fromVaultId}-${toVaultId}`];
  const pairA = SOROSWAP_ZAP_PAIRS[`${fromVaultId}-${midVaultId}`];
  const pairB = SOROSWAP_ZAP_PAIRS[`${midVaultId}-${toVaultId}`];
  if (!directPair || !pairA || !pairB) return null;
  return {
    fromVaultId,
    toVaultId,
    midVaultId,
    directPair,
    pairA,
    pairB,
  };
}

export function classifyImpactSeverity(priceImpactBps: number): ImpactSeverity {
  if (priceImpactBps >= 1_500) return "critical";
  if (priceImpactBps >= 300) return "high";
  if (priceImpactBps >= 100) return "moderate";
  return "low";
}

export function rankSmartRoutes(
  cmp: OnChainBestRouteComparison,
  topology: RouteTopology,
  slippageBps: number,
  sdexBenchmark?: SdexBenchmarkQuote | null
): SmartRouteBundle | null {
  const fromSym = VAULTS[topology.fromVaultId].assetSymbol;
  const midSym = VAULTS[topology.midVaultId].assetSymbol;
  const toSym = VAULTS[topology.toVaultId].assetSymbol;
  const slipFactor = Math.max(0.01, 1 - slippageBps / 10_000);

  const candidates: SmartRouteCandidate[] = [];

  if (cmp.directAmountOut > 0) {
    candidates.push({
      id: "direct",
      kind: "direct",
      label: "Direct Pool",
      pathLabel: `${fromSym} -> ${toSym}`,
      hops: 1,
      directBps: 10_000,
      amountOut: cmp.directAmountOut,
      estimatedShares: cmp.directEstimatedShares,
      priceImpactBps: cmp.directPriceImpactBps,
      priceImpactPct: cmp.directPriceImpactBps / 100,
      impactSeverity: classifyImpactSeverity(cmp.directPriceImpactBps),
      minSwappedOut: Math.max(1, Math.floor(cmp.directAmountOut * slipFactor)),
      minSharesOut: Math.max(1, Math.floor(cmp.directEstimatedShares * slipFactor)),
      tags: ["1-Hop"],
      isBestReturn: false,
      isLowestImpact: false,
    });
  }

  if (cmp.multiHopAmountOut > 0) {
    candidates.push({
      id: "multi_hop",
      kind: "multi_hop",
      label: `2-Hop via ${midSym}`,
      pathLabel: `${fromSym} -> ${midSym} -> ${toSym}`,
      hops: 2,
      directBps: 0,
      amountOut: cmp.multiHopAmountOut,
      estimatedShares: cmp.multiHopEstimatedShares,
      priceImpactBps: cmp.multiHopPriceImpactBps,
      priceImpactPct: cmp.multiHopPriceImpactBps / 100,
      impactSeverity: classifyImpactSeverity(cmp.multiHopPriceImpactBps),
      minSwappedOut: Math.max(1, Math.floor(cmp.multiHopAmountOut * slipFactor)),
      minSharesOut: Math.max(1, Math.floor(cmp.multiHopEstimatedShares * slipFactor)),
      tags: ["2-Hop"],
      isBestReturn: false,
      isLowestImpact: false,
    });
  }

  if (cmp.splitAmountOut > 0 && cmp.splitDirectBps > 0 && cmp.splitDirectBps < 10_000) {
    const directPct = Math.round(cmp.splitDirectBps / 100);
    const hopPct = 100 - directPct;
    candidates.push({
      id: `split-${cmp.splitDirectBps}`,
      kind: "split",
      label: `Split ${directPct}/${hopPct}`,
      pathLabel: `${directPct}% Direct + ${hopPct}% via ${midSym}`,
      hops: 2,
      directBps: cmp.splitDirectBps,
      amountOut: cmp.splitAmountOut,
      estimatedShares: cmp.splitEstimatedShares,
      priceImpactBps: cmp.splitPriceImpactBps,
      priceImpactPct: cmp.splitPriceImpactBps / 100,
      impactSeverity: classifyImpactSeverity(cmp.splitPriceImpactBps),
      minSwappedOut: Math.max(1, Math.floor(cmp.splitAmountOut * slipFactor)),
      minSharesOut: Math.max(1, Math.floor(cmp.splitEstimatedShares * slipFactor)),
      tags: ["Split"],
      isBestReturn: false,
      isLowestImpact: false,
    });
  }

  if (sdexBenchmark && sdexBenchmark.amountOutStroops > 0) {
    const sdexShares =
      sdexBenchmark.estimatedShares && sdexBenchmark.estimatedShares > 0
        ? sdexBenchmark.estimatedShares
        : cmp.bestAmountOut > 0 && cmp.bestEstimatedShares > 0
          ? Math.floor((sdexBenchmark.amountOutStroops * cmp.bestEstimatedShares) / cmp.bestAmountOut)
          : sdexBenchmark.amountOutStroops;
    const sdexImpactBps =
      sdexBenchmark.priceImpactBps != null
        ? sdexBenchmark.priceImpactBps
        : cmp.bestAmountOut > 0
          ? sdexBenchmark.amountOutStroops >= cmp.bestAmountOut
            ? Math.max(10, Math.min(cmp.bestPriceImpactBps, 50))
            : Math.min(
                9999,
                Math.round(((cmp.bestAmountOut - sdexBenchmark.amountOutStroops) / cmp.bestAmountOut) * 10_000) +
                  cmp.bestPriceImpactBps
              )
          : null;
    candidates.push({
      id: "sdex",
      kind: "sdex",
      label: "Stellar SDEX Orderbook",
      pathLabel: sdexBenchmark.pathLabels.join(" -> "),
      hops: Math.max(1, sdexBenchmark.pathLabels.length - 1),
      directBps: 0,
      amountOut: sdexBenchmark.amountOutStroops,
      estimatedShares: sdexShares,
      // Nothing to compare with: rank it last on impact and make the user confirm.
      priceImpactBps: sdexImpactBps ?? 10_000,
      priceImpactPct: (sdexImpactBps ?? 10_000) / 100,
      impactUnknown: sdexImpactBps === null,
      impactSeverity: sdexImpactBps === null ? "critical" : classifyImpactSeverity(sdexImpactBps),
      minSwappedOut: Math.max(1, Math.floor(sdexBenchmark.amountOutStroops * slipFactor)),
      minSharesOut: Math.max(1, Math.floor(sdexShares * slipFactor)),
      tags: ["Native SDEX", "2-TX"],
      isBestReturn: false,
      isLowestImpact: false,
      sdexPathAssets: sdexBenchmark.pathAssets ?? [],
    });
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => b.amountOut - a.amountOut || a.priceImpactBps - b.priceImpactBps);
  const best = candidates[0];
  best.isBestReturn = true;
  best.tags = ["Best Return", ...best.tags];

  let lowestImpactCandidate = candidates[0];
  for (const c of candidates) {
    if (c.priceImpactBps < lowestImpactCandidate.priceImpactBps) {
      lowestImpactCandidate = c;
    }
  }
  lowestImpactCandidate.isLowestImpact = true;
  if (lowestImpactCandidate.id !== best.id) {
    lowestImpactCandidate.tags = ["Lowest Impact", ...lowestImpactCandidate.tags];
  }

  const runnerUp = candidates[1];
  const savingsVsRunnerUpPct =
    runnerUp && runnerUp.amountOut > 0
      ? ((best.amountOut - runnerUp.amountOut) / runnerUp.amountOut) * 100
      : 0;

  return {
    routes: candidates,
    bestRoute: best,
    savingsVsRunnerUpPct,
    sdexBenchmark: sdexBenchmark ?? null,
  };
}

/** What the last operation of a swap transaction paid out, in stroops, or null when it cannot be read. */
export function swapPayout(resultXdr?: string): number | null {
  if (!resultXdr) return null;
  try {
    const parsed = JSON.parse(JSON.stringify(xdr.TransactionResult.fromXDR(resultXdr, "base64"))) as {
      result?: {
        tx_success?: Array<{
          op_inner?: { path_payment_strict_send?: { success?: { last?: { amount?: string } } } };
        }>;
      };
    };
    const paid = Number(
      parsed.result?.tx_success?.at(-1)?.op_inner?.path_payment_strict_send?.success?.last?.amount
    );
    return Number.isSafeInteger(paid) && paid > 0 ? paid : null;
  } catch {
    return null;
  }
}
