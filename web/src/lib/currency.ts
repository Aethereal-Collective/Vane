import { useSyncExternalStore } from "react";

export interface CuratedCurrency {
  code: string;
  name: string;
  symbol: string;
  zeroDecimal?: boolean;
}

export const CURATED_CURRENCIES: CuratedCurrency[] = [
  { code: "USD", name: "US Dollar", symbol: "$" },
  { code: "IDR", name: "Indonesian Rupiah", symbol: "Rp", zeroDecimal: true },
  { code: "EUR", name: "Euro", symbol: "€" },
  { code: "GBP", name: "British Pound", symbol: "£" },
  { code: "JPY", name: "Japanese Yen", symbol: "¥", zeroDecimal: true },
  { code: "SGD", name: "Singapore Dollar", symbol: "S$" },
  { code: "AUD", name: "Australian Dollar", symbol: "A$" },
  { code: "CAD", name: "Canadian Dollar", symbol: "C$" },
  { code: "CHF", name: "Swiss Franc", symbol: "CHF" },
  { code: "KRW", name: "South Korean Won", symbol: "₩", zeroDecimal: true },
  { code: "CNY", name: "Chinese Yuan", symbol: "¥" },
  { code: "HKD", name: "Hong Kong Dollar", symbol: "HK$" },
  { code: "INR", name: "Indian Rupee", symbol: "₹" },
  { code: "MYR", name: "Malaysian Ringgit", symbol: "RM" },
  { code: "THB", name: "Thai Baht", symbol: "฿" },
  { code: "PHP", name: "Philippine Peso", symbol: "₱" },
  { code: "VND", name: "Vietnamese Dong", symbol: "₫", zeroDecimal: true },
  { code: "BRL", name: "Brazilian Real", symbol: "R$" },
  { code: "MXN", name: "Mexican Peso", symbol: "MX$" },
  { code: "TRY", name: "Turkish Lira", symbol: "₺" },
  { code: "AED", name: "UAE Dirham", symbol: "AED" },
  { code: "SAR", name: "Saudi Riyal", symbol: "SAR" },
  { code: "NGN", name: "Nigerian Naira", symbol: "₦" },
  { code: "ZAR", name: "South African Rand", symbol: "R" },
  { code: "PLN", name: "Polish Zloty", symbol: "zł" },
  { code: "TWD", name: "New Taiwan Dollar", symbol: "NT$", zeroDecimal: true },
  { code: "NZD", name: "New Zealand Dollar", symbol: "NZ$" },
  { code: "SEK", name: "Swedish Krona", symbol: "kr" },
];

export const ZERO_DECIMAL_CURRENCIES = new Set<string>([
  "IDR",
  "JPY",
  "KRW",
  "VND",
  "CLP",
  "PYG",
  "HUF",
  "ISK",
  "UGX",
  "RWF",
  "TWD",
]);

const DEFAULT_FX_RATES: Record<string, number> = {
  USD: 1,
  IDR: 16_300,
  EUR: 0.93,
  GBP: 0.78,
  JPY: 158,
  SGD: 1.32,
  AUD: 1.54,
  CAD: 1.4,
  CHF: 0.89,
  KRW: 1_380,
  CNY: 7.25,
  HKD: 7.78,
  INR: 84.5,
  MYR: 4.45,
  THB: 34.2,
  PHP: 58.2,
  VND: 25_400,
  BRL: 5.75,
  MXN: 20.1,
  TRY: 34.8,
  AED: 3.67,
  SAR: 3.75,
  NGN: 1_620,
  ZAR: 18.1,
  PLN: 4.05,
  TWD: 32.4,
  NZD: 1.69,
  SEK: 10.8,
};

const CURRENCY_STORAGE_KEY = "vane-display-currency";
const FX_CACHE_STORAGE_KEY = "vane-fx-rates-v2";
const FX_TTL_MS = 60 * 60 * 1000;

interface CurrencySnapshot {
  currency: string;
  rates: Record<string, number>;
  xlmUsd: number;
  allCodes: string[];
  updatedAt: number;
}

/** Used only until a live price arrives. */
const FALLBACK_XLM_USD = 0.11;

function loadInitialCurrency(): string {
  try {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem(CURRENCY_STORAGE_KEY);
      if (saved && /^[A-Z]{3}$/.test(saved)) return saved;
    }
  } catch {
    // ignore storage errors
  }
  return "USD";
}

function loadInitialRates(): { rates: Record<string, number>; xlmUsd: number; updatedAt: number } {
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(FX_CACHE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          rates?: Record<string, number>;
          xlmUsd?: number;
          updatedAt?: number;
        };
        if (parsed.rates && typeof parsed.rates === "object") {
          return {
            rates: { ...DEFAULT_FX_RATES, ...parsed.rates, USD: 1 },
            xlmUsd: typeof parsed.xlmUsd === "number" && parsed.xlmUsd > 0 ? parsed.xlmUsd : FALLBACK_XLM_USD,
            updatedAt: Number(parsed.updatedAt ?? 0),
          };
        }
      }
    }
  } catch {
    // ignore cache errors
  }
  return { rates: { ...DEFAULT_FX_RATES }, xlmUsd: FALLBACK_XLM_USD, updatedAt: 0 };
}

function buildAllCodes(rates: Record<string, number>): string[] {
  const curatedCodes = CURATED_CURRENCIES.map((c) => c.code);
  const curatedSet = new Set(curatedCodes);
  const extras = Object.keys(rates)
    .filter((c) => /^[A-Z]{3}$/.test(c) && !curatedSet.has(c))
    .sort();
  return [...curatedCodes, ...extras];
}

const initialFx = loadInitialRates();
let state: CurrencySnapshot = {
  currency: loadInitialCurrency(),
  rates: initialFx.rates,
  xlmUsd: initialFx.xlmUsd,
  allCodes: buildAllCodes(initialFx.rates),
  updatedAt: initialFx.updatedAt,
};

const listeners = new Set<() => void>();
let inFlightFxFetch: Promise<void> | null = null;

function emit() {
  for (const l of listeners) l();
}

export function subscribeCurrency(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCurrencySnapshot(): CurrencySnapshot {
  return state;
}

export function getDisplayCurrency(): string {
  return state.currency;
}

export function getFxRates(): Record<string, number> {
  return state.rates;
}

export function setDisplayCurrency(code: string): void {
  const normalized = String(code || "USD").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized) || normalized === state.currency) return;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(CURRENCY_STORAGE_KEY, normalized);
    }
  } catch {
    // ignore storage errors
  }
  state = { ...state, currency: normalized };
  emit();
}

export function getAssetUsdPrice(assetSymbol: string): number {
  const sym = String(assetSymbol || "USDC").toUpperCase();
  if (sym === "USDC" || sym === "VUSDC" || sym === "USD") return 1;
  if (sym === "EUR" || sym === "EURC" || sym === "VEUR") {
    const eurPerUsd = state.rates.EUR;
    return eurPerUsd && eurPerUsd > 0 ? 1 / eurPerUsd : 1 / 0.93;
  }
  if (sym === "XLM" || sym === "VXLM") {
    return state.xlmUsd > 0 ? state.xlmUsd : FALLBACK_XLM_USD;
  }
  return 1;
}

export async function fetchLiveFxRates(force = false): Promise<void> {
  if (!force && state.updatedAt > 0 && Date.now() - state.updatedAt < FX_TTL_MS) {
    return;
  }
  if (inFlightFxFetch) return inFlightFxFetch;

  inFlightFxFetch = (async () => {
    try {
      const [fxRes, reflectorRes] = await Promise.all([
        fetch("https://open.er-api.com/v6/latest/USD")
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null) as Promise<{ result?: string; rates?: Record<string, number> } | null>,
        fetch("/api/v1/alerts/check?vault=xlm")
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null) as Promise<{ oracleFeeds?: { xlmUsd?: number | null; eurcUsd?: number | null } | null } | null>,
      ]);

      let nextXlmUsd =
        typeof reflectorRes?.oracleFeeds?.xlmUsd === "number" && reflectorRes.oracleFeeds.xlmUsd > 0
          ? reflectorRes.oracleFeeds.xlmUsd
          : 0;

      if (!nextXlmUsd) {
        const cgRes = (await fetch(
          "https://api.coingecko.com/api/v3/simple/price?ids=stellar&vs_currencies=usd"
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)) as { stellar?: { usd?: number } } | null;
        nextXlmUsd =
          typeof cgRes?.stellar?.usd === "number" && cgRes.stellar.usd > 0
            ? cgRes.stellar.usd
            : 0;
      }

      const nextRates =
        fxRes?.result === "success" && fxRes.rates
          ? { ...DEFAULT_FX_RATES, ...fxRes.rates, USD: 1 }
          : state.rates;
      const gotAll = nextRates !== state.rates && nextXlmUsd > 0;
      // A failed read keeps the last figures and their age, so the next call tries again.
      const updatedAt = gotAll ? Date.now() : state.updatedAt;
      nextXlmUsd = nextXlmUsd || state.xlmUsd;

      state = {
        ...state,
        rates: nextRates,
        xlmUsd: nextXlmUsd,
        allCodes: buildAllCodes(nextRates),
        updatedAt,
      };
      if (!gotAll) {
        emit();
        return;
      }
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(
            FX_CACHE_STORAGE_KEY,
            JSON.stringify({ rates: nextRates, xlmUsd: nextXlmUsd, updatedAt })
          );
        }
      } catch {
        // ignore storage quota
      }
      emit();
    } finally {
      inFlightFxFetch = null;
    }
  })();

  return inFlightFxFetch;
}

export function getCurrencySymbol(code: string): string {
  const curated = CURATED_CURRENCIES.find((c) => c.code === code);
  if (curated) return curated.symbol;
  try {
    const parts = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
    }).formatToParts(0);
    return parts.find((p) => p.type === "currency")?.value || code;
  } catch {
    return code;
  }
}

export function formatInDisplayCurrency(
  usdAmount: number,
  opts?: {
    compact?: boolean;
    decimals?: number;
    currencyOverride?: string;
  }
): string {
  const safeUsd = Number.isFinite(usdAmount) ? usdAmount : 0;
  const wanted = (opts?.currencyOverride || state.currency || "USD").toUpperCase();
  // Without a rate the amount stays in dollars; relabelling it would misstate the value.
  const code = state.rates[wanted] ? wanted : "USD";
  const rate = state.rates[code] ?? 1;
  const converted = safeUsd * rate;
  const isZeroDec = ZERO_DECIMAL_CURRENCIES.has(code);
  const decimals = opts?.decimals !== undefined ? opts.decimals : isZeroDec ? 0 : 2;
  const symbol = getCurrencySymbol(code);

  if (opts?.compact && Math.abs(converted) >= 1_000) {
    const abs = Math.abs(converted);
    const sign = converted < 0 ? "-" : "";
    let scaled: string;
    if (abs >= 1_000_000_000_000) scaled = `${(abs / 1_000_000_000_000).toFixed(1)}T`;
    else if (abs >= 1_000_000_000) scaled = `${(abs / 1_000_000_000).toFixed(1)}B`;
    else if (abs >= 1_000_000) scaled = `${(abs / 1_000_000).toFixed(1)}M`;
    else scaled = `${(abs / 1_000).toFixed(1)}K`;

    const sep = symbol.length > 1 && !symbol.endsWith("$") ? " " : "";
    return `${sign}${symbol}${sep}${scaled}`;
  }

  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(converted);
  } catch {
    const num = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(converted);
    return `${code} ${num}`;
  }
}

export function useDisplayCurrency() {
  const snap = useSyncExternalStore(subscribeCurrency, getCurrencySnapshot, getCurrencySnapshot);
  return {
    currency: snap.currency,
    setCurrency: setDisplayCurrency,
    rates: snap.rates,
    xlmUsd: snap.xlmUsd,
    allCodes: snap.allCodes,
  };
}
