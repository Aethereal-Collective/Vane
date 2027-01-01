import { Address, nativeToScVal, StrKey, xdr } from "@stellar/stellar-sdk";
import {
  fetchLiveOnChainExposure,
  fetchLiveSafetyAlerts,
  fetchLiveVaultHistory,
  handleRiskGraphRequest,
  REFLECTOR_ORACLE_ID,
  resolveVaultParam,
  STROOPS,
} from "../apiHandlers.js";
import { readContract } from "../soroban/read.js";
import type { ToolContext } from "./context.js";
import { parseSlippageBps, requireVaultKey, VAULT_ASSETS } from "./params.js";
import { fetchLiveFxSummary, quoteOrderBook, quoteSmartRouteOnChain } from "./quotes.js";

export async function toolListVaults({ env }: ToolContext): Promise<unknown> {
  const vaults = await Promise.all(
    (["usdc", "xlm", "eur"] as const).map(async (v) => {
      const out = await fetchLiveOnChainExposure(env, v);
      return out.status === 200 ? out.body : { vaultId: v, error: out.body };
    }),
  );
  return { network: "testnet", vaults };
}

export async function toolGetVaultExposure({ env, vaultParam }: ToolContext): Promise<unknown> {
  const out = await fetchLiveOnChainExposure(env, vaultParam);
  if (out.status !== 200) throw new Error(JSON.stringify(out.body));
  return out.body;
}

export async function toolGetUserPosition({
  args,
  rpcUrl,
  resolvedVault,
  activeRouterId,
}: ToolContext): Promise<unknown> {
  const userAddress = String(args.userAddress || "").trim();
  if (!StrKey.isValidEd25519PublicKey(userAddress)) {
    throw new Error("userAddress must be a valid Stellar G... public key.");
  }
  const vKey = resolvedVault.id;
  const userSc = new Address(userAddress).toScVal();
  const [posRaw, sacBalRaw] = await Promise.all([
    readContract<Record<string, unknown>>(rpcUrl, activeRouterId, "get_user_position", [userSc]),
    readContract<bigint>(rpcUrl, VAULT_ASSETS[vKey].assetId, "balance", [userSc]).catch(() => 0n),
  ]);
  return {
    vaultId: resolvedVault.id,
    shareSymbol: resolvedVault.shareSymbol,
    assetSymbol: resolvedVault.assetSymbol,
    userAddress,
    shares: Number(posRaw.shares ?? 0) / STROOPS,
    pendingRedeemShares: Number(posRaw.pending_redeem_shares ?? 0) / STROOPS,
    costBasisAssets: Number(posRaw.cost_basis_assets ?? 0) / STROOPS,
    currentValueAssets: Number(posRaw.current_value_assets ?? 0) / STROOPS,
    unrealizedPnlAssets: Number(posRaw.unrealized_pnl_assets ?? 0) / STROOPS,
    walletAssetBalance: Number(sacBalRaw) / STROOPS,
  };
}

export async function toolGetSafetyAlerts({ env, vaultParam }: ToolContext): Promise<unknown> {
  const out = await fetchLiveSafetyAlerts(env, vaultParam);
  if (out.status !== 200) throw new Error(JSON.stringify(out.body));
  return out.body;
}

export async function toolGetRiskGraph({ args, env, vaultParam }: ToolContext): Promise<unknown> {
  const paymentTxHash = args.paymentTxHash ? String(args.paymentTxHash).trim() : undefined;
  const x402Res = await handleRiskGraphRequest(paymentTxHash, env, {}, vaultParam);
  if (x402Res.status !== 200) {
    throw new Error(JSON.stringify(x402Res.body, null, 2));
  }
  return x402Res.body;
}

export async function toolGetVaultHistory({
  args,
  env,
  vaultParam,
}: ToolContext): Promise<unknown> {
  const range = String(args.range || "30D").toUpperCase();
  const days = range === "7D" ? 7 : range === "90D" ? 90 : range === "ALL" ? 365 : 30;
  const out = await fetchLiveVaultHistory(env, days, vaultParam);
  if (out.status !== 200) throw new Error(JSON.stringify(out.body));
  return out.body;
}

export async function toolPreviewDeposit({
  args,
  env,
  rpcUrl,
  vaultParam,
  resolvedVault,
  activeRouterId,
}: ToolContext): Promise<unknown> {
  const amountUsdc = Number(args.amountUsdc);
  if (!Number.isFinite(amountUsdc) || amountUsdc <= 0 || amountUsdc > 1_000_000_000) {
    throw new Error("amountUsdc must be a positive number.");
  }
  const stroops = BigInt(Math.round(amountUsdc * STROOPS));
  const [rawShares, exposure] = await Promise.all([
    readContract<bigint>(rpcUrl, activeRouterId, "preview_deposit", [
      nativeToScVal(stroops, { type: "i128" }),
    ]),
    fetchLiveOnChainExposure(env, vaultParam),
  ]);
  const sharesOut = Number(rawShares) / STROOPS;
  return {
    vaultId: resolvedVault.id,
    shareSymbol: resolvedVault.shareSymbol,
    routerId: activeRouterId,
    amount: amountUsdc,
    sharesOut,
    exchangeRate: sharesOut > 0 ? amountUsdc / sharesOut : 1,
    activeAdapters:
      exposure.status === 200
        ? ((exposure.body as { exposures?: unknown[] }).exposures?.length ?? 0)
        : null,
  };
}

export async function toolPreviewWithdraw({
  args,
  rpcUrl,
  resolvedVault,
  activeRouterId,
}: ToolContext): Promise<unknown> {
  const shares = Number(args.shares);
  if (!Number.isFinite(shares) || shares <= 0 || shares > 1_000_000_000) {
    throw new Error("shares must be a positive number.");
  }
  const stroops = BigInt(Math.round(shares * STROOPS));
  const [rawAssets, state] = await Promise.all([
    readContract<bigint>(rpcUrl, activeRouterId, "preview_redeem", [
      nativeToScVal(stroops, { type: "i128" }),
    ]),
    readContract<{ idle_assets?: bigint }>(rpcUrl, activeRouterId, "get_vault_state"),
  ]);
  const assetsOut = Number(rawAssets) / STROOPS;
  const idleAssets = Number(state.idle_assets ?? 0) / STROOPS;
  return {
    vaultId: resolvedVault.id,
    shareSymbol: resolvedVault.shareSymbol,
    assetSymbol: resolvedVault.assetSymbol,
    sharesIn: shares,
    assetsOut,
    idleBufferAssets: idleAssets,
    instantFromIdleBuffer: assetsOut <= idleAssets,
  };
}

export async function toolQuoteSmartRoute({ args, env, rpcUrl }: ToolContext): Promise<unknown> {
  const fromVault = requireVaultKey(args.fromAsset, "fromAsset");
  const toVault = requireVaultKey(args.toVault, "toVault");
  const amount = Number(args.amount);
  const slippageBps = parseSlippageBps(args.slippageBps);
  if (fromVault === toVault) {
    throw new Error("fromAsset and toVault must be different assets.");
  }
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) {
    throw new Error("amount must be a positive number.");
  }
  const [quote, orderBook] = await Promise.all([
    quoteSmartRouteOnChain(rpcUrl, env, fromVault, toVault, amount, slippageBps),
    quoteOrderBook(rpcUrl, resolveVaultParam(toVault, env).routerId, fromVault, toVault, amount),
  ]);
  return {
    zapperId: quote.zapperId,
    fromAsset: quote.fromAsset,
    toVault: quote.toVault,
    amountIn: quote.amountIn,
    slippageBps: quote.slippageBps,
    bestRoute:
      orderBook && orderBook.estimatedShares > quote.bestRoute.estimatedShares
        ? orderBook
        : { ...quote.bestRoute, transactions: 1 },
    candidates: { ...quote.candidates, orderBook },
  };
}

export async function toolGetFxRates({ args }: ToolContext): Promise<unknown> {
  const fx = await fetchLiveFxSummary();
  const toCurrency =
    typeof args.toCurrency === "string" && args.toCurrency.trim()
      ? args.toCurrency.trim().toUpperCase()
      : null;
  const amountUsd = args.amountUsd != null ? Number(args.amountUsd) : null;
  if (toCurrency) {
    const rate = fx.rates[toCurrency];
    if (!rate) {
      throw new Error(`Unsupported currency code: ${toCurrency}`);
    }
    return {
      base: fx.base,
      toCurrency,
      rate,
      convertedAmount: amountUsd != null && Number.isFinite(amountUsd) ? amountUsd * rate : null,
    };
  } else {
    return fx;
  }
}

export async function toolGetProtocol30Status({
  env,
  rpcUrl,
  routerId,
}: ToolContext): Promise<unknown> {
  const makeOtherAsset = (sym: string) =>
    xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(sym)]);
  const [
    timelockSeconds,
    pqNonce,
    muxed1042Vol,
    oracleDec,
    oracleUsdc,
    oracleXlm,
    oracleEurc,
    onChainOracle,
    alertsOut,
  ] = await Promise.all([
    readContract<bigint | number>(rpcUrl, routerId, "timelock_seconds"),
    readContract<bigint | number>(rpcUrl, routerId, "guardian_pq_nonce"),
    readContract<bigint | number>(rpcUrl, routerId, "muxed_volume", [
      nativeToScVal(1042, { type: "u64" }),
    ]),
    readContract<number>(rpcUrl, REFLECTOR_ORACLE_ID, "decimals"),
    readContract<{ price: bigint; timestamp: bigint }>(rpcUrl, REFLECTOR_ORACLE_ID, "lastprice", [
      makeOtherAsset("USDC"),
    ]),
    readContract<{ price: bigint; timestamp: bigint } | null>(
      rpcUrl,
      REFLECTOR_ORACLE_ID,
      "lastprice",
      [makeOtherAsset("XLM")],
    ).catch(() => null),
    readContract<{ price: bigint; timestamp: bigint } | null>(
      rpcUrl,
      REFLECTOR_ORACLE_ID,
      "lastprice",
      [makeOtherAsset("EURC")],
    ).catch(() => null),
    readContract<{
      spot_price_1e7: bigint;
      twap_price_1e7: bigint;
      timestamp: bigint;
      healthy: boolean;
    }>(rpcUrl, routerId, "check_oracle_health").catch(() => null),
    fetchLiveSafetyAlerts(env).catch(() => null),
  ]);
  const oracleScale = 10 ** Number(oracleDec);
  return {
    routerId,
    network: "testnet",
    timelockSeconds: Number(timelockSeconds),
    cap87PqGuardianNonce: Number(pqNonce),
    cap84Muxed1042Volume: Number(muxed1042Vol) / STROOPS,
    assetSymbol: "XLM",
    onChainOracleGuard: onChainOracle
      ? {
          healthy: Boolean(onChainOracle.healthy),
          spotPriceUsd: Number(onChainOracle.spot_price_1e7) / 1e7,
          twapPriceUsd: Number(onChainOracle.twap_price_1e7) / 1e7,
        }
      : null,
    contractTtlMinDays:
      alertsOut && alertsOut.status === 200
        ? (alertsOut.body.ttlHealth?.minRemainingDays ?? null)
        : null,
    reflectorOracle: {
      contractId: REFLECTOR_ORACLE_ID,
      usdcPriceUsd: Number(oracleUsdc.price) / oracleScale,
      xlmPriceUsd: oracleXlm ? Number(oracleXlm.price) / oracleScale : null,
      eurcPriceUsd: oracleEurc ? Number(oracleEurc.price) / oracleScale : null,
      timestamp: Number(oracleUsdc.timestamp),
    },
  };
}
