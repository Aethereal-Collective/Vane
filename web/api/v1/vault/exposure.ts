import { fetchLiveOnChainExposure } from "../../../src/lib/apiHandlers.js";

export async function GET(): Promise<Response> {
  const out = await fetchLiveOnChainExposure(
    typeof process !== "undefined" ? (process.env as Record<string, string | undefined>) : {}
  );
  return new Response(JSON.stringify(out.body, null, 2), {
    status: out.status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": out.status === 200 ? "s-maxage=20, stale-while-revalidate=120" : "no-store",
    },
  });
}
