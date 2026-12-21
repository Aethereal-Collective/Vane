import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  MCP_PROTOCOL_VERSION,
  MCP_TOOLS,
  getMcpManifest,
  handleMcpRpcRequest,
} from "../mcpHandler";

describe("Vane Hosted MCP Server", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("exposes discovery manifest with all 5 Protocol 30 & vault tools", () => {
    const manifest = getMcpManifest();
    expect(manifest.name).toBe("vane-protocol-mcp");
    expect(manifest.protocolVersion).toBe(MCP_PROTOCOL_VERSION);
    expect(manifest.transport).toBe("streamable-http");
    expect(manifest.tools.map((t) => t.name)).toEqual([
      "get_vault_exposure",
      "get_safety_alerts",
      "get_vault_history",
      "preview_deposit",
      "get_protocol30_status",
      "build_deposit_xdr",
      "build_withdraw_xdr",
    ]);
  });

  it("handles initialize, ping, and tools/list", async () => {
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
    expect((listRes.result as { tools: typeof MCP_TOOLS }).tools).toHaveLength(7);
  });

  it("returns JSON-RPC -32601 for unknown methods and -32602 for unknown tools", async () => {
    const badMethod = await handleMcpRpcRequest({
      jsonrpc: "2.0",
      id: 4,
      method: "resources/list",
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

  it("validates preview_deposit and unsigned XDR builder inputs strictly", async () => {
    const res = await handleMcpRpcRequest({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "preview_deposit", arguments: { amountUsdc: -50 } },
    });
    expect((res.result as { isError: boolean }).isError).toBe(true);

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
});
