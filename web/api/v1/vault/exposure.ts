import { fetchLiveOnChainExposure, unknownVaultResponse } from "../../../src/lib/apiHandlers.js";

export async function GET(req?: Request): Promise<Response> {
  let vault: string | undefined;
  try {
    if (req?.url) {
      vault = new URL(req.url).searchParams.get("vault") || undefined;
    }
  } catch {
    vault = undefined;
  }
  const badVault = unknownVaultResponse(vault);
  if (badVault) return badVault;
  const out = await fetchLiveOnChainExposure(
    typeof process !== "undefined" ? (process.env as Record<string, string | undefined>) : {},
    vault
  );
  return new Response(JSON.stringify(out.body, null, 2), {
    status: out.status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": out.status === 200 ? "public, s-maxage=5, stale-while-revalidate=5" : "no-store",
    },
  });
}
