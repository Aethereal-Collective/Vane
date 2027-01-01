import {
  DEFAULT_ROUTER_ID,
  DEFAULT_RPC_URL,
  fetchLiveOnChainExposure,
  REFLECTOR_ORACLE_ID,
  resolveVaultParam,
} from "../apiHandlers.js";
import {
  toolBuildDepositXdr,
  toolBuildWithdrawXdr,
  toolBuildZapDepositXdr,
} from "./build-tools.js";
import { MCP_PROTOCOL_VERSION, MCP_RESOURCES, MCP_TOOLS } from "./catalog.js";
import type { ToolContext } from "./context.js";
import { SOROSWAP_ZAP_PAIRS, VANE_ZAPPER_ID, VAULT_ASSETS } from "./params.js";
import { fetchLiveFxSummary } from "./quotes.js";
import {
  toolGetFxRates,
  toolGetProtocol30Status,
  toolGetRiskGraph,
  toolGetSafetyAlerts,
  toolGetUserPosition,
  toolGetVaultExposure,
  toolGetVaultHistory,
  toolListVaults,
  toolPreviewDeposit,
  toolPreviewWithdraw,
  toolQuoteSmartRoute,
} from "./read-tools.js";

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string };
}

/** A tool returns its payload or throws. The message of the error is what the caller reads. */
const TOOL_HANDLERS: Record<string, (ctx: ToolContext) => Promise<unknown>> = {
  list_vaults: toolListVaults,
  get_vault_exposure: toolGetVaultExposure,
  get_user_position: toolGetUserPosition,
  get_safety_alerts: toolGetSafetyAlerts,
  get_risk_graph: toolGetRiskGraph,
  get_vault_history: toolGetVaultHistory,
  preview_deposit: toolPreviewDeposit,
  preview_withdraw: toolPreviewWithdraw,
  quote_smart_route: toolQuoteSmartRoute,
  get_fx_rates: toolGetFxRates,
  get_protocol30_status: toolGetProtocol30Status,
  build_deposit_xdr: toolBuildDepositXdr,
  build_withdraw_xdr: toolBuildWithdrawXdr,
  build_zap_deposit_xdr: toolBuildZapDepositXdr,
};

export async function handleMcpRpcRequest(
  req: JsonRpcRequest,
  env: Record<string, string | undefined> = {},
): Promise<JsonRpcResponse> {
  const id = req?.id ?? null;
  const method = req?.method;
  const rpcUrl = env.SOROBAN_RPC_URL || DEFAULT_RPC_URL;
  const routerId = env.VITE_VANE_ROUTER_ID || env.VANE_ROUTER_ID || DEFAULT_ROUTER_ID;

  if (req?.jsonrpc !== "2.0" || !method) {
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 Request" },
    };
  }

  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false },
        },
        serverInfo: { name: "vane-protocol-mcp", version: "2.0.0" },
      },
    };
  }

  if (method === "notifications/initialized" || method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
  }

  if (method === "resources/list") {
    return { jsonrpc: "2.0", id, result: { resources: MCP_RESOURCES } };
  }

  if (method === "resources/read") {
    const uri = String(req.params?.uri || "");
    try {
      let data: unknown;
      if (uri === "vane://vaults") {
        const list = await Promise.all(
          (["usdc", "xlm", "eur"] as const).map(async (v) => {
            const out = await fetchLiveOnChainExposure(env, v);
            return out.status === 200 ? out.body : { vaultId: v, error: out.body };
          }),
        );
        data = { network: "testnet", vaults: list };
      } else if (uri === "vane://contracts") {
        data = {
          network: "testnet",
          zapperV2: VANE_ZAPPER_ID,
          reflectorOracle: REFLECTOR_ORACLE_ID,
          vaults: {
            usdc: { ...resolveVaultParam("usdc", env), ...VAULT_ASSETS.usdc },
            xlm: { ...resolveVaultParam("xlm", env), ...VAULT_ASSETS.xlm },
            eur: { ...resolveVaultParam("eur", env), ...VAULT_ASSETS.eur },
          },
          swapPairs: SOROSWAP_ZAP_PAIRS,
        };
      } else if (uri === "vane://fx/rates") {
        data = await fetchLiveFxSummary();
      } else {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: `Unknown resource URI: ${uri}` },
        };
      }
      return {
        jsonrpc: "2.0",
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: "application/json",
              text: JSON.stringify(data, null, 2),
            },
          ],
        },
      };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : "Failed to read resource",
        },
      };
    }
  }

  if (method !== "tools/call") {
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  }

  const toolName = String(req.params?.name || "");
  const args = (req.params?.arguments as Record<string, unknown> | undefined) ?? {};

  try {
    const vaultParam = args.vault == null ? undefined : String(args.vault);
    const resolvedVault = resolveVaultParam(vaultParam, env);
    const activeRouterId = resolvedVault.routerId || routerId;
    const handler = Object.hasOwn(TOOL_HANDLERS, toolName) ? TOOL_HANDLERS[toolName] : undefined;
    if (!handler) {
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32602, message: `Unknown tool: ${toolName}` },
      };
    }
    const payload = await handler({
      args,
      env,
      rpcUrl,
      routerId,
      vaultParam,
      resolvedVault,
      activeRouterId,
    });

    return {
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      },
    };
  } catch (err) {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        isError: true,
        content: [
          {
            type: "text",
            text: err instanceof Error ? err.message : "Tool execution failed",
          },
        ],
      },
    };
  }
}
