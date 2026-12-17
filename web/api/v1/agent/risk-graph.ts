import { handleRiskGraphRequest } from "../../../src/lib/apiHandlers.js";

export async function GET(request: Request): Promise<Response> {
  const paymentHeader = request.headers.get("x-payment");
  const out = await handleRiskGraphRequest(
    paymentHeader,
    typeof process !== "undefined" ? (process.env as Record<string, string | undefined>) : {}
  );
  const headers = new Headers({
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "X-Payment-Required",
  });
  for (const [k, v] of Object.entries(out.headers)) {
    if (typeof v === "string") headers.set(k, v);
  }
  return new Response(JSON.stringify(out.body, null, 2), {
    status: out.status,
    headers,
  });
}
