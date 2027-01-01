import { Address } from "@stellar/stellar-sdk";
import { type VaultId, VAULTS } from "../config.js";
import { getActiveVault } from "./active-vault.js";
import { simulateRead } from "./rpc.js";

export async function fetchUserBalances(
  userAddress: string,
  vaultIdOverride?: VaultId,
): Promise<{ vaultShares: number; assetBalance: number; pendingRedeem: number }> {
  const active = vaultIdOverride ? VAULTS[vaultIdOverride] : getActiveVault();
  if (!active.routerId || !userAddress) {
    return { vaultShares: 0, assetBalance: 0, pendingRedeem: 0 };
  }
  const [shares, pending] = await Promise.all([
    simulateRead<bigint>("testnet", active.routerId, "balance_of", [
      new Address(userAddress).toScVal(),
    ]),
    simulateRead<bigint>("testnet", active.routerId, "pending_redeem_of", [
      new Address(userAddress).toScVal(),
    ]),
  ]);
  let assetBalance = 0;
  if (active.assetId) {
    try {
      const bal = await simulateRead<bigint>("testnet", active.assetId, "balance", [
        new Address(userAddress).toScVal(),
      ]);
      assetBalance = Number(bal);
    } catch {
      assetBalance = 0;
    }
  }
  return {
    vaultShares: Number(shares),
    assetBalance,
    pendingRedeem: Number(pending),
  };
}

export async function fetchSacBalance(userAddress: string, assetId: string): Promise<number> {
  if (!userAddress || !assetId) return 0;
  try {
    const raw = await simulateRead<number | bigint>("testnet", assetId, "balance", [
      new Address(userAddress).toScVal(),
    ]);
    return Number(raw || 0);
  } catch {
    return 0;
  }
}

export interface UserPositionData {
  shares: number;
  pendingRedeemShares: number;
  costBasisAssets: number;
  currentValueAssets: number;
  unrealizedPnlAssets: number;
}

export async function fetchUserPosition(
  walletAddr: string,
  vaultIdOverride?: VaultId,
): Promise<UserPositionData | null> {
  const active = vaultIdOverride ? VAULTS[vaultIdOverride] : getActiveVault();
  if (!walletAddr || !active.routerId) return null;
  try {
    const raw = await simulateRead<Record<string, unknown>>(
      "testnet",
      active.routerId,
      "get_user_position",
      [new Address(walletAddr).toScVal()],
    );
    return {
      shares: Number(raw.shares ?? 0),
      pendingRedeemShares: Number(raw.pending_redeem_shares ?? 0),
      costBasisAssets: Number(raw.cost_basis_assets ?? 0),
      currentValueAssets: Number(raw.current_value_assets ?? 0),
      unrealizedPnlAssets: Number(raw.unrealized_pnl_assets ?? 0),
    };
  } catch {
    return null;
  }
}
