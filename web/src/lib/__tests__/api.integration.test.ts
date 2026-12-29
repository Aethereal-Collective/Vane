import { describe, expect, it } from "vitest";
import { GET as getRiskGraph } from "../../../api/v1/agent/risk-graph";
import { buildSafetyAlertsReport, handleRiskGraphRequest } from "../apiHandlers";

const VALID_TX_HASH = "a".repeat(64);
const PAY_TO = "GDKGQ63QUJY5YJMCXJLQQN4HOMQ2XSL5NVYZZXL4YJSPWBEVHEGFXBCL";

function makeExposurePayload() {
  return {
    status: 200 as const,
    body: {
      vault: "Vane USDC Vault",
      network: "stellar:testnet",
      routerId: "CCVMOEM3VGAZXD37PCP25OXACNH3AEMTMQ353RS33RN3GJJ4VP276MQC",
      latestLedger: 6265001,
      protocolVersion: 30,
      paused: false,
      totalAssetsUsd: 3500,
      idleAssetsUsd: 350,
      idleBufferPct: 10,
      targetBufferPct: 10,
      sharePrice: 1,
      highWaterMark: 1,
      blendedApyBps: 683,
      exposures: [
        {
          protocol: "Blend FixedV2 Pool",
          tag: "blend",
          executionMode: "live-cpi" as const,
          tier: "TIER A" as const,
          grade: "A-",
          status: "Active",
          apyBps: 720,
          utilizationBps: 9766,
          backstopBps: 458,
          allocationPct: 25,
          capPct: 25,
          realAssetsUsd: 900,
          poolTvlUsd: 20_000_000,
          adapterId: "CD3ULDMBUDKXQLSRXPI3HJVAX576DCYZD4HNWCZKU7ZBR2Y3BJPQBJLQ",
        },
      ],
    },
  };
}

describe("Vane Live x402 & Horizon Verification Handlers", () => {
  it("returns HTTP 402 without X-PAYMENT header", async () => {
    const res = await handleRiskGraphRequest(null);
    expect(res.status).toBe(402);
    expect(res.headers["X-Payment-Required"]).toBeTruthy();
    const body = res.body as { x402Version: number; payTo: string };
    expect(body.x402Version).toBe(1);
    expect(body.payTo).toBe(PAY_TO);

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

  it("rejects unconfirmed, failed, or non-paying Horizon transactions with HTTP 402", async () => {
    const notFound = await handleRiskGraphRequest(VALID_TX_HASH, {}, {
      spentSet: new Set(),
      fetchFn: async () => new Response("Not Found", { status: 404 }),
    });
    expect(notFound.status).toBe(402);

    const failedTx = await handleRiskGraphRequest(VALID_TX_HASH, {}, {
      spentSet: new Set(),
      fetchFn: async () =>
        new Response(JSON.stringify({ successful: false, ledger: 123 }), { status: 200 }),
    });
    expect(failedTx.status).toBe(402);

    const wrongRecipient = await handleRiskGraphRequest(VALID_TX_HASH, {}, {
      spentSet: new Set(),
      fetchFn: async (input) => {
        const url = String(input);
        if (url.endsWith("/operations?limit=20")) {
          return new Response(
            JSON.stringify({
              _embedded: {
                records: [
                  { type: "payment", to: "GOTHER", amount: "1.0", asset_type: "native" },
                ],
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ successful: true, ledger: 6265001 }), { status: 200 });
      },
    });
    expect(wrongRecipient.status).toBe(402);
    expect((wrongRecipient.body as { error?: string }).error).toMatch(/qualifying/i);

    const spoofedUsdc = await handleRiskGraphRequest(VALID_TX_HASH, {}, {
      spentSet: new Set(),
      fetchFn: async (input) => {
        const url = String(input);
        if (url.endsWith("/operations?limit=20")) {
          return new Response(
            JSON.stringify({
              _embedded: {
                records: [
                  {
                    type: "payment",
                    to: PAY_TO,
                    amount: "5.0",
                    asset_type: "credit_alphanum4",
                    asset_code: "USDC",
                    asset_issuer: "GFAKEISSUER00000000000000000000000000000000000000000000",
                  },
                ],
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ successful: true, ledger: 6265001 }), { status: 200 });
      },
    });
    expect(spoofedUsdc.status).toBe(402);
    expect((spoofedUsdc.body as { error?: string }).error).toMatch(/qualifying/i);
  });

  it("sells one answer for parallel requests and keeps the proof when data is down", async () => {
    const spentSet = new Set<string>();
    const fetchFn = async (input: RequestInfo | URL) =>
      new Response(
        JSON.stringify(
          String(input).endsWith("/operations?limit=20")
            ? {
                _embedded: {
                  records: [{ type: "payment", to: PAY_TO, amount: "0.01", asset_type: "native" }],
                },
              }
            : { successful: true, ledger: 6265001 }
        ),
        { status: 200 }
      );
    const down = await handleRiskGraphRequest(VALID_TX_HASH, {}, {
      spentSet,
      fetchFn,
      loadExposureFn: async () => ({ status: 503, body: { error: "x", detail: "x", routerId: "x" } }),
    });
    expect(down.status).toBe(503);
    expect(spentSet.size).toBe(0);

    const both = await Promise.all(
      [1, 2].map(() =>
        handleRiskGraphRequest(VALID_TX_HASH, {}, {
          spentSet,
          fetchFn,
          loadExposureFn: async () => makeExposurePayload(),
        })
      )
    );
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it("blocks replay across separate serverless instances via async replayStore", async () => {
    const sharedStore = new Map<string, number>();
    const replayStore = {
      async has(hash: string) {
        return sharedStore.has(hash);
      },
      async add(hash: string) {
        sharedStore.set(hash, Date.now());
      },
    };
    const mockFetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/operations?limit=20")) {
        return new Response(
          JSON.stringify({
            _embedded: {
              records: [{ type: "payment", to: PAY_TO, amount: "0.01", asset_type: "native" }],
            },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ successful: true, ledger: 6265001 }), { status: 200 });
    };

    const first = await handleRiskGraphRequest(VALID_TX_HASH, {}, {
      replayStore,
      spentSet: new Set<string>(),
      fetchFn: mockFetch,
      loadExposureFn: async () => makeExposurePayload(),
    });
    expect(first.status).toBe(200);

    // Simulate a second cold lambda instance with an empty in-memory spentSet
    const second = await handleRiskGraphRequest(VALID_TX_HASH, {}, {
      replayStore,
      spentSet: new Set<string>(),
      fetchFn: mockFetch,
      loadExposureFn: async () => makeExposurePayload(),
    });
    expect(second.status).toBe(402);
    expect((second.body as { error?: string }).error).toMatch(/replay/i);
  });

  it("returns HTTP 200 with dynamic live profiles for qualifying payment TX and blocks replay", async () => {
    const spentSet = new Set<string>();
    const deps = {
      spentSet,
      fetchFn: async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/operations?limit=20")) {
          return new Response(
            JSON.stringify({
              _embedded: {
                records: [
                  {
                    type: "payment",
                    to: PAY_TO,
                    amount: "0.0100000",
                    asset_type: "native",
                  },
                ],
              },
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            successful: true,
            ledger: 6265001,
            created_at: new Date().toISOString(),
            source_account: "GABC123",
          }),
          { status: 200 }
        );
      },
      loadExposureFn: async () => makeExposurePayload(),
    };

    const res = await handleRiskGraphRequest(VALID_TX_HASH, {}, deps);
    expect(res.status).toBe(200);
    const body = res.body as {
      x402Settled: boolean;
      paidTo: string;
      paidAmount: string;
      verifiedOnLedger: number;
      explorerUrl: string;
      profiles: Record<string, { stack: Array<{ detail: string }> }>;
    };
    expect(body.x402Settled).toBe(true);
    expect(body.paidTo).toBe(PAY_TO);
    expect(body.paidAmount).toBe("0.0100000");
    expect(body.verifiedOnLedger).toBe(6265001);
    expect(body.explorerUrl).toContain(VALID_TX_HASH);
    expect(body.profiles.blend.stack[2].detail).toContain("4.58% live backstop");

    // Second request with the same TX hash must be rejected by replay protection
    const replay = await handleRiskGraphRequest(VALID_TX_HASH, {}, deps);
    expect(replay.status).toBe(402);
    expect((replay.body as { error?: string }).error).toMatch(/replay/i);
  });

  it("builds safety alert reports with WindDown isolation and role-separation flags", () => {
    const report = buildSafetyAlertsReport({
      routerId: "CD53S3NRWKAD3H55JP3BHFDNC2WI2Q7YDEL5DYB22FD4PGBNEU4RQY2G",
      latestLedger: 6347000,
      paused: false,
      lastRebalanceTs: 1797750000,
      isolatedVenues: ["Blend FixedV2 Pool (WindDown)"],
      pendingTimelocks: [],
      roles: {
        owner: "GDKGQ63QUJY5YJMCXJLQQN4HOMQ2XSL5NVYZZXL4YJSPWBEVHEGFXBCL",
        curator: "GDKGQ63QUJY5YJMCXJLQQN4HOMQ2XSL5NVYZZXL4YJSPWBEVHEGFXBCL",
        allocator: "GDKGQ63QUJY5YJMCXJLQQN4HOMQ2XSL5NVYZZXL4YJSPWBEVHEGFXBCL",
        guardian: "GDKGQ63QUJY5YJMCXJLQQN4HOMQ2XSL5NVYZZXL4YJSPWBEVHEGFXBCL",
      },
    });
    expect(report.mainnetReadiness.roleMultisigSeparated).toBe(false);
    expect(report.mainnetReadiness.externalAuditCompleted).toBe(false);
    expect(report.alerts[0].severity).toBe("warning");
    expect(report.alerts[0].title).toContain("Blend FixedV2 Pool");

    const depegReport = buildSafetyAlertsReport({
      routerId: "CD53S3NRWKAD3H55JP3BHFDNC2WI2Q7YDEL5DYB22FD4PGBNEU4RQY2G",
      latestLedger: 6347000,
      paused: false,
      lastRebalanceTs: 1797750000,
      isolatedVenues: [],
      pendingTimelocks: [],
      pegGuard: {
        priceUsd: 0.96,
        twapUsd: 0.99,
        updatedAt: 1797750000,
        ageSecs: 60,
        healthy: false,
        reason: "USDC spot $0.9600 breached $0.985-$1.015 peg band.",
      },
      roles: {
        owner: "G1",
        curator: "G2",
        allocator: "G3",
        guardian: "G4",
      },
    });
    expect(depegReport.alerts[0].severity).toBe("critical");
    expect(depegReport.alerts[0].title).toContain("USDC peg guard");

    const ttlReport = buildSafetyAlertsReport({
      routerId: "CDRPZKBMZJLTUBT7HAPZPFET5BPCZCDBDUWWSUGHMAFESJOFIWGPGI5R",
      latestLedger: 6371000,
      paused: false,
      lastRebalanceTs: 1797880000,
      isolatedVenues: [],
      pendingTimelocks: [],
      ttlHealth: {
        minRemainingLedgers: 20_000,
        minRemainingDays: 1.2,
        checkedContracts: 6,
        healthy: false,
      },
      roles: {
        owner: "G1",
        curator: "G2",
        allocator: "G3",
        guardian: "G4",
      },
    });
    expect(ttlReport.alerts[0].severity).toBe("critical");
    expect(ttlReport.alerts[0].title).toContain("TTL");

    const clawbackRiskReport = buildSafetyAlertsReport({
      routerId: "CDRPZKBMZJLTUBT7HAPZPFET5BPCZCDBDUWWSUGHMAFESJOFIWGPGI5R",
      latestLedger: 6371000,
      paused: false,
      lastRebalanceTs: 1797880000,
      isolatedVenues: [],
      pendingTimelocks: [],
      issuerFlags: [
        {
          assetSymbol: "XLM",
          issuer: null,
          isNative: true,
          authRequired: false,
          authRevocable: false,
          authImmutable: true,
          authClawbackEnabled: false,
          clawbackSafe: true,
        },
        {
          assetSymbol: "USDC",
          issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
          isNative: false,
          authRequired: false,
          authRevocable: true,
          authImmutable: false,
          authClawbackEnabled: true,
          clawbackSafe: false,
        },
      ],
      roles: {
        owner: "G1",
        curator: "G2",
        allocator: "G3",
        guardian: "G4",
      },
    });
    expect(clawbackRiskReport.alerts[0].severity).toBe("critical");
    expect(clawbackRiskReport.alerts[0].title).toContain("clawback");

    const clawbackSafeReport = buildSafetyAlertsReport({
      routerId: "CDRPZKBMZJLTUBT7HAPZPFET5BPCZCDBDUWWSUGHMAFESJOFIWGPGI5R",
      latestLedger: 6371000,
      paused: false,
      lastRebalanceTs: 1797880000,
      isolatedVenues: [],
      pendingTimelocks: [],
      issuerFlags: [
        {
          assetSymbol: "XLM",
          issuer: null,
          isNative: true,
          authRequired: false,
          authRevocable: false,
          authImmutable: true,
          authClawbackEnabled: false,
          clawbackSafe: true,
        },
        {
          assetSymbol: "USDC",
          issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
          isNative: false,
          authRequired: false,
          authRevocable: true,
          authImmutable: false,
          authClawbackEnabled: false,
          clawbackSafe: true,
        },
      ],
      roles: {
        owner: "G1",
        curator: "G2",
        allocator: "G3",
        guardian: "G4",
      },
    });
    expect(clawbackSafeReport.alerts[0].severity).toBe("info");
    expect(clawbackSafeReport.issuerFlags).toHaveLength(2);
  });
});
