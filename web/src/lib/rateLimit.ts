const hits = new Map<string, { n: number; resetAt: number }>();

/**
 * True when this caller is over its budget. Each allowed call can reach a paid model.
 * ponytail: counted per server instance; a shared store is needed if one caller spreads over many instances.
 */
export function overLimit(req: Request, max = 20, windowMs = 60_000, now = Date.now()): boolean {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if (hits.size > 5_000) for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  const cur = hits.get(ip);
  if (!cur || cur.resetAt <= now) {
    hits.set(ip, { n: 1, resetAt: now + windowMs });
    return false;
  }
  cur.n++;
  return cur.n > max;
}

export const tooManyRequests = (headers: Record<string, string>) =>
  new Response(JSON.stringify({ error: "Too many requests. Please wait a minute." }), {
    status: 429,
    headers: { "Content-Type": "application/json", "Retry-After": "60", ...headers },
  });
