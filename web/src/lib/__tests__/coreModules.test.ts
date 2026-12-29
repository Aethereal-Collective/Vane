import { sdexImpactBps } from "../smartRouter";
import { runVaneAgentTurn } from "../agentAssist";
import { buildSafetyAlertsReport } from "../apiHandlers";
import { formatInDisplayCurrency } from "../currency";
import { isU64 } from "../mcpHandler";
import { overLimit } from "../rateLimit";
import { cleanAmountInput } from "../utils";
import { describe, expect, it, vi } from "vitest";
import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";

vi.mock("../wallet", () => ({
  signTransactionXdr: vi.fn(),
  getActiveWalletAddress: vi.fn(),
  getWalletNetworkPassphrase: vi.fn(),
}));
import {
  NATIVE_XLM_TESTNET_SAC,
  NETWORK_CONFIG,
  SCALE,
  SOROSWAP_ZAP_PAIRS,
  VANE_CONTRACTS,
  VANE_ZAPPER_ID,
  VAULT_LIST,
  VAULTS,
  getZapPairId,
} from "../config";
import {
  EASE_DRAWER,
  EASE_IN,
  EASE_IN_OUT,
  EASE_OUT,
  EASE_OUT_CSS,
  SPRING_GLIDE,
  SPRING_LAYOUT,
  SPRING_MORPH,
  SPRING_MOUSE,
  SPRING_PANEL,
  SPRING_PRESS,
  SPRING_SWAP,
} from "../ease";
import { buildLiveRiskProfile, getRiskProfile, RISK_GRAPH_PROFILES } from "../riskGraph";
import { buildPath, parsePathname, routeTitle } from "../router";
import {
  encodePartnerMuxedAddress,
  getActiveVault,
  getActiveVaultId,
  setActiveVaultId,
} from "../stellar";
import { cn } from "../utils";

describe("config.ts registry & zap pairs", () => {
  it("defines all 3 isolated vaults with distinct routers and SAC assets", () => {
    expect(VAULT_LIST).toHaveLength(3);
    const routers = new Set(VAULT_LIST.map((v) => v.routerId));
    const assets = new Set(VAULT_LIST.map((v) => v.assetId));
    expect(routers.size).toBe(3);
    expect(assets.size).toBe(3);
    expect(VAULTS.xlm.assetId).toBe(NATIVE_XLM_TESTNET_SAC);
    expect(SCALE).toBe(10_000_000);
    expect(VANE_ZAPPER_ID).toMatch(/^C[A-Z0-9]{55}$/);
    expect(NETWORK_CONFIG.testnet.networkPassphrase).toContain("Test SDF Network");
    expect(VANE_CONTRACTS.routerId).toBe(VAULTS.xlm.routerId);
  });

  it("resolves zap pairs symmetrically and returns null for same-vault pairs", () => {
    expect(getZapPairId("usdc", "xlm")).toMatch(/^C[A-Z0-9]{55}$/);
    expect(getZapPairId("xlm", "usdc")).toBe(getZapPairId("usdc", "xlm"));
    expect(getZapPairId("usdc", "eur")).toMatch(/^C[A-Z0-9]{55}$/);
    expect(getZapPairId("eur", "usdc")).toBe(getZapPairId("usdc", "eur"));
    expect(getZapPairId("xlm", "eur")).toMatch(/^C[A-Z0-9]{55}$/);
    expect(getZapPairId("eur", "xlm")).toBe(getZapPairId("xlm", "eur"));
    expect(Object.keys(SOROSWAP_ZAP_PAIRS).length).toBeGreaterThanOrEqual(3);
    expect(getZapPairId("xlm", "xlm")).toBeNull();
  });
});

describe("riskGraph.ts dependency stacks & dynamic grades", () => {
  it("builds 5-layer dependency stack for all known protocols", () => {
    for (const tag of ["blend", "defindex", "aquarius", "soroswap", "soroswap_b"]) {
      const profile = getRiskProfile(tag);
      expect(profile.stack).toHaveLength(5);
      expect(profile.dependsOn.length).toBeGreaterThan(0);
      expect(RISK_GRAPH_PROFILES[tag]).toBeDefined();
    }
  });

  it("downgrades grade when utilization exceeds ceiling or venue is WindDown/Impaired", () => {
    const healthy = buildLiveRiskProfile({
      protocolTag: "defindex",
      name: "DeFindex XLM Vault",
      riskTier: 1,
      utilizationBps: 4_000,
      maxUtilBps: 9_000,
      backstopBps: 2_000,
      maxAllocationBps: 4_000,
      status: "Active",
      poolTvlUsd: 500_000,
    });
    const stressed = buildLiveRiskProfile({
      protocolTag: "blend",
      name: "Blend FixedV2 Pool",
      riskTier: 1,
      utilizationBps: 9_797,
      maxUtilBps: 9_000,
      backstopBps: 500,
      maxAllocationBps: 0,
      status: "WindDown",
      poolTvlUsd: 50_000,
    });
    expect(["A+", "A", "A-"]).toContain(healthy.grade);
    expect(stressed.lossProbBps).toBeGreaterThan(healthy.lossProbBps);
    expect(["B+", "B", "C+", "C"]).toContain(stressed.grade);
  });

  it("falls back safely for unknown protocol tags", () => {
    const fallback = getRiskProfile("unknown_custom_pool");
    expect(fallback.stack).toHaveLength(5);
    expect(["A", "A-"]).toContain(fallback.grade);
  });
});

describe("router.ts pathname parsing, building & titles", () => {
  it("parses root, vaults, tabs, risk, ops, docs, legal, verify, and 404", () => {
    expect(parsePathname("/").view).toBe("overview");
    expect(parsePathname("/vaults/usdc/breakdown")).toMatchObject({
      view: "vaults",
      vaultId: "usdc",
      vaultTab: "breakdown",
    });
    expect(parsePathname("/vaults/eur/position")).toMatchObject({
      view: "vaults",
      vaultId: "eur",
      vaultTab: "position",
    });
    expect(parsePathname("/vaults/markets")).toMatchObject({
      view: "vaults",
      vaultId: "xlm",
      vaultTab: "markets",
    });
    expect(parsePathname("/risk").view).toBe("risk");
    expect(parsePathname("/ops").view).toBe("ops");
    expect(parsePathname("/docs/api")).toMatchObject({ view: "docs", docChapter: "api" });
    expect(parsePathname("/verify")).toMatchObject({ view: "legal", legalDoc: "verify" });
    expect(parsePathname("/legal/privacy")).toMatchObject({ view: "legal", legalDoc: "privacy" });
    expect(parsePathname("/non-existent-route").view).toBe("not-found");
  });

  it("round-trips buildPath and generates descriptive document titles", () => {
    const p = buildPath({ view: "vaults", vaultId: "eur", vaultTab: "rebalancing" });
    expect(p).toBe("/vaults/eur/rebalancing");
    expect(buildPath({ view: "legal", legalDoc: "verify" })).toBe("/verify");
    expect(buildPath({ view: "docs", docChapter: "api" })).toBe("/docs/api");
    expect(routeTitle(parsePathname("/vaults/usdc"))).toContain("Vane USDC Vault");
    expect(routeTitle(parsePathname("/risk"))).toContain("Risk");
    expect(routeTitle(parsePathname("/unknown-page"))).toContain("Page Not Found");
  });
});

describe("stellar.ts pure vault state & CAP-84 helpers + utils/ease", () => {
  it("switches active vault id and encodes CAP-84 W... muxed contract addresses", () => {
    setActiveVaultId("eur");
    expect(getActiveVaultId()).toBe("eur");
    expect(getActiveVault().shareSymbol).toBe("vEUR");

    setActiveVaultId("xlm");
    expect(getActiveVaultId()).toBe("xlm");

    const muxed = encodePartnerMuxedAddress(VAULTS.xlm.routerId, 1042);
    expect(muxed).toMatch(/^W[A-Z2-7]{55,}$/);
  });

  it("merges tailwind classes cleanly and exports valid motion constants", () => {
    expect(cn("px-2 py-1", "px-4", false && "hidden")).toBe("py-1 px-4");
    expect(EASE_OUT).toHaveLength(4);
    expect(EASE_IN).toHaveLength(4);
    expect(EASE_IN_OUT).toHaveLength(4);
    expect(EASE_DRAWER).toHaveLength(4);
    expect(EASE_OUT_CSS).toContain("cubic-bezier");
    expect(SPRING_PRESS.type).toBe("spring");
    expect(SPRING_SWAP.type).toBe("spring");
    expect(SPRING_PANEL.type).toBe("spring");
    expect(SPRING_LAYOUT.type).toBe("spring");
    expect(SPRING_MOUSE.stiffness).toBeGreaterThan(0);
    expect(SPRING_GLIDE.stiffness).toBeGreaterThan(0);
    expect(Object.keys(SPRING_MORPH).length).toBeGreaterThan(0);
  });
});

import { fetchVaultActivity } from "../stellar";

describe("fetchVaultActivity cursor pagination and Zap-In attribution", () => {
  it("paginates via cursor and attributes Zap-In transferred(C..., G...) to user", async () => {
    const zapperId = VANE_ZAPPER_ID;
    const userG = "GDKGQ63QUJY5YJMCXJLQQN4HOMQ2XSL5NVYZZXL4YJSPWBEVHEGFXBCL";
    const mkSym = (s: string) => xdr.ScVal.scvSymbol(s).toXDR("base64");
    const mkAddr = (a: string) => Address.fromString(a).toScVal().toXDR("base64");
    const mkAmountVal = (amt: bigint) =>
      nativeToScVal({ amount: amt }, { type: { amount: ["symbol", "i128"] } }).toXDR("base64");
    const mkDepVal = (assets: bigint) =>
      nativeToScVal(
        { assets, routed_adapter_count: 1 },
        { type: { assets: ["symbol", "i128"], routed_adapter_count: ["symbol", "u32"] } }
      ).toXDR("base64");

    const page1Events = Array.from({ length: 200 }, (_, i) => ({
      id: `p1-${i}`,
      ledger: 6482000 + i,
      ledgerClosedAt: "2026-12-28T05:00:00Z",
      txHash: `tx-old-${i}`,
      topic: [mkSym("harvested")],
      value: nativeToScVal(
        { realized_yield: 0n },
        { type: { realized_yield: ["symbol", "i128"] } }
      ).toXDR("base64"),
    }));

    const page2Events = [
      {
        id: "p2-dep",
        ledger: 6483066,
        ledgerClosedAt: "2026-12-28T06:20:00Z",
        txHash: "tx-zap-user",
        topic: [mkSym("deposited"), mkAddr(zapperId)],
        value: mkDepVal(1_606_700_000n),
      },
      {
        id: "p2-xfer",
        ledger: 6483066,
        ledgerClosedAt: "2026-12-28T06:20:00Z",
        txHash: "tx-zap-user",
        topic: [mkSym("transferred"), mkAddr(zapperId), mkAddr(userG)],
        value: mkAmountVal(1_649_619_000n),
      },
    ];

    const seenCursors: Array<string | undefined> = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        method?: string;
        params?: { cursor?: string; startLedger?: number };
      };
      if (body.method === "getHealth") {
        return new Response(
          JSON.stringify({ jsonrpc: "2.0", id: 1, result: { oldestLedger: 6400000 } }),
          { status: 200 }
        );
      }
      if (body.method === "getLatestLedger") {
        return new Response(
          JSON.stringify({ jsonrpc: "2.0", id: 1, result: { sequence: 6483100 } }),
          { status: 200 }
        );
      }
      if (body.method === "getEvents") {
        seenCursors.push(body.params?.cursor);
        if (!body.params?.cursor) {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              result: { cursor: "cursor-page-2", events: page1Events },
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: { cursor: "cursor-page-2", events: page2Events },
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });

    try {
      const events = await fetchVaultActivity("testnet", "usdc");
      expect(seenCursors).toEqual([undefined, "cursor-page-2"]);
      const zapXfer = events.find((e) => e.id === "p2-xfer");
      const zapDep = events.find((e) => e.id === "p2-dep");
      expect(zapXfer?.type).toBe("Zap Deposited");
      expect(zapXfer?.actor).toBe(userG);
      expect(zapDep?.type).toBe("Deposited");
      expect(zapDep?.actor).toBe(userG);
      expect(events[0]?.ledger).toBe(6483066);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("cleanAmountInput", () => {
  it.each([
    ["1,000", "1000"],
    ["1,234.56", "1234.56"],
    ["1.234,56", "1234.56"],
    ["10,000,000", "10000000"],
    ["1,5", "1.5"],
    ["0,125", "0.125"],
    [",5", ".5"],
    ["1..2..3", "1.23"],
    ["-50", "50"],
    ["abc", ""],
  ])("%s becomes %s", (raw, want) => {
    expect(cleanAmountInput(raw)).toBe(want);
  });
});

describe("Unknown is not reported as zero, healthy or live", () => {
  it("agent says the data is unreadable when every tool fails", async () => {
    const ctx = {
      activeVaultId: "xlm" as const,
      walletAddr: "G".padEnd(56, "A"),
      mcpCall: async () => {
        throw new Error("rpc down");
      },
    };
    const safety = await runVaneAgentTurn("Run live safety & PQ check", ctx);
    expect(safety.text).toContain("could not read");
    const yields = await runVaneAgentTurn("Compare live vault yields", ctx);
    expect(yields.text).toContain("could not read");
    expect(yields.text).not.toContain("0.00%");
    const mine = await runVaneAgentTurn("check my position", ctx);
    expect(mine.text).not.toContain("0.0000");
    const quote = await runVaneAgentTurn("Quote 25 XLM to vUSDC Zap", ctx);
    expect(quote.text).toContain("No quote");
  });

  it("agent reads the amount the user wrote and invents none", async () => {
    const ctx = {
      activeVaultId: "xlm" as const,
      walletAddr: "G".padEnd(56, "A"),
      mcpCall: async () => ({ sharesOut: 1, exchangeRate: 1, assetsOut: 1100 }),
    };
    const act = async (q: string) => (await runVaneAgentTurn(q, ctx)).actions[0];
    expect(await act("deposit 1,000 XLM")).toMatchObject({ amount: "1000" });
    expect(await act("withdraw 1,000.5 XLM")).toMatchObject({ amount: "1000.5", unit: "assets" });
    expect(await act("withdraw 1000 vXLM")).toMatchObject({ amount: "1000", unit: "shares" });
    expect((await act("deposit 30% XLM")).amount).toBeUndefined();
    expect((await act("withdraw XLM")).amount).toBeUndefined();
    expect((await act("request redeem vXLM")).kind).toBe("open_vault");
    const to = `G3${"B7".repeat(27)}`;
    expect(await act(`transfer to ${to} 5 vXLM`)).toMatchObject({ amount: "5", recipient: to });
  });

  it("a failed safety check is a warning, and three keys are not four", () => {
    const report = buildSafetyAlertsReport({
      routerId: "C",
      latestLedger: 1,
      paused: false,
      lastRebalanceTs: 0,
      isolatedVenues: [],
      pendingTimelocks: [],
      roles: { owner: "a", curator: "b", allocator: "c", guardian: "a" },
      unchecked: ["USDC price"],
    });
    expect(report.alerts).toHaveLength(1);
    expect(report.alerts[0].severity).toBe("warning");
    expect(report.alerts[0].detail).toContain("USDC price");
    expect(report.roleSeparation.allRolesSeparated).toBe(false);

    const fallen = buildSafetyAlertsReport({
      routerId: "C",
      latestLedger: 1,
      paused: false,
      lastRebalanceTs: 0,
      isolatedVenues: [],
      pendingTimelocks: [],
      roles: { owner: "a", curator: "b", allocator: "c", guardian: "d" },
      sharePrice: 8_997_290,
      highWaterMark: 10_000_000,
    });
    expect(fallen.alerts[0]).toMatchObject({ severity: "critical", title: "Share price is 10.0% below its peak" });
  });

  it("limits one caller without touching another", () => {
    const from = (ip: string) => new Request("http://x", { headers: { "x-forwarded-for": ip } });
    for (let i = 0; i < 3; i++) expect(overLimit(from("1.1.1.1"), 3, 1000, 0)).toBe(false);
    expect(overLimit(from("1.1.1.1"), 3, 1000, 0)).toBe(true);
    expect(overLimit(from("2.2.2.2"), 3, 1000, 0)).toBe(false);
    expect(overLimit(from("1.1.1.1"), 3, 1000, 1000)).toBe(false);
  });

  it("accepts only whole 64-bit sub-account IDs", () => {
    for (const ok of [0, 1042, "18446744073709551615"]) expect(isU64(ok)).toBe(true);
    for (const bad of [-1, 1.5, 2 ** 60, "18446744073709551616", "1e3", "", null]) expect(isU64(bad)).toBe(false);
  });

  it("measures order book impact against a small trade", () => {
    expect(sdexImpactBps(1, 9, 100, 900)).toBe(0);
    expect(sdexImpactBps(1, 9, 100, 810)).toBe(1_000);
    expect(sdexImpactBps(1, 9, 100, 901)).toBe(0);
  });

  it("keeps dollars when a currency has no rate", () => {
    expect(formatInDisplayCurrency(12, { currencyOverride: "XQZ" })).toBe("$12.00");
  });
});
