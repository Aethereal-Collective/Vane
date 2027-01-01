import { type VaultId, VAULTS } from "../config.js";
import { getActiveVault } from "./active-vault.js";
import { simulateRead } from "./rpc.js";

export interface VaultRoles {
  owner: string;
  curator: string;
  allocator: string;
  guardian: string;
  feeReceiver: string;
  protocolTreasury: string;
}

const cachedVaultRolesByRouter: Record<string, VaultRoles> = {};

function rolesCacheKey(): string {
  return `vane_roles_v1_${getActiveVault().routerId || "default"}`;
}

export function readCachedVaultRoles(): VaultRoles | null {
  const rid = getActiveVault().routerId || "default";
  if (cachedVaultRolesByRouter[rid]) return cachedVaultRolesByRouter[rid];
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(rolesCacheKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as VaultRoles;
    if (parsed?.owner && parsed?.guardian) {
      cachedVaultRolesByRouter[rid] = parsed;
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeCachedVaultRoles(roles: VaultRoles, rid: string): void {
  cachedVaultRolesByRouter[rid] = roles;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(rolesCacheKey(), JSON.stringify(roles));
  } catch {
    // Ignore storage write errors
  }
}

export async function fetchVaultRoles(vaultId: VaultId): Promise<VaultRoles | null> {
  const { routerId } = VAULTS[vaultId];
  if (!routerId) return null;
  try {
    const raw = await simulateRead<Record<string, unknown>>("testnet", routerId, "get_roles");
    const resolved: VaultRoles = {
      owner: String(raw.owner ?? ""),
      curator: String(raw.curator ?? ""),
      allocator: String(raw.allocator ?? ""),
      guardian: String(raw.guardian ?? ""),
      feeReceiver: String(raw.fee_receiver ?? ""),
      protocolTreasury: String(raw.protocol_treasury ?? ""),
    };
    if (resolved.owner && resolved.guardian) {
      writeCachedVaultRoles(resolved, routerId);
    }
    return resolved;
  } catch {
    try {
      const res = await fetch(`/api/v1/alerts/check?vault=${vaultId}`);
      if (res.ok) {
        const json = (await res.json()) as {
          roleSeparation?: {
            owner?: string;
            curator?: string;
            allocator?: string;
            guardian?: string;
          };
        };
        const rs = json.roleSeparation;
        if (rs?.owner && rs?.curator && rs?.allocator && rs?.guardian) {
          const fallback: VaultRoles = {
            owner: rs.owner,
            curator: rs.curator,
            allocator: rs.allocator,
            guardian: rs.guardian,
            feeReceiver: "",
            protocolTreasury: "",
          };
          writeCachedVaultRoles(fallback, routerId);
          return fallback;
        }
      }
    } catch {
      // Ignore fallback fetch errors
    }
    return readCachedVaultRoles();
  }
}
