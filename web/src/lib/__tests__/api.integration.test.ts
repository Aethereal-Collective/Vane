import { describe, expect, it } from "vitest";
import { GET as getExposure } from "../../../api/v1/vault/exposure";
import { GET as getRiskGraph } from "../../../api/v1/agent/risk-graph";
import { buildExposureResponse, buildRiskGraphResponse } from "../apiHandlers";

describe("Vane REST & x402 API Handlers (CI-Safe + Vercel Functions)", () => {
  it("exposure handler & Vercel GET function return HTTP 200 with 10 exposures and zero XLM", async () => {
    const res = buildExposureResponse();
    expect(res.status).toBe(200);
    expect(res.body.vault).toBe("Vane USDC Vault");
    expect(res.body.totalAssetsUsd).toBeGreaterThan(0);
    expect(Array.isArray(res.body.exposures)).toBe(true);
    expect(res.body.exposures).toHaveLength(10);
    expect(JSON.stringify(res.body)).not.toMatch(/\b(v?xlm)\b/i);

    const vercelRes = getExposure();
    expect(vercelRes.status).toBe(200);
    const vercelBody = await vercelRes.json();
    expect(vercelBody.exposures).toHaveLength(10);
  });

  it("risk-graph handler & Vercel GET function return HTTP 402 without X-PAYMENT proof", () => {
    const res = buildRiskGraphResponse(null);
    expect(res.status).toBe(402);
    expect(res.headers["X-Payment-Required"]).toBeTruthy();
    const body = res.body as { x402Version: number; asset: string };
    expect(body.x402Version).toBe(1);
    expect(body.asset).toBe("USDC");

    const vercelRes = getRiskGraph(new Request("https://vane.vercel.app/api/v1/agent/risk-graph"));
    expect(vercelRes.status).toBe(402);
    expect(vercelRes.headers.get("X-Payment-Required")).toBeTruthy();
  });

  it("risk-graph handler & Vercel GET function return HTTP 200 when X-PAYMENT is provided", async () => {
    const res = buildRiskGraphResponse("stellar-usdc-testnet-proof");
    expect(res.status).toBe(200);
    expect((res.body as { x402Settled: boolean }).x402Settled).toBe(true);
    expect(Object.keys((res.body as { profiles: Record<string, unknown> }).profiles)).toHaveLength(
      10
    );

    const vercelRes = getRiskGraph(
      new Request("https://vane.vercel.app/api/v1/agent/risk-graph", {
        headers: { "X-PAYMENT": "stellar-usdc-testnet-proof" },
      })
    );
    expect(vercelRes.status).toBe(200);
    const vercelBody = await vercelRes.json();
    expect(vercelBody.x402Settled).toBe(true);
  });
});
