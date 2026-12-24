import { describe, expect, it } from "vitest";
import { applySlippageBps, VANE_TESTNET_VAULTS, VaneClient } from "./client";
import { buildVaneWidgetUrl, createVaneWidgetIframeHtml } from "./widget";

describe("@vane/sdk", () => {
  it("computes slippage bounds safely with 1 stroop floor", () => {
    expect(applySlippageBps(1_000_0000000n, 50)).toBe(995_0000000n);
    expect(applySlippageBps(100n, 50)).toBe(99n);
    expect(applySlippageBps(1n, 50)).toBe(1n);
    expect(applySlippageBps(0n, 50)).toBe(0n);
  });

  it("initializes VaneClient with network defaults", () => {
    const client = new VaneClient({
      network: "testnet",
      routerId: VANE_TESTNET_VAULTS.usdc.routerId,
      partnerId: 1042,
    });
    expect(client.network).toBe("testnet");
    expect(client.partnerId).toBe(1042);
    expect(client.rpcUrl).toContain("soroban-testnet.stellar.org");
  });

  it("exposes 3 isolated live multi-vault presets", () => {
    const vaults = Object.values(VANE_TESTNET_VAULTS);
    expect(vaults).toHaveLength(3);
    const routers = new Set(vaults.map((v) => v.routerId));
    const assets = new Set(vaults.map((v) => v.assetId));
    expect(routers.size).toBe(3);
    expect(assets.size).toBe(3);
    for (const v of vaults) {
      expect(v.routerId.startsWith("C")).toBe(true);
      expect(v.assetId.startsWith("C")).toBe(true);
    }
  });

  it("builds Partner Widget URL and iframe markup", () => {
    const url = buildVaneWidgetUrl({
      partnerId: 1042,
      theme: "dark",
      defaultAmount: 250,
      compact: true,
    });
    expect(url).toBe("https://vane.aethereal.top/vaults?partner=1042&theme=dark&amount=250&compact=1");
    const html = createVaneWidgetIframeHtml({ partnerId: 1042 });
    expect(html).toContain("https://vane.aethereal.top/vaults?partner=1042");
  });
});
