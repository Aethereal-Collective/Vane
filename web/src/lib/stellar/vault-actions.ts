import { Address, nativeToScVal } from "@stellar/stellar-sdk";
import { type NetworkMode, type VaultId, VAULTS } from "../config.js";
import { getActiveVault } from "./active-vault.js";
import { simulateRead } from "./rpc.js";
import { submitContractCall } from "./submit.js";

export async function executeHarvest(userAddress: string, vaultId: VaultId): Promise<string> {
  return submitContractCall(userAddress, VAULTS[vaultId].routerId, "harvest_and_accrue", []);
}

export async function executeRequestRedeem(
  userAddress: string,
  sharesRaw: number,
  vaultId: VaultId,
): Promise<string> {
  const shares = BigInt(Math.round(sharesRaw));
  return submitContractCall(userAddress, VAULTS[vaultId].routerId, "request_redeem", [
    new Address(userAddress).toScVal(),
    nativeToScVal(shares, { type: "i128" }),
  ]);
}

export async function executeFulfillRedeem(userAddress: string, vaultId: VaultId): Promise<string> {
  return submitContractCall(userAddress, VAULTS[vaultId].routerId, "fulfill_redeem", [
    new Address(userAddress).toScVal(),
  ]);
}

export async function executeCancelRedeem(userAddress: string, vaultId: VaultId): Promise<string> {
  return submitContractCall(userAddress, VAULTS[vaultId].routerId, "cancel_redeem", [
    new Address(userAddress).toScVal(),
  ]);
}

export async function executeTransferShares(
  fromAddress: string,
  toAddress: string,
  sharesRaw: number,
  vaultId: VaultId,
): Promise<string> {
  const shares = BigInt(Math.round(sharesRaw));
  return submitContractCall(fromAddress, VAULTS[vaultId].routerId, "transfer", [
    new Address(fromAddress).toScVal(),
    new Address(toAddress).toScVal(),
    nativeToScVal(shares, { type: "i128" }),
  ]);
}

export async function executeDepositWithPartner(
  userAddress: string,
  amountStroops: number,
  minSharesOut: number,
  partnerId: number,
  vaultId: VaultId,
): Promise<string> {
  const amt = BigInt(Math.round(amountStroops));
  const minOut = BigInt(Math.max(1, Math.floor(minSharesOut)));
  return submitContractCall(userAddress, VAULTS[vaultId].routerId, "deposit_with_partner", [
    new Address(userAddress).toScVal(),
    nativeToScVal(amt, { type: "i128" }),
    nativeToScVal(minOut, { type: "i128" }),
    nativeToScVal(Math.max(0, Math.floor(partnerId)), { type: "u32" }),
  ]);
}

export async function executeWithdrawMin(
  userAddress: string,
  sharesRaw: number,
  minAssetsOut: number,
  partnerId: number,
  vaultId: VaultId,
): Promise<string> {
  const shares = BigInt(Math.round(sharesRaw));
  const minOut = BigInt(Math.max(1, Math.floor(minAssetsOut)));
  return submitContractCall(userAddress, VAULTS[vaultId].routerId, "withdraw_min", [
    new Address(userAddress).toScVal(),
    nativeToScVal(shares, { type: "i128" }),
    nativeToScVal(minOut, { type: "i128" }),
    nativeToScVal(Math.max(0, Math.floor(partnerId)), { type: "u32" }),
  ]);
}

export async function executeWithdrawAssets(
  userAddress: string,
  assetsRaw: number,
  maxSharesInRaw: number,
  vaultId: VaultId,
): Promise<string> {
  const assets = BigInt(Math.round(assetsRaw));
  const maxSharesIn = BigInt(Math.max(1, Math.ceil(maxSharesInRaw)));
  return submitContractCall(userAddress, VAULTS[vaultId].routerId, "withdraw_assets", [
    new Address(userAddress).toScVal(),
    nativeToScVal(assets, { type: "i128" }),
    nativeToScVal(maxSharesIn, { type: "i128" }),
  ]);
}

export async function fetchLiveQuote(
  network: NetworkMode,
  mode: "deposit" | "withdraw_assets" | "redeem_shares",
  rawStroops: number,
  vaultIdOverride?: VaultId,
): Promise<number> {
  const safeStroops = Math.floor(rawStroops);
  if (!Number.isFinite(safeStroops) || safeStroops <= 0) return 0;

  const targetVault = vaultIdOverride ? VAULTS[vaultIdOverride] : getActiveVault();
  const method =
    mode === "deposit"
      ? "preview_deposit"
      : mode === "withdraw_assets"
        ? "preview_withdraw"
        : "preview_redeem";

  const out = await simulateRead<bigint | number>(network, targetVault.routerId, method, [
    nativeToScVal(BigInt(safeStroops), { type: "i128" }),
  ]);
  return Number(out);
}
