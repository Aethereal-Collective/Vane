import { Address, nativeToScVal } from "@stellar/stellar-sdk";
import { resolveVaultParam, STROOPS } from "../apiHandlers.js";
import { readContract } from "../soroban/read.js";
import { getZapTopology, VANE_ZAPPER_ID, VAULT_ASSETS, type VaultKey } from "./params.js";

export async function fetchLiveFxSummary(): Promise<{
  base: string;
  count: number;
  rates: Record<string, number>;
}> {
  const res = await fetch("https://open.er-api.com/v6/latest/USD");
  if (!res.ok) throw new Error(`FX API HTTP ${res.status}`);
  const json = (await res.json()) as { result?: string; rates?: Record<string, number> };
  const rates = json.rates ?? { USD: 1 };
  return {
    base: "USD",
    count: Object.keys(rates).length,
    rates,
  };
}

const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";

const CLASSIC_ASSETS: Record<VaultKey, string> = {
  usdc: "USDC:GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56",
  xlm: "native",
  eur: "EURC:GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO",
};

/** The route the app also offers: swap on the Stellar order book, then deposit. Null when Horizon has no path. */
export async function quoteOrderBook(
  rpcUrl: string,
  routerId: string,
  fromVault: VaultKey,
  toVault: VaultKey,
  amount: number,
) {
  const [code, issuer] = CLASSIC_ASSETS[fromVault].split(":");
  const bestOut = async (sourceAmount: number): Promise<number> => {
    const params = new URLSearchParams({
      source_amount: sourceAmount.toFixed(7),
      destination_assets: CLASSIC_ASSETS[toVault],
      source_asset_type: issuer ? "credit_alphanum4" : "native",
      ...(issuer ? { source_asset_code: code, source_asset_issuer: issuer } : {}),
    });
    const res = await fetch(`${HORIZON_TESTNET}/paths/strict-send?${params}`, {
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return 0;
    const json = (await res.json()) as {
      _embedded?: { records?: Array<{ destination_amount?: string }> };
    };
    return Math.max(
      0,
      ...(json._embedded?.records ?? []).map((x) => Number(x.destination_amount) || 0),
    );
  };
  try {
    // A hundredth of the trade shows the price before the trade moves it.
    const probe = Math.min(amount, Math.max(0.1, amount / 100));
    const [amountOut, probeOut] = await Promise.all([
      bestOut(amount),
      bestOut(probe).catch(() => 0),
    ]);
    if (amountOut <= 0) return null;
    const shares = await readContract<bigint>(rpcUrl, routerId, "preview_deposit", [
      nativeToScVal(BigInt(Math.round(amountOut * STROOPS)), { type: "i128" }),
    ]);
    return {
      kind: "sdex" as const,
      transactions: 2,
      amountOut,
      estimatedShares: Number(shares) / STROOPS,
      priceImpactPct:
        probeOut > 0
          ? Math.max(0, Math.round((1 - amountOut / amount / (probeOut / probe)) * 10_000) / 100)
          : null,
    };
  } catch {
    return null;
  }
}

export async function quoteSmartRouteOnChain(
  rpcUrl: string,
  env: Record<string, string | undefined>,
  fromVault: VaultKey,
  toVault: VaultKey,
  amount: number,
  slippageBps: number,
) {
  const topo = getZapTopology(fromVault, toVault);
  if (!topo) {
    throw new Error("fromAsset and toVault must be different assets.");
  }
  const toResolved = resolveVaultParam(toVault, env);
  const stroops = BigInt(Math.round(amount * STROOPS));
  const raw = await readContract<Record<string, unknown>>(
    rpcUrl,
    VANE_ZAPPER_ID,
    "quote_best_route",
    [
      new Address(VAULT_ASSETS[fromVault].assetId).toScVal(),
      nativeToScVal(stroops, { type: "i128" }),
      new Address(toResolved.routerId).toScVal(),
      new Address(topo.directPair).toScVal(),
      new Address(topo.pairA).toScVal(),
      new Address(VAULT_ASSETS[topo.midVault].assetId).toScVal(),
      new Address(topo.pairB).toScVal(),
    ],
  );

  const slipFactor = 1 - slippageBps / 10_000;
  const bestKindNum = Number(raw.best_kind ?? 0);
  const bestKind = bestKindNum === 1 ? "multi_hop" : bestKindNum === 2 ? "split" : "direct";
  const bestAmountOut = Number(raw.best_amount_out ?? 0);
  const bestEstimatedShares = Number(raw.best_estimated_shares ?? 0);

  return {
    zapperId: VANE_ZAPPER_ID,
    fromAsset: VAULT_ASSETS[fromVault].assetSymbol,
    toVault: toResolved.shareSymbol,
    amountIn: amount,
    slippageBps,
    bestRoute: {
      kind: bestKind,
      directBps: Number(raw.best_direct_bps ?? 10_000),
      amountOut: bestAmountOut / STROOPS,
      estimatedShares: bestEstimatedShares / STROOPS,
      priceImpactPct: Number(raw.best_price_impact_bps ?? 0) / 100,
      minSwappedOutStroops: Math.max(1, Math.floor(bestAmountOut * slipFactor)),
      minSharesOutStroops: Math.max(1, Math.floor(bestEstimatedShares * slipFactor)),
    },
    candidates: {
      direct: {
        amountOut: Number(raw.direct_amount_out ?? 0) / STROOPS,
        estimatedShares: Number(raw.direct_estimated_shares ?? 0) / STROOPS,
        priceImpactPct: Number(raw.direct_price_impact_bps ?? 0) / 100,
      },
      multiHop: {
        midAsset: VAULT_ASSETS[topo.midVault].assetSymbol,
        amountOut: Number(raw.multi_hop_amount_out ?? 0) / STROOPS,
        estimatedShares: Number(raw.multi_hop_estimated_shares ?? 0) / STROOPS,
        priceImpactPct: Number(raw.multi_hop_price_impact_bps ?? 0) / 100,
      },
      split: {
        directBps: Number(raw.split_direct_bps ?? 0),
        amountOut: Number(raw.split_amount_out ?? 0) / STROOPS,
        estimatedShares: Number(raw.split_estimated_shares ?? 0) / STROOPS,
        priceImpactPct: Number(raw.split_price_impact_bps ?? 0) / 100,
      },
    },
    topology: topo,
    rawComparison: {
      directAmountOut: Number(raw.direct_amount_out ?? 0),
      directEstimatedShares: Number(raw.direct_estimated_shares ?? 0),
      multiHopAmountOut: Number(raw.multi_hop_amount_out ?? 0),
      multiHopEstimatedShares: Number(raw.multi_hop_estimated_shares ?? 0),
      splitAmountOut: Number(raw.split_amount_out ?? 0),
      splitEstimatedShares: Number(raw.split_estimated_shares ?? 0),
      splitDirectBps: Number(raw.split_direct_bps ?? 0),
    },
  };
}
