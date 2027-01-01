import {
  Account,
  Address,
  Asset,
  nativeToScVal,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { NETWORK_CONFIG, VANE_ZAPPER_ID, type VaultId, VAULTS } from "../config.js";
import { type SdexPathHop, swapPayout } from "../smartRouter.js";
import { ensureWalletAccess, signTransactionXdr } from "../wallet.js";
import { fetchSacBalance } from "./balances.js";
import { submitContractCall, TX_VALID_SECONDS, UNCONFIRMED } from "./submit.js";
import { CLASSIC_ASSETS_TESTNET } from "./zap-quotes.js";

function buildClassicAsset(vaultId: VaultId): Asset {
  const cfg = CLASSIC_ASSETS_TESTNET[vaultId];
  if (cfg.type === "native" || !cfg.code || !cfg.issuer) return Asset.native();
  return new Asset(cfg.code, cfg.issuer);
}

function buildPathHopAsset(hop: SdexPathHop): Asset {
  if (hop.assetType === "native" || !hop.assetCode || !hop.assetIssuer) return Asset.native();
  return new Asset(hop.assetCode, hop.assetIssuer);
}

export async function executeSdexSwapAndDeposit(params: {
  userAddress: string;
  fromVaultId: VaultId;
  toVaultId: VaultId;
  amountStroops: number;
  minSwappedOut: number;
  pathAssets: SdexPathHop[];
  onProgress?: (stepMsg: string) => void;
}): Promise<string> {
  const {
    userAddress,
    fromVaultId,
    toVaultId,
    amountStroops,
    minSwappedOut,
    pathAssets,
    onProgress,
  } = params;
  const horizonUrl = NETWORK_CONFIG.testnet.horizonUrl;
  const passphrase = NETWORK_CONFIG.testnet.networkPassphrase;
  const toVault = VAULTS[toVaultId];

  onProgress?.("Step 1/2: Approve Stellar SDEX swap in your wallet...");

  await ensureWalletAccess(userAddress);
  const acctRes = await fetch(`${horizonUrl}/accounts/${encodeURIComponent(userAddress)}`);
  if (!acctRes.ok) {
    throw new Error(
      `Horizon account lookup failed (${acctRes.status}). Fund account on Testnet first.`,
    );
  }
  const acctJson = (await acctRes.json()) as {
    sequence: string;
    balances?: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string }>;
  };
  const sourceAccount = new Account(userAddress, acctJson.sequence);
  const destAsset = buildClassicAsset(toVaultId);

  const txBuilder = new TransactionBuilder(sourceAccount, {
    fee: "500000",
    networkPassphrase: passphrase,
  });

  if (!destAsset.isNative()) {
    const hasTrustline = (acctJson.balances ?? []).some(
      (b) => b.asset_code === destAsset.getCode() && b.asset_issuer === destAsset.getIssuer(),
    );
    if (!hasTrustline) {
      txBuilder.addOperation(Operation.changeTrust({ asset: destAsset }));
    }
  }

  const tx = txBuilder
    .addOperation(
      Operation.pathPaymentStrictSend({
        sendAsset: buildClassicAsset(fromVaultId),
        sendAmount: (amountStroops / 10_000_000).toFixed(7),
        destination: userAddress,
        destAsset,
        destMin: (Math.max(1, Math.floor(minSwappedOut)) / 10_000_000).toFixed(7),
        path: pathAssets.map(buildPathHopAsset),
      }),
    )
    .setTimeout(TX_VALID_SECONDS)
    .build();

  const signedSwapXdr = await signTransactionXdr(tx.toXDR(), userAddress, passphrase);
  const submitRes = await fetch(`${horizonUrl}/transactions`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `tx=${encodeURIComponent(signedSwapXdr)}`,
  }).catch(() => null);
  // No answer and a 504 mean the same: Stellar may still have taken the swap.
  if (!submitRes || submitRes.status === 504) {
    throw new Error(
      `${UNCONFIRMED} because the network is slow. The swap may still go through. Check your balance before you try again.`,
    );
  }
  if (!submitRes.ok) {
    const errText = await submitRes.text().catch(() => "");
    throw new Error(`SDEX swap failed (${submitRes.status}): ${errText.slice(0, 180)}`);
  }

  // Deposit what the swap paid out, never a balance difference: a failed balance read would deposit everything.
  const submitted = (await submitRes.json().catch(() => null)) as { result_xdr?: string } | null;
  let depositStroops = swapPayout(submitted?.result_xdr) ?? Math.max(1, Math.floor(minSwappedOut));
  const afterBal = await fetchSacBalance(userAddress, toVault.assetId);
  if (toVaultId === "xlm" && afterBal > 20_000_000) {
    depositStroops = Math.min(depositStroops, afterBal - 20_000_000);
  }

  onProgress?.("Step 2/2: Approve vault deposit in your wallet...");
  try {
    return await submitContractCall(userAddress, toVault.routerId, "deposit", [
      new Address(userAddress).toScVal(),
      nativeToScVal(BigInt(depositStroops), { type: "i128" }),
    ]);
  } catch (err) {
    const reason =
      (err as { message?: string } | null)?.message || "The deposit was not completed.";
    if (reason.startsWith(UNCONFIRMED)) throw err;
    throw new Error(
      `The swap went through, the deposit did not. Your ${(depositStroops / 10_000_000).toFixed(4)} ${toVault.assetSymbol} is in your wallet. Pay with ${toVault.assetSymbol} to finish the deposit. Reason: ${reason}`,
    );
  }
}

export async function executeZapDeposit(
  userAddress: string,
  tokenIn: string,
  amountStroops: number,
  targetRouterId: string,
  pairId: string,
  minSwappedOut: number,
  minSharesOut: number,
): Promise<string> {
  return submitContractCall(userAddress, VANE_ZAPPER_ID, "zap_deposit", [
    new Address(userAddress).toScVal(),
    new Address(tokenIn).toScVal(),
    nativeToScVal(BigInt(Math.round(amountStroops)), { type: "i128" }),
    new Address(targetRouterId).toScVal(),
    new Address(pairId).toScVal(),
    nativeToScVal(BigInt(Math.max(1, Math.floor(minSwappedOut))), { type: "i128" }),
    nativeToScVal(BigInt(Math.max(1, Math.floor(minSharesOut))), { type: "i128" }),
  ]);
}

export async function executeZapDepositMultiHop(
  userAddress: string,
  tokenIn: string,
  amountStroops: number,
  targetRouterId: string,
  pairA: string,
  midToken: string,
  pairB: string,
  minSwappedOut: number,
  minSharesOut: number,
): Promise<string> {
  return submitContractCall(userAddress, VANE_ZAPPER_ID, "zap_deposit_multi_hop", [
    new Address(userAddress).toScVal(),
    new Address(tokenIn).toScVal(),
    nativeToScVal(BigInt(Math.round(amountStroops)), { type: "i128" }),
    new Address(targetRouterId).toScVal(),
    new Address(pairA).toScVal(),
    new Address(midToken).toScVal(),
    new Address(pairB).toScVal(),
    nativeToScVal(BigInt(Math.max(1, Math.floor(minSwappedOut))), { type: "i128" }),
    nativeToScVal(BigInt(Math.max(1, Math.floor(minSharesOut))), { type: "i128" }),
  ]);
}

export async function executeZapDepositSplit(
  userAddress: string,
  tokenIn: string,
  amountStroops: number,
  directBps: number,
  targetRouterId: string,
  directPair: string,
  pairA: string,
  midToken: string,
  pairB: string,
  minSwappedOut: number,
  minSharesOut: number,
): Promise<string> {
  return submitContractCall(userAddress, VANE_ZAPPER_ID, "zap_deposit_split", [
    new Address(userAddress).toScVal(),
    new Address(tokenIn).toScVal(),
    nativeToScVal(BigInt(Math.round(amountStroops)), { type: "i128" }),
    nativeToScVal(Math.max(1, Math.min(9999, Math.floor(directBps))), { type: "u32" }),
    new Address(targetRouterId).toScVal(),
    new Address(directPair).toScVal(),
    new Address(pairA).toScVal(),
    new Address(midToken).toScVal(),
    new Address(pairB).toScVal(),
    nativeToScVal(BigInt(Math.max(1, Math.floor(minSwappedOut))), { type: "i128" }),
    nativeToScVal(BigInt(Math.max(1, Math.floor(minSharesOut))), { type: "i128" }),
  ]);
}

export async function ensureVaultAssetTrustline(
  userAddress: string,
  vaultId: VaultId,
  onProgress?: (stepMsg: string) => void,
): Promise<boolean> {
  if (vaultId === "xlm") return false;
  const horizonUrl = NETWORK_CONFIG.testnet.horizonUrl;
  const passphrase = NETWORK_CONFIG.testnet.networkPassphrase;
  const destAsset = buildClassicAsset(vaultId);
  if (destAsset.isNative()) return false;

  await ensureWalletAccess(userAddress);
  const acctRes = await fetch(`${horizonUrl}/accounts/${encodeURIComponent(userAddress)}`);
  if (!acctRes.ok) return false;
  const acctJson = (await acctRes.json()) as {
    sequence: string;
    balances?: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string }>;
  };
  const hasTrustline = (acctJson.balances ?? []).some(
    (b) => b.asset_code === destAsset.getCode() && b.asset_issuer === destAsset.getIssuer(),
  );
  if (hasTrustline) return false;

  const sym = VAULTS[vaultId].assetSymbol;
  onProgress?.(`Step 1/2: Approve ${sym} trustline in your wallet...`);

  const sourceAccount = new Account(userAddress, acctJson.sequence);
  const tx = new TransactionBuilder(sourceAccount, {
    fee: "500000",
    networkPassphrase: passphrase,
  })
    .addOperation(Operation.changeTrust({ asset: destAsset }))
    .setTimeout(TX_VALID_SECONDS)
    .build();

  const signedXdr = await signTransactionXdr(tx.toXDR(), userAddress, passphrase);
  const submitRes = await fetch(`${horizonUrl}/transactions`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `tx=${encodeURIComponent(signedXdr)}`,
  });
  if (!submitRes.ok) {
    const errText = await submitRes.text().catch(() => "");
    throw new Error(
      `Failed to enable ${sym} trustline (${submitRes.status}): ${errText.slice(0, 160)}`,
    );
  }

  onProgress?.(`Step 2/2: Approve ${sym} withdrawal in your wallet...`);
  return true;
}
