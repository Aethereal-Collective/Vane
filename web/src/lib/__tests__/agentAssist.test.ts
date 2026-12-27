import { describe, expect, it, vi } from "vitest";
import { AGENT_STARTER_PROMPTS, runVaneAgentTurn, type McpTransport } from "../agentAssist";

function createMockMcp(): McpTransport {
  return vi.fn(async (toolName: string, args: Record<string, unknown>) => {
    switch (toolName) {
      case "list_vaults":
        return { vaults: [{ id: "usdc" }, { id: "xlm" }, { id: "eur" }] };
      case "get_vault_exposure":
        if (args.vault === "eur") return { blendedApyBps: 626, totalAssets: 0.32 };
        if (args.vault === "usdc") return { blendedApyBps: 9, totalAssets: 46008.09 };
        return { blendedApyBps: 349, totalAssets: 12171.92 };
      case "get_safety_alerts":
        return { alerts: [{ title: "Blend V2 WindDown (97.97% util)", severity: "warning" }] };
      case "get_protocol30_status":
        return { cap87PqGuardianNonce: 8, timelockSeconds: 86400, contractTtlMinDays: 29.4 };
      case "quote_smart_route":
        return {
          routeLabel: "2-Hop Soroswap",
          estimatedSharesOut: 12.3456,
          priceImpactPct: 0.42,
        };
      case "preview_deposit":
        return { estimatedShares: 44.8123, sharePrice: 1.1157 };
      case "preview_withdraw":
        return { estimatedAssetsOut: 11.1573 };
      case "get_user_position":
        return { shares: 10.5, assetsValue: 11.7149 };
      default:
        return {};
    }
  });
}

describe("Vane Agent MCP Assistant (agentAssist.ts)", () => {
  it("exports 4 concise starter prompts", () => {
    expect(AGENT_STARTER_PROMPTS).toHaveLength(4);
  });

  it("compares live vault yields via list_vaults + get_vault_exposure", async () => {
    const mcpCall = createMockMcp();
    const reply = await runVaneAgentTurn("Compare live vault yields", {
      activeVaultId: "xlm",
      walletAddr: "",
      mcpCall,
    });
    expect(reply.text).toContain("vEUR");
    expect(reply.text).toContain("6.26%");
    expect(reply.toolTraces.map((t) => t.tool)).toContain("list_vaults");
    expect(reply.actions.map((a) => a.kind)).toContain("open_vault");
  });

  it("runs live safety & CAP-87 PQ check", async () => {
    const mcpCall = createMockMcp();
    const reply = await runVaneAgentTurn("Run live safety & PQ check", {
      activeVaultId: "xlm",
      walletAddr: "",
      mcpCall,
    });
    expect(reply.text).toContain("ML-DSA-65");
    expect(reply.text).toContain("nonce #8");
    expect(reply.actions[0].kind).toBe("open_risk");
  });

  it("quotes cross-asset Zap and returns 1-click prefill_deposit action", async () => {
    const mcpCall = createMockMcp();
    const reply = await runVaneAgentTurn("Quote 25 XLM to vUSDC Zap", {
      activeVaultId: "xlm",
      walletAddr: "",
      mcpCall,
    });
    expect(reply.text).toContain("2-Hop Soroswap");
    expect(reply.text).toContain("12.3456 vUSDC");
    expect(reply.actions[0]).toMatchObject({
      kind: "prefill_deposit",
      vaultId: "usdc",
      payAsset: "xlm",
      amount: "25",
    });
  });

  it("previews direct deposit & withdraw in EN and Indonesian", async () => {
    const mcpCall = createMockMcp();
    const dep = await runVaneAgentTurn("depo 50 xlm", {
      activeVaultId: "xlm",
      walletAddr: "",
      mcpCall,
    });
    expect(dep.text).toContain("44.8123 vXLM");
    expect(dep.actions[0].kind).toBe("prefill_deposit");

    const wd = await runVaneAgentTurn("tarik 10 vusdc", {
      activeVaultId: "xlm",
      walletAddr: "",
      mcpCall,
    });
    expect(wd.text).toContain("11.1573 USDC");
    expect(wd.actions[0]).toMatchObject({ kind: "prefill_withdraw", vaultId: "usdc", amount: "10" });
  });

  it("handles wallet position check (disconnected vs connected) and protocol fallback", async () => {
    const mcpCall = createMockMcp();
    const disconn = await runVaneAgentTurn("Check my vault position", {
      activeVaultId: "xlm",
      walletAddr: "",
      mcpCall,
    });
    expect(disconn.actions[0].kind).toBe("connect_wallet");

    const conn = await runVaneAgentTurn("Check my vault position", {
      activeVaultId: "xlm",
      walletAddr: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
      mcpCall,
    });
    expect(conn.text).toContain("10.5000 shares");
    expect(conn.toolTraces).toHaveLength(3);

    const help = await runVaneAgentTurn("Halo apa itu Vane?", {
      activeVaultId: "xlm",
      walletAddr: "",
      mcpCall,
    });
    expect(help.text).toContain("14-tool Stellar MCP server");
    expect(help.text).not.toContain("—");
  });
});
