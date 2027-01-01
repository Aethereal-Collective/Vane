import {
  Account,
  Address,
  Contract,
  nativeToScVal,
  StrKey,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import {
  NETWORK_CONFIG,
  type NetworkMode,
  VANE_ZAPPER_ID,
  type VaultId,
  VAULTS,
} from "../config.js";
import {
  getRouteTopology,
  rankSmartRoutes,
  type SdexBenchmarkQuote,
  sdexImpactBps,
  type SdexPathHop,
  type SmartRouteBundle,
} from "../smartRouter.js";
import { simulateRead } from "./rpc.js";

export const CLASSIC_ASSETS_TESTNET: Record<
  VaultId,
  { type: string; code?: string; issuer?: string }
> = {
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
  amountStroops: number,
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
  const probeStroops = Math.min(
    amountStroops,
    Math.max(1_000_000, Math.floor(amountStroops / 100)),
  );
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
          Math.max(
            0,
            ...(j?._embedded?.records ?? []).map((x) => Number(x.destination_amount ?? 0)),
          ),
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
      ...(bestRec.path ?? []).map((p) =>
        p.asset_type === "native" ? "XLM" : p.asset_code || "Asset",
      ),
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
  hasSufficientBalance = false,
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
  hasSufficientBalance = false,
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
              hasSufficientBalance,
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
              hasSufficientBalance,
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
              hasSufficientBalance,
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
      sdexWithShares,
    );
  } catch {
    return null;
  }
}
