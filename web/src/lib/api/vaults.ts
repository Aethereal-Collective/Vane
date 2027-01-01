export const DEFAULT_ROUTER_ID = "CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3";

const VAULT_ROUTERS: Record<
  "usdc" | "xlm" | "eur",
  {
    id: "usdc" | "xlm" | "eur";
    routerId: string;
    vaultName: string;
    assetSymbol: string;
    shareSymbol: string;
  }
> = {
  usdc: {
    id: "usdc",
    routerId: "CAXIWTB5HO66ECSXEYCJX4VM7ELJEWTIULR23I7MMDDR3FCWQMEOFFY2",
    vaultName: "Vane USDC Vault",
    assetSymbol: "USDC",
    shareSymbol: "vUSDC",
  },
  xlm: {
    id: "xlm",
    routerId: "CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3",
    vaultName: "Vane XLM Vault",
    assetSymbol: "XLM",
    shareSymbol: "vXLM",
  },
  eur: {
    id: "eur",
    routerId: "CC4ESP5TO3GQG2TGBZ7NKYKU7UBXC3ZYZIRE3ZQJVPRSJBNFBQURC2PT",
    vaultName: "Vane EUR Vault",
    assetSymbol: "EUR",
    shareSymbol: "vEUR",
  },
};

/** Undefined when no vault is named. An unknown name is an error, never a different vault. */
export function parseVaultKey(raw?: string | null): "usdc" | "xlm" | "eur" | undefined {
  const key = (raw ?? "").trim().toLowerCase();
  if (!key) return undefined;
  if (key === "usdc" || key === "vusdc") return "usdc";
  if (key === "xlm" || key === "vxlm") return "xlm";
  if (key === "eur" || key === "veur" || key === "eurc") return "eur";
  throw new Error(`Unknown vault "${key.slice(0, 40)}". Use usdc, xlm or eur.`);
}

/** The 400 answer for a request that names a vault Vane does not have, or null when the name is fine. */
export function unknownVaultResponse(raw?: string): Response | null {
  try {
    parseVaultKey(raw);
    return null;
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 400,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store",
      },
    });
  }
}

export function resolveVaultParam(
  vaultParam?: string,
  env: Record<string, string | undefined> = {},
) {
  const key = parseVaultKey(vaultParam);
  if (key === "usdc") {
    return {
      ...VAULT_ROUTERS.usdc,
      routerId: env.VITE_VANE_USDC_ROUTER_ID || VAULT_ROUTERS.usdc.routerId,
    };
  }
  if (key === "eur") {
    return {
      ...VAULT_ROUTERS.eur,
      routerId: env.VITE_VANE_EUR_ROUTER_ID || VAULT_ROUTERS.eur.routerId,
    };
  }
  if (key === "xlm") {
    return {
      ...VAULT_ROUTERS.xlm,
      routerId:
        env.VITE_VANE_XLM_ROUTER_ID || env.VITE_VANE_ROUTER_ID || VAULT_ROUTERS.xlm.routerId,
    };
  }
  const fallbackRouter = env.VITE_VANE_ROUTER_ID || DEFAULT_ROUTER_ID;
  if (fallbackRouter === VAULT_ROUTERS.usdc.routerId) return VAULT_ROUTERS.usdc;
  if (fallbackRouter === VAULT_ROUTERS.eur.routerId) return VAULT_ROUTERS.eur;
  return { ...VAULT_ROUTERS.xlm, routerId: fallbackRouter };
}
