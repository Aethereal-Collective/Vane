import { buildExposureResponse } from "../../../src/lib/apiHandlers.js";

export function GET(): Response {
  const out = buildExposureResponse(
    typeof process !== "undefined" ? (process.env as Record<string, string | undefined>) : {}
  );
  return new Response(JSON.stringify(out.body, null, 2), {
    status: out.status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "s-maxage=30, stale-while-revalidate=60",
    },
  });
}
