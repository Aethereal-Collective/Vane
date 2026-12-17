import { describe, expect, it } from "vitest";
import { GET as getRiskGraph } from "../../../api/v1/agent/risk-graph";
import { handleRiskGraphRequest } from "../apiHandlers";

const VALID_TX_HASH = "a".repeat(64);

describe("Vane Live x402 & Horizon Verification Handlers", () => {
  it("returns HTTP 402 without X-PAYMENT header", async () => {
    const res = await handleRiskGraphRequest(null);
    expect(res.status).toBe(402);
    expect(res.headers["X-Payment-Required"]).toBeTruthy();
    const body = res.body as { x402Version: number; asset: string };
    expect(body.x402Version).toBe(1);
    expect(body.asset).toBe("USDC");

    const vercelRes = await getRiskGraph(
      new Request("https://vane.aethereal.top/api/v1/agent/risk-graph")
    );
    expect(vercelRes.status).toBe(402);
    expect(vercelRes.headers.get("X-Payment-Required")).toBeTruthy();
  });

  it("rejects arbitrary or fake non-hex X-PAYMENT proofs with HTTP 402", async () => {
    for (const fake of ["asal123", "stellar-usdc-testnet-proof", "0x1234"]) {
      const res = await handleRiskGraphRequest(fake);
      expect(res.status).toBe(402);
      expect((res.body as { error?: string }).error).toMatch(/64-hex/i);
    }
  });

  it("rejects unconfirmed or failed Horizon transactions with HTTP 402", async () => {
    const notFound = await handleRiskGraphRequest(VALID_TX_HASH, {}, {
      fetchFn: async () => new Response("Not Found", { status: 404 }),
    });
    expect(notFound.status).toBe(402);

    const failedTx = await handleRiskGraphRequest(VALID_TX_HASH, {}, {
      fetchFn: async () =>
        new Response(JSON.stringify({ successful: false, ledger: 123 }), { status: 200 }),
    });
    expect(failedTx.status).toBe(402);
  });

  it("returns HTTP 200 with verified ledger metadata when Horizon confirms a valid TX", async () => {
    const res = await handleRiskGraphRequest(
      VALID_TX_HASH,
      {},
      {
        fetchFn: async () =>
          new Response(
            JSON.stringify({
              successful: true,
              ledger: 6265001,
              created_at: "2026-12-17T03:00:00Z",
              source_account: "GABC123",
            }),
            { status: 200 }
          ),
        loadExposureFn: async () => ({
          status: 200,
          body: {
            vault: "Vane USDC Vault",
            network: "stellar:testnet",
            routerId: "CDHAACJ53BR2Y7AAOM77HACJYKCQULQHDCX6WIJRRGQ2JAV4A6DBDP63",
            latestLedger: 6265001,
            protocolVersion: 30,
            paused: false,
            totalAssetsUsd: 3500,
            idleAssetsUsd: 350,
            idleBufferPct: 10,
            sharePrice: 1,
            highWaterMark: 1,
            blendedApyBps: 683,
            exposures: [],
          },
        }),
      }
    );
    expect(res.status).toBe(200);
    const body = res.body as {
      x402Settled: boolean;
      verifiedOnLedger: number;
      explorerUrl: string;
      profiles: Record<string, unknown>;
    };
    expect(body.x402Settled).toBe(true);
    expect(body.verifiedOnLedger).toBe(6265001);
    expect(body.explorerUrl).toContain(VALID_TX_HASH);
    expect(Object.keys(body.profiles)).toHaveLength(10);
  });
});
