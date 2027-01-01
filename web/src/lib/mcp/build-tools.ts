import {
  Address,
  Contract,
  nativeToScVal,
  Networks,
  rpc as SorobanRpc,
  StrKey,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { resolveVaultParam, STROOPS } from "../apiHandlers.js";
import { withVaultHeadroom } from "../headroom.js";
import { withRpcRetry } from "../rpcRetry.js";
import { encodeMuxedContractAddress } from "../soroban/muxed.js";
import { readContract } from "../soroban/read.js";
import type { ToolContext } from "./context.js";
import {
  isU64,
  minimumStroops,
  parseSlippageBps,
  requireVaultKey,
  VANE_ZAPPER_ID,
  VAULT_ASSETS,
} from "./params.js";
import { quoteSmartRouteOnChain } from "./quotes.js";

export async function toolBuildDepositXdr({
  args,
  rpcUrl,
  resolvedVault,
  activeRouterId,
}: ToolContext): Promise<unknown> {
  const userAddress = String(args.userAddress || "").trim();
  const amountUsdc = Number(args.amountUsdc);
  if (!StrKey.isValidEd25519PublicKey(userAddress)) {
    throw new Error("userAddress must be a valid Stellar G... public key.");
  }
  if (!Number.isFinite(amountUsdc) || amountUsdc <= 0 || amountUsdc > 1_000_000_000) {
    throw new Error("amountUsdc must be a positive number.");
  }
  const stroops = BigInt(Math.round(amountUsdc * STROOPS));
  const minSharesStroops = minimumStroops(
    args.minSharesOut,
    "minSharesOut",
    await readContract<bigint>(rpcUrl, activeRouterId, "preview_deposit", [
      nativeToScVal(stroops, { type: "i128" }),
    ]),
  );
  const server = new SorobanRpc.Server(rpcUrl);
  const account = await server.getAccount(userAddress);
  const contract = new Contract(activeRouterId);
  const userSc = new Address(userAddress).toScVal();
  const hasMuxed = args.muxedId != null;
  if (hasMuxed && !isU64(args.muxedId)) {
    throw new Error(
      "muxedId must be a whole number from 0 to 18446744073709551615. Send large IDs as a string.",
    );
  }
  const methodName = hasMuxed ? "deposit_muxed" : "deposit_with_partner";
  const opArgs = hasMuxed
    ? [
        userSc,
        new Address(
          encodeMuxedContractAddress(activeRouterId, BigInt(args.muxedId as string | number)),
        ).toScVal(),
        nativeToScVal(stroops, { type: "i128" }),
        nativeToScVal(minSharesStroops, { type: "i128" }),
      ]
    : [
        userSc,
        nativeToScVal(stroops, { type: "i128" }),
        nativeToScVal(minSharesStroops, { type: "i128" }),
        nativeToScVal(0, { type: "u32" }),
      ];

  const built = new TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(methodName, ...opArgs))
    .setTimeout(180)
    .build();
  const prepared = SorobanRpc.assembleTransaction(
    built,
    await withVaultHeadroom(
      server,
      Networks.TESTNET,
      userAddress,
      activeRouterId,
      await withRpcRetry(() => server.simulateTransaction(built)),
    ),
  ).build();
  return {
    networkPassphrase: Networks.TESTNET,
    vaultId: resolvedVault.id,
    shareSymbol: resolvedVault.shareSymbol,
    routerId: activeRouterId,
    method: methodName,
    amount: amountUsdc,
    minSharesOut: Number(minSharesStroops) / STROOPS,
    unsignedXdr: prepared.toXDR(),
  };
}

export async function toolBuildWithdrawXdr({
  args,
  rpcUrl,
  resolvedVault,
  activeRouterId,
}: ToolContext): Promise<unknown> {
  const userAddress = String(args.userAddress || "").trim();
  const shares = Number(args.shares);
  if (!StrKey.isValidEd25519PublicKey(userAddress)) {
    throw new Error("userAddress must be a valid Stellar G... public key.");
  }
  if (!Number.isFinite(shares) || shares <= 0 || shares > 1_000_000_000) {
    throw new Error("shares must be a positive number.");
  }
  const shareStroops = BigInt(Math.round(shares * STROOPS));
  const minAssetsStroops = minimumStroops(
    args.minAssetsOut,
    "minAssetsOut",
    await readContract<bigint>(rpcUrl, activeRouterId, "preview_redeem", [
      nativeToScVal(shareStroops, { type: "i128" }),
    ]),
  );
  const server = new SorobanRpc.Server(rpcUrl);
  const account = await server.getAccount(userAddress);
  const contract = new Contract(activeRouterId);
  const methodName = "withdraw_min";
  const partnerId =
    args.partnerId != null && Number.isFinite(Number(args.partnerId))
      ? Math.max(0, Math.trunc(Number(args.partnerId)))
      : 0;
  const opArgs = [
    new Address(userAddress).toScVal(),
    nativeToScVal(shareStroops, { type: "i128" }),
    nativeToScVal(minAssetsStroops, { type: "i128" }),
    nativeToScVal(partnerId, { type: "u32" }),
  ];

  const built = new TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(methodName, ...opArgs))
    .setTimeout(180)
    .build();
  const prepared = SorobanRpc.assembleTransaction(
    built,
    await withVaultHeadroom(
      server,
      Networks.TESTNET,
      userAddress,
      activeRouterId,
      await withRpcRetry(() => server.simulateTransaction(built)),
    ),
  ).build();
  return {
    networkPassphrase: Networks.TESTNET,
    vaultId: resolvedVault.id,
    shareSymbol: resolvedVault.shareSymbol,
    routerId: activeRouterId,
    method: methodName,
    shares,
    minAssetsOut: Number(minAssetsStroops) / STROOPS,
    unsignedXdr: prepared.toXDR(),
  };
}

export async function toolBuildZapDepositXdr({ args, env, rpcUrl }: ToolContext): Promise<unknown> {
  const userAddress = String(args.userAddress || "").trim();
  const fromVault = requireVaultKey(args.fromAsset, "fromAsset");
  const toVault = requireVaultKey(args.toVault, "toVault");
  const amount = Number(args.amount);
  const slippageBps = parseSlippageBps(args.slippageBps);
  const requestedKind = String(args.routeKind || "best");
  if (!["best", "direct", "multi_hop", "split"].includes(requestedKind)) {
    throw new Error("routeKind must be best, direct, multi_hop or split.");
  }

  if (!StrKey.isValidEd25519PublicKey(userAddress)) {
    throw new Error("userAddress must be a valid Stellar G... public key.");
  }
  if (fromVault === toVault) {
    throw new Error("fromAsset and toVault must be different assets.");
  }
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) {
    throw new Error("amount must be a positive number.");
  }

  const quote = await quoteSmartRouteOnChain(rpcUrl, env, fromVault, toVault, amount, slippageBps);
  const chosenKind = requestedKind === "best" ? quote.bestRoute.kind : requestedKind;
  const slipFactor = 1 - slippageBps / 10_000;
  const toResolved = resolveVaultParam(toVault, env);
  const stroops = BigInt(Math.round(amount * STROOPS));

  let minOut = quote.bestRoute.minSwappedOutStroops;
  let minShares = quote.bestRoute.minSharesOutStroops;
  if (chosenKind === "direct") {
    minOut = Math.max(1, Math.floor(quote.rawComparison.directAmountOut * slipFactor));
    minShares = Math.max(1, Math.floor(quote.rawComparison.directEstimatedShares * slipFactor));
  } else if (chosenKind === "multi_hop") {
    minOut = Math.max(1, Math.floor(quote.rawComparison.multiHopAmountOut * slipFactor));
    minShares = Math.max(1, Math.floor(quote.rawComparison.multiHopEstimatedShares * slipFactor));
  } else if (chosenKind === "split") {
    minOut = Math.max(1, Math.floor(quote.rawComparison.splitAmountOut * slipFactor));
    minShares = Math.max(1, Math.floor(quote.rawComparison.splitEstimatedShares * slipFactor));
  }

  if (minOut <= 1 || minShares <= 1) {
    throw new Error(`The ${chosenKind} route has no usable quote for this amount.`);
  }

  const userSc = new Address(userAddress).toScVal();
  const tokenInSc = new Address(VAULT_ASSETS[fromVault].assetId).toScVal();
  const amtSc = nativeToScVal(stroops, { type: "i128" });
  const targetVaultSc = new Address(toResolved.routerId).toScVal();
  const midTokenSc = new Address(VAULT_ASSETS[quote.topology.midVault].assetId).toScVal();
  const minOutSc = nativeToScVal(BigInt(minOut), { type: "i128" });
  const minSharesSc = nativeToScVal(BigInt(minShares), { type: "i128" });

  let contractMethod = "zap_deposit";
  let opArgs: xdr.ScVal[];
  if (chosenKind === "multi_hop") {
    contractMethod = "zap_deposit_multi_hop";
    opArgs = [
      userSc,
      tokenInSc,
      amtSc,
      targetVaultSc,
      new Address(quote.topology.pairA).toScVal(),
      midTokenSc,
      new Address(quote.topology.pairB).toScVal(),
      minOutSc,
      minSharesSc,
    ];
  } else if (chosenKind === "split") {
    contractMethod = "zap_deposit_split";
    const directBps = Math.max(1, Math.min(9999, quote.rawComparison.splitDirectBps || 5000));
    opArgs = [
      userSc,
      tokenInSc,
      amtSc,
      nativeToScVal(directBps, { type: "u32" }),
      targetVaultSc,
      new Address(quote.topology.directPair).toScVal(),
      new Address(quote.topology.pairA).toScVal(),
      midTokenSc,
      new Address(quote.topology.pairB).toScVal(),
      minOutSc,
      minSharesSc,
    ];
  } else {
    opArgs = [
      userSc,
      tokenInSc,
      amtSc,
      targetVaultSc,
      new Address(quote.topology.directPair).toScVal(),
      minOutSc,
      minSharesSc,
    ];
  }

  const server = new SorobanRpc.Server(rpcUrl);
  const account = await server.getAccount(userAddress);
  const contract = new Contract(VANE_ZAPPER_ID);
  const built = new TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(contractMethod, ...opArgs))
    .setTimeout(180)
    .build();
  const prepared = SorobanRpc.assembleTransaction(
    built,
    await withVaultHeadroom(
      server,
      Networks.TESTNET,
      userAddress,
      toResolved.routerId,
      await withRpcRetry(() => server.simulateTransaction(built)),
    ),
  ).build();

  return {
    networkPassphrase: Networks.TESTNET,
    zapperId: VANE_ZAPPER_ID,
    method: contractMethod,
    routeKind: chosenKind,
    fromAsset: quote.fromAsset,
    toVault: quote.toVault,
    amountIn: amount,
    slippageBps,
    minSwappedOut: minOut / STROOPS,
    minSharesOut: minShares / STROOPS,
    unsignedXdr: prepared.toXDR(),
  };
}
