import { fetchLiveVaultHistory, unknownVaultResponse } from "../../../src/lib/apiHandlers.js";

export async function GET(req?: Request): Promise<Response> {
  let days = 30;
  let vault: string | undefined;
  try {
    if (req?.url) {
      const sp = new URL(req.url).searchParams;
      vault = sp.get("vault") || undefined;
      const q = sp.get("days");
      if (q === "all" || q === "0") {
        days = 0;
      } else if (q) {
        const parsed = Number(q);
        if (Number.isFinite(parsed) && parsed > 0) {
          days = Math.min(365, Math.floor(parsed));
        }
      }
    }
  } catch {
    days = 30;
  }

  const badVault = unknownVaultResponse(vault);
  if (badVault) return badVault;
  const out = await fetchLiveVaultHistory(
    typeof process !== "undefined" ? (process.env as Record<string, string | undefined>) : {},
    days,
    vault
  );
  return new Response(JSON.stringify(out.body, null, 2), {
    status: out.status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": out.status === 200 ? "s-maxage=20, stale-while-revalidate=40" : "no-store",
    },
  });
}
