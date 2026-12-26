import { describe, expect, it, vi } from "vitest";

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
