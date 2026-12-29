import {
  dispatchSafetyWebhookAlerts,
  fetchLiveSafetyAlerts,
  unknownVaultResponse,
} from "../../../src/lib/apiHandlers.js";

export async function GET(req?: Request): Promise<Response> {
  const env =
    typeof process !== "undefined" ? (process.env as Record<string, string | undefined>) : {};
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
  const out = await fetchLiveSafetyAlerts(env, vault);
  return new Response(JSON.stringify(out.body, null, 2), {
    status: out.status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": out.status === 200 ? "s-maxage=15, stale-while-revalidate=30" : "no-store",
    },
  });
}

export async function POST(req: Request): Promise<Response> {
  const env =
    typeof process !== "undefined" ? (process.env as Record<string, string | undefined>) : {};
  if (!env.ALERT_CRON_SECRET) {
    return new Response(JSON.stringify({ error: "Alert webhook secret not configured" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }
  const auth = req.headers.get("authorization") || req.headers.get("x-cron-secret") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (token !== env.ALERT_CRON_SECRET) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const out = await fetchLiveSafetyAlerts(env);
  if (out.status !== 200) {
    return new Response(JSON.stringify(out.body, null, 2), {
      status: out.status,
      headers: { "Content-Type": "application/json" },
    });
  }

  const dispatched = await dispatchSafetyWebhookAlerts(out.body, env);
  return new Response(JSON.stringify({ report: out.body, dispatched }, null, 2), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}
