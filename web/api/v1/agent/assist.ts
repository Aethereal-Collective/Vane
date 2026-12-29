import {
  handleAgentAssistRequest,
  type AgentAssistRequestBody,
} from "../../../src/lib/agentApiHandler.js";
import { overLimit, tooManyRequests } from "../../../src/lib/rateLimit.js";

export const maxDuration = 60;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request): Promise<Response> {
  if (overLimit(req)) return tooManyRequests(CORS_HEADERS);
  const env =
    typeof process !== "undefined" ? (process.env as Record<string, string | undefined>) : {};
  let body: AgentAssistRequestBody;
  try {
    body = (await req.json()) as AgentAssistRequestBody;
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        ...CORS_HEADERS,
      },
    });
  }

  const out = await handleAgentAssistRequest(body, env);
  return new Response(JSON.stringify(out.body, null, 2), {
    status: out.status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}
