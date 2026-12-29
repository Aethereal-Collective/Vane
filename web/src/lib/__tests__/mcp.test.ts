import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  MCP_PROTOCOL_VERSION,
  MCP_RESOURCES,
  MCP_TOOLS,
  getMcpManifest,
  handleMcpRpcRequest,
  minimumStroops,
  parseSlippageBps,
} from "../mcpHandler";
import { parseVaultKey, unknownVaultResponse } from "../apiHandlers";
import { swapPayout } from "../smartRouter";

describe("Vane Hosted MCP Server", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("refuses unknown vaults instead of answering for another one", async () => {
    expect(parseVaultKey(undefined)).toBeUndefined();
    expect(["vUSDC", "XLM", " eurc "].map((v) => parseVaultKey(v))).toEqual(["usdc", "xlm", "eur"]);
    expect(() => parseVaultKey("btc")).toThrow(/Unknown vault/);
    expect(unknownVaultResponse("btc")?.status).toBe(400);
    expect(unknownVaultResponse("vusdc")).toBeNull();

    const call = (name: string, args: Record<string, unknown>) =>
      handleMcpRpcRequest({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
    const bad = (await call("get_vault_exposure", { vault: "btc" })).result as { isError?: boolean };
    expect(bad.isError).toBe(true);
    const noTarget = (await call("quote_smart_route", { fromAsset: "xlm", amount: 1 })).result as {
      isError?: boolean;
      content: Array<{ text: string }>;
    };
    expect(noTarget.content[0].text).toMatch(/toVault is required/);
    expect((await handleMcpRpcRequest(null as never)).error?.code).toBe(-32600);
  });

  it("never builds a transaction without a sane minimum", () => {
    expect(parseSlippageBps(undefined)).toBe(50);
    for (const bad of [0, -5, 2001, 10_000, 1.5, "abc"]) {
      expect(() => parseSlippageBps(bad)).toThrow(/slippageBps/);
    }
    expect(minimumStroops(undefined, "minSharesOut", 1_000_000n)).toBe(995_000n);
    expect(minimumStroops("2.5", "minSharesOut", 0n)).toBe(25_000_000n);
    for (const bad of [0, -1, "abc", NaN]) {
      expect(() => minimumStroops(bad, "minSharesOut", 1n)).toThrow(/positive/);
    }
  });

  it("reads the swap payout from the network result and refuses to guess", () => {
    // Testnet transaction 9feb9932470d611e56ef8b6a99b0106b99fe18c2131324796bc929fef01d48f0
    expect(swapPayout("AAAAAAAAAGQAAAAAAAAAAQAAAAAAAAANAAAAAAAAAAEAAAACTNH23vuiN+7Lxf7+JZ+J68S17dSRFr61U2xANPxI1j8AAAABVVNEQwAAAABCPn0F8uyvv+wZKyFaPxvpau242OcCVKvjQT4CB95WsgAAAAAIOsb7AAAAAAAAAAAFSMG1AAAAADOx7zY7N0DGPCWphpiFUfatuUCHI9HqrlSe8oS4lAWNAAAAAVVTREMAAAAAQj59BfLsr7/sGSshWj8b6WrtuNjnAlSr40E+AgfeVrIAAAAACDrG+wAAAAA=")).toBe(138_069_755);
    expect(swapPayout("AAAA")).toBeNull();
    expect(swapPayout(undefined)).toBeNull();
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
    expect(contents[0].text).toContain("CBNGQQMKT4TV76SXFQHWBNXKPDGLBT5GVOT72RSPDMY2MCA27T7OBHB7");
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
