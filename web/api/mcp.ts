import { getMcpManifest, handleMcpRpcRequest } from "../src/lib/mcpHandler.js";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id",
};

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(): Promise<Response> {
  return new Response(JSON.stringify(getMcpManifest(), null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "s-maxage=30, stale-while-revalidate=60",
      ...CORS_HEADERS,
    },
  });
}

export async function POST(req: Request): Promise<Response> {
  const env =
    typeof process !== "undefined" ? (process.env as Record<string, string | undefined>) : {};
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error: invalid JSON" },
      }),
      {
        status: 400,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          ...CORS_HEADERS,
        },
      }
    );
  }

  const rpcResponse = await handleMcpRpcRequest(
    body as Parameters<typeof handleMcpRpcRequest>[0],
    env
  );
  return new Response(JSON.stringify(rpcResponse, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}
