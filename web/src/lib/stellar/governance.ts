import { Address, nativeToScVal } from "@stellar/stellar-sdk";
import { type NetworkMode, type VaultId, VAULTS } from "../config.js";
import { encodeMuxedContractAddress } from "../soroban/muxed.js";
import { getActiveVault } from "./active-vault.js";
import { simulateRead } from "./rpc.js";

export interface Protocol30Status {
  pqKeyConfigured: boolean;
  pqNonce: number;
  muxedId: number;
  muxedAddress: string;
  muxedVolumeUsd: number;
}

export async function fetchProtocol30Status(
  network: NetworkMode,
): Promise<Protocol30Status | null> {
  const routerId = getActiveVault().routerId;
  if (network !== "testnet" || !routerId) return null;
  try {
    const [pqKey, pqNonce, muxedVol] = await Promise.all([
      simulateRead<unknown>(network, routerId, "guardian_pq_key"),
      simulateRead<number | bigint>(network, routerId, "guardian_pq_nonce"),
      simulateRead<number | bigint>(network, routerId, "muxed_volume", [
        nativeToScVal(1042, { type: "u64" }),
      ]),
    ]);
    return {
      pqKeyConfigured: pqKey !== null && pqKey !== undefined,
      pqNonce: Number(pqNonce ?? 0),
      muxedId: 1042,
      muxedAddress: encodeMuxedContractAddress(routerId, 1042),
      muxedVolumeUsd: Number(muxedVol ?? 0) / 10_000_000,
    };
  } catch {
    return null;
  }
}

export interface PendingGovernanceAlert {
  type: "owner" | "cap" | "upgrade";
  label: string;
  executableAt: number | null;
}

export async function fetchPendingGovernance(
  network: NetworkMode,
  adapterIds: string[],
  vaultIdOverride?: VaultId,
): Promise<PendingGovernanceAlert[]> {
  const activeVault = vaultIdOverride ? VAULTS[vaultIdOverride] : getActiveVault();
  if (network !== "testnet" || !activeVault.routerId) return [];
  const alerts: PendingGovernanceAlert[] = [];
  try {
    const [pendingOwner, pendingUpgrade] = await Promise.all([
      simulateRead<string | null>(network, activeVault.routerId, "pending_owner"),
      simulateRead<{ executable_at?: number | bigint } | null>(
        network,
        activeVault.routerId,
        "pending_upgrade",
      ),
    ]);
    if (pendingOwner) {
      alerts.push({
        type: "owner",
        label: `Pending Owner handoff to ${pendingOwner.slice(0, 6)}...${pendingOwner.slice(-4)}`,
        executableAt: null,
      });
    }
    if (
      pendingUpgrade &&
      typeof pendingUpgrade === "object" &&
      pendingUpgrade.executable_at != null
    ) {
      alerts.push({
        type: "upgrade",
        label: "Router WASM upgrade queued (24h exit window open)",
        executableAt: Number(pendingUpgrade.executable_at),
      });
    }
  } catch {
    // ignore transient read failure
  }

  await Promise.all(
    adapterIds.map(async (adapterId) => {
      try {
        const cap = await simulateRead<{
          max_allocation_bps?: number;
          executable_at?: number | bigint;
        } | null>(network, activeVault.routerId, "get_pending_cap", [
          new Address(adapterId).toScVal(),
        ]);
        if (cap && typeof cap === "object" && cap.executable_at != null) {
          alerts.push({
            type: "cap",
            label: `Cap hike queued for ${adapterId.slice(0, 6)}... (${Number(cap.max_allocation_bps ?? 0) / 100}%)`,
            executableAt: Number(cap.executable_at),
          });
        }
      } catch {
        // ignore
      }
    }),
  );
  return alerts;
}
