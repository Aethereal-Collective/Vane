import { beforeEach, describe, expect, it } from "vitest";
import {
  CURATED_CURRENCIES,
  formatInDisplayCurrency,
  getDisplayCurrency,
  setDisplayCurrency,
} from "../currency";
import { formatCompactUsd, formatVaultAmount } from "../risk";

describe("Multi-Currency Formatting & Global FX", () => {
  beforeEach(() => {
    setDisplayCurrency("USD");
  });

  it("includes curated world currencies and defaults to USD", () => {
    expect(getDisplayCurrency()).toBe("USD");
    expect(CURATED_CURRENCIES.some((c) => c.code === "IDR")).toBe(true);
    expect(CURATED_CURRENCIES.some((c) => c.code === "JPY")).toBe(true);
    expect(CURATED_CURRENCIES.some((c) => c.code === "EUR")).toBe(true);
  });

  it("formats zero-decimal currencies (IDR, JPY, KRW) without decimals and supports compact suffixes", () => {
    setDisplayCurrency("IDR");
    const full = formatInDisplayCurrency(10); // 10 * 16,300 = Rp 163,000
    expect(full).not.toContain(".");
    expect(full).toContain("163,000");

    const compact = formatCompactUsd(100); // 100 * 16,300 = Rp 1.6M
    expect(compact).toContain("1.6M");

    setDisplayCurrency("JPY");
    const jpy = formatInDisplayCurrency(10); // 10 * 158 = ¥1,580
    expect(jpy).toContain("1,580");
    expect(jpy).not.toContain(".");
  });

  it("preserves native token units when preserveNative is true while converting display amounts", () => {
    setDisplayCurrency("EUR");
    const converted = formatVaultAmount(100_0000000, {
      unitPrefix: "$",
      assetSymbol: "USDC",
    });
    expect(converted).toContain("93.00");

    const native = formatVaultAmount(100_0000000, {
      unitPrefix: "",
      assetSymbol: "XLM",
      preserveNative: true,
    });
    expect(native).toBe("100.00 XLM");
  });

  it("falls back cleanly for any ISO-4217 code not in curated list", () => {
    setDisplayCurrency("XYZ");
    const out = formatInDisplayCurrency(12.5);
    expect(out).toContain("12.50");
  });
});
