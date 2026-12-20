import { fetchLiveVaultHistory } from "../../../src/lib/apiHandlers.js";

export async function GET(req?: Request): Promise<Response> {
  let days = 30;
  try {
    if (req?.url) {
      const q = new URL(req.url).searchParams.get("days");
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

  const out = await fetchLiveVaultHistory(
    typeof process !== "undefined" ? (process.env as Record<string, string | undefined>) : {},
    days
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
