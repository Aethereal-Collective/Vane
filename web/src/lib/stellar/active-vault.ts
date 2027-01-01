import { type VaultId, type VaultRegistryEntry, VAULTS } from "../config.js";

let currentVaultId: VaultId = "xlm";

export function setActiveVaultId(id: VaultId) {
  currentVaultId = id;
}

export function getActiveVaultId(): VaultId {
  return currentVaultId;
}

export function getActiveVault(): VaultRegistryEntry {
  return VAULTS[currentVaultId];
}
