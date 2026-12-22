import { describe, expect, it } from "vitest";
import { applySlippageBps, VaneClient } from "./client";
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
      routerId: "CCSONVVM4CP2762BDYWJIBLOJV2DM7SGCNWW6Z3UVNFQ6OWUDF4ZOG6B",
      partnerId: 1042,
    });
    expect(client.network).toBe("testnet");
    expect(client.partnerId).toBe(1042);
    expect(client.rpcUrl).toContain("soroban-testnet.stellar.org");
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
