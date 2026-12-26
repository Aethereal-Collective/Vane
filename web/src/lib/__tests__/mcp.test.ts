import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  MCP_PROTOCOL_VERSION,
  MCP_RESOURCES,
  MCP_TOOLS,
  getMcpManifest,
  handleMcpRpcRequest,
} from "../mcpHandler";

describe("Vane Hosted MCP Server", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("exposes discovery manifest with all 14 services and 3 resources", () => {
    const manifest = getMcpManifest();
    expect(manifest.name).toBe("vane-protocol-mcp");
    expect(manifest.version).toBe("2.0.0");
    expect(manifest.protocolVersion).toBe(MCP_PROTOCOL_VERSION);
    expect(manifest.transport).toBe("streamable-http");
    expect(manifest.tools.map((t) => t.name)).toEqual([
      "list_vaults",
      "get_vault_exposure",
      "get_user_position",
      "get_safety_alerts",
      "get_risk_graph",
      "get_vault_history",
      "preview_deposit",
      "preview_withdraw",
      "quote_smart_route",
      "get_fx_rates",
      "get_protocol30_status",
      "build_deposit_xdr",
      "build_withdraw_xdr",
      "build_zap_deposit_xdr",
    ]);
    expect(manifest.resources.map((r) => r.uri)).toEqual([
      "vane://vaults",
      "vane://contracts",
      "vane://fx/rates",
    ]);
  });

  it("handles initialize, ping, tools/list, and resources/list + contracts resource", async () => {
    const initRes = await handleMcpRpcRequest({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
    });
    expect((initRes.result as { protocolVersion: string }).protocolVersion).toBe(
      MCP_PROTOCOL_VERSION
    );

    const pingRes = await handleMcpRpcRequest({
      jsonrpc: "2.0",
      id: 2,
      method: "ping",
    });
    expect(pingRes.result).toEqual({});

    const listRes = await handleMcpRpcRequest({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/list",
    });
    expect((listRes.result as { tools: typeof MCP_TOOLS }).tools).toHaveLength(14);

    const resList = await handleMcpRpcRequest({
      jsonrpc: "2.0",
      id: 31,
      method: "resources/list",
    });
    expect((resList.result as { resources: typeof MCP_RESOURCES }).resources).toHaveLength(3);

    const contractsRes = await handleMcpRpcRequest({
      jsonrpc: "2.0",
      id: 32,
      method: "resources/read",
      params: { uri: "vane://contracts" },
    });
    const contents = (contractsRes.result as { contents: Array<{ text: string }> }).contents;
    expect(contents[0].text).toContain("CBNNCQSF47VCBXU672TW6TZOBQQWM5I55JU33IY7NDMOZSAJDPXQBO2U");
  });

  it("returns JSON-RPC -32601 for unknown methods and -32602 for unknown tools", async () => {
    const badMethod = await handleMcpRpcRequest({
      jsonrpc: "2.0",
      id: 4,
      method: "prompts/list",
    });
    expect(badMethod.error?.code).toBe(-32601);

    const badTool = await handleMcpRpcRequest({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "nonexistent_tool", arguments: {} },
    });
    expect(badTool.error?.code).toBe(-32602);
  });

  it("validates preview_deposit, quote_smart_route, and unsigned XDR builder inputs strictly", async () => {
    const res = await handleMcpRpcRequest({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "preview_deposit", arguments: { amountUsdc: -50 } },
    });
    expect((res.result as { isError: boolean }).isError).toBe(true);

    const badZapQuote = await handleMcpRpcRequest({
      jsonrpc: "2.0",
      id: 61,
      method: "tools/call",
      params: {
        name: "quote_smart_route",
        arguments: { fromAsset: "usdc", toVault: "usdc", amount: 10 },
      },
    });
    expect((badZapQuote.result as { isError: boolean }).isError).toBe(true);

    const badAddr = await handleMcpRpcRequest({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: {
        name: "build_deposit_xdr",
        arguments: { userAddress: "NOT_A_STELLAR_KEY", amountUsdc: 100 },
      },
    });
    expect((badAddr.result as { isError: boolean }).isError).toBe(true);

    const badZapXdr = await handleMcpRpcRequest({
      jsonrpc: "2.0",
      id: 71,
      method: "tools/call",
      params: {
        name: "build_zap_deposit_xdr",
        arguments: {
          userAddress: "NOT_A_STELLAR_KEY",
          fromAsset: "usdc",
          toVault: "xlm",
          amount: 10,
        },
      },
    });
    expect((badZapXdr.result as { isError: boolean }).isError).toBe(true);

    const badWithdraw = await handleMcpRpcRequest({
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: {
        name: "build_withdraw_xdr",
        arguments: {
          userAddress: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
          shares: 0,
        },
      },
    });
    expect((badWithdraw.result as { isError: boolean }).isError).toBe(true);
  });

  it("exposes paymentTxHash on get_risk_graph and partnerId on build_withdraw_xdr schemas", () => {
    const riskGraphTool = MCP_TOOLS.find((t) => t.name === "get_risk_graph");
    expect(riskGraphTool?.inputSchema.properties).toHaveProperty("paymentTxHash");
    const withdrawTool = MCP_TOOLS.find((t) => t.name === "build_withdraw_xdr");
    expect(withdrawTool?.inputSchema.properties).toHaveProperty("partnerId");
  });
});
