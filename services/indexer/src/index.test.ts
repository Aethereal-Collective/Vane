import { describe, expect, it } from "vitest";
import { normalizeProtocolTag, parseLlamaPools } from "./defillama";
import { computeWeightedApyBps, handleIndexerRequest, isValidPaymentProof } from "./index";
import { MemorySnapshotStore } from "./storage";

describe("Vane Indexer & DefiLlama TVL Feed", () => {
  it("normalizes Stellar pool TVL from DefiLlama and computes weighted APY", () => {
    expect(normalizeProtocolTag("blend-pools-v2")).toBe("blend");
    expect(normalizeProtocolTag("soroswap-amm")).toBe("soroswap");
    expect(normalizeProtocolTag("unknown-dex")).toBeNull();

    const rows = parseLlamaPools(
      [
        { chain: "Stellar", project: "blend-pools-v2", symbol: "USDC", tvlUsd: 21_400_000, apy: 7.45 },
        { chain: "Ethereum", project: "blend", symbol: "USDC", tvlUsd: 99_000_000, apy: 12.0 },
      ],
      1_700_000_000
    );
    const blend = rows.find((r) => r.protocolTag === "blend");
    expect(blend?.poolTvlUsd).toBe(21_400_000);
    expect(blend?.apyBps).toBe(745);
    expect(blend?.source).toBe("defillama");
    expect(rows).toHaveLength(1); // Nothing is made up for venues the index does not list.

    const apy = computeWeightedApyBps(
      [
        { status: "Active", apyBps: 720, realAssets: 500 },
        { status: "Active", apyBps: 840, realAssets: 500 },
        { status: "Impaired", apyBps: 2000, realAssets: 1000 },
      ],
      1000
    );
    expect(apy).toBe(702);
  });

  it("serves /health, /v1/*, and production /api/v1/* x402 endpoints", async () => {
    const store = new MemorySnapshotStore();
    const now = Math.floor(Date.now() / 1000);
    await store.insertVaultSnapshot({
      ts: now - 3600,
      ledger: 6200000,
      totalAssetsUsd: 3500,
      idleAssetsUsd: 350,
      sharePrice: 1.0012,
      highWaterMark: 1.0012,
      blendedApyBps: 715,
      paused: false,
    });
    await store.upsertVenueTvl(
      parseLlamaPools([{ chain: "Stellar", project: "blend-pools-v2", symbol: "USDC", tvlUsd: 5, apy: 1 }], now)
    );
    await store.upsertEvents([
      {
        id: "ev-1",
        eventType: "Deposited",
        ledger: 6200001,
        ts: new Date(now * 1000).toISOString(),
        txHash: "abc123",
        summary: "$500.00 USDC deposited",
        amountUsd: 500,
      },
    ]);

    const hRes = await handleIndexerRequest(new Request("https://idx.vane.test/health"), store);
    expect(hRes.status).toBe(200);
    expect(hRes.headers.get("Access-Control-Allow-Origin")).toBe("*");

    const histRes = await handleIndexerRequest(new Request("https://idx.vane.test/v1/history?days=7"), store);
    expect(((await histRes.json()) as { points: unknown[] }).points).toHaveLength(1);

    const tvlRes = await handleIndexerRequest(new Request("https://idx.vane.test/v1/venues/tvl"), store);
    expect(((await tvlRes.json()) as { venues: unknown[] }).venues).toHaveLength(1);

    const expRes = await handleIndexerRequest(
      new Request("https://idx.vane.test/api/v1/vault/exposure"),
      store,
      "CCSONVVM4CP2762BDYWJIBLOJV2DM7SGCNWW6Z3UVNFQ6OWUDF4ZOG6B"
    );
    expect(expRes.status).toBe(200);
    const expBody = (await expRes.json()) as { exposures: unknown[]; blendedApyBps: number };
    expect(expBody.exposures).toHaveLength(1);
    expect(expBody.blendedApyBps).toBe(715);

    // x402 gate rejects missing/invalid/bypass proofs, accepts 64-hex tx hash
    const r402 = await handleIndexerRequest(new Request("https://idx.vane.test/api/v1/agent/risk-graph"), store);
    expect(r402.status).toBe(402);
    expect(isValidPaymentProof("bad-proof")).toBe(false);
    expect(isValidPaymentProof("stellar-usdc-testnet-proof")).toBe(false);
    expect(isValidPaymentProof("a".repeat(64))).toBe(true);

    const emptyStore = new MemorySnapshotStore();
    const emptyExp = await handleIndexerRequest(new Request("https://idx.vane.test/api/v1/vault/exposure"), emptyStore);
    expect(emptyExp.status).toBe(503);

    let paidAt = new Date().toISOString();
    const fakeHorizon = async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.endsWith("/operations?limit=20")) {
        return new Response(
          JSON.stringify({
            _embedded: {
              records: [
                {
                  type: "payment",
                  to: "GDKGQ63QUJY5YJMCXJLQQN4HOMQ2XSL5NVYZZXL4YJSPWBEVHEGFXBCL",
                  amount: "0.0100000",
                  asset_type: "native",
                },
              ],
            },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ successful: true, created_at: paidAt }), { status: 200 });
    };

    const r200 = await handleIndexerRequest(
      new Request("https://idx.vane.test/api/v1/agent/risk-graph", {
        headers: { "X-PAYMENT": "a".repeat(64) },
      }),
      store,
      "",
      "testnet",
      { fetchFn: fakeHorizon }
    );
    expect(r200.status).toBe(200);

    const rReplay = await handleIndexerRequest(
      new Request("https://idx.vane.test/api/v1/agent/risk-graph", {
        headers: { "X-PAYMENT": "a".repeat(64) },
      }),
      store,
      "",
      "testnet",
      { fetchFn: fakeHorizon }
    );
    expect(rReplay.status).toBe(402);

    const pay = (hash: string) =>
      handleIndexerRequest(
        new Request("https://idx.vane.test/api/v1/agent/risk-graph", { headers: { "X-PAYMENT": hash } }),
        store,
        "",
        "testnet",
        { fetchFn: fakeHorizon }
      );
    const race = await Promise.all([pay("b".repeat(64)), pay("B".repeat(64))]);
    expect(race.map((x) => x.status).sort()).toEqual([200, 402]);
    paidAt = new Date(Date.now() - 90_000_000).toISOString();
    expect((await pay("c".repeat(64))).status).toBe(402);
  });
});
