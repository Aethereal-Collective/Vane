import { waitUntil } from "@vercel/functions";
import { overLimit, tooManyRequests } from "../src/lib/rateLimit.js";
import { handleVaneChatRequest } from "../src/lib/vaneChatBot.js";

export const maxDuration = 60;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, x-vane-vault, x-vane-wallet, x-vane-session, x-vane-context",
};

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request): Promise<Response> {
  if (overLimit(req)) return tooManyRequests(CORS_HEADERS);
  const env =
    typeof process !== "undefined"
      ? (process.env as Record<string, string | undefined>)
      : {};
  const res = await handleVaneChatRequest(req, env, waitUntil);
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    headers,
  });
}
