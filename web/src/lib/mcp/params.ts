import { parseVaultKey, STROOPS } from "../apiHandlers.js";

/** A wrong sub-account ID credits someone else, so nothing is rounded or guessed. */
export function isU64(raw: unknown): boolean {
  if (typeof raw === "number") return Number.isSafeInteger(raw) && raw >= 0;
  return typeof raw === "string" && /^\d{1,20}$/.test(raw) && BigInt(raw) < 2n ** 64n;
}

export const VANE_ZAPPER_ID = "CBNGQQMKT4TV76SXFQHWBNXKPDGLBT5GVOT72RSPDMY2MCA27T7OBHB7";

export type VaultKey = "usdc" | "xlm" | "eur";

export const VAULT_ASSETS: Record<
  VaultKey,
  { assetId: string; assetSymbol: string; shareSymbol: string }
> = {
  usdc: {
    assetId: "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU",
    assetSymbol: "USDC",
    shareSymbol: "vUSDC",
  },
  xlm: {
    assetId: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    assetSymbol: "XLM",
    shareSymbol: "vXLM",
  },
  eur: {
    assetId: "CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ",
    assetSymbol: "EUR",
    shareSymbol: "vEUR",
  },
};

export const SOROSWAP_ZAP_PAIRS: Record<string, string> = {
  "usdc-xlm": "CBR76WMT6J733CCVBP23M2EL5QGP5HXLPEFNFZGZ7IB6QHOJAHP7YM3V",
  "xlm-usdc": "CBR76WMT6J733CCVBP23M2EL5QGP5HXLPEFNFZGZ7IB6QHOJAHP7YM3V",
  "usdc-eur": "CAKF65K72WQ5N3LOSDX3GRLZQPN5D2MJVTXJBF4J3EZNLH4GTX4PKEIW",
  "eur-usdc": "CAKF65K72WQ5N3LOSDX3GRLZQPN5D2MJVTXJBF4J3EZNLH4GTX4PKEIW",
  "eur-xlm": "CBN4KOPLJLU5BV76APSVSY62ASNDJDYYXJU64URZDD2UZROLLON32FLY",
  "xlm-eur": "CBN4KOPLJLU5BV76APSVSY62ASNDJDYYXJU64URZDD2UZROLLON32FLY",
};

export function requireVaultKey(raw: unknown, field: string): VaultKey {
  const key = parseVaultKey(raw == null ? "" : String(raw));
  if (!key) throw new Error(`${field} is required: usdc, xlm or eur.`);
  return key;
}

const DEFAULT_SLIPPAGE_BPS = 50;

export function parseSlippageBps(raw: unknown): number {
  if (raw == null) return DEFAULT_SLIPPAGE_BPS;
  const bps = Number(raw);
  if (!Number.isInteger(bps) || bps < 1 || bps > 2_000) {
    throw new Error("slippageBps must be a whole number from 1 to 2000.");
  }
  return bps;
}

/** The caller's own minimum, or the previewed amount less the default slippage. Never "no minimum". */
export function minimumStroops(raw: unknown, field: string, previewed: bigint): bigint {
  if (raw == null) {
    const min = (previewed * BigInt(10_000 - DEFAULT_SLIPPAGE_BPS)) / 10_000n;
    return min > 0n ? min : 1n;
  }
  const units = Number(raw);
  const stroops = Number.isFinite(units) ? Math.round(units * STROOPS) : 0;
  if (stroops <= 0) throw new Error(`${field} must be a positive number.`);
  return BigInt(stroops);
}

export function getZapTopology(fromVault: VaultKey, toVault: VaultKey) {
  if (fromVault === toVault) return null;
  const midVault = (["usdc", "xlm", "eur"] as const).find((v) => v !== fromVault && v !== toVault);
  if (!midVault) return null;
  return {
    fromVault,
    toVault,
    midVault,
    directPair: SOROSWAP_ZAP_PAIRS[`${fromVault}-${toVault}`],
    pairA: SOROSWAP_ZAP_PAIRS[`${fromVault}-${midVault}`],
    pairB: SOROSWAP_ZAP_PAIRS[`${midVault}-${toVault}`],
  };
}
