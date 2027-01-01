import type { VaultId } from "../config.js";
import { cleanAmountInput } from "../utils.js";

export function parsePercentToken(lower: string): 10 | 25 | 50 | 75 | 100 | undefined {
  if (/\b(max|all|semua|habis|full|seluruhnya)\b/.test(lower)) return 100;
  if (/\b75\s*%/.test(lower)) return 75;
  if (/\b50\s*%/.test(lower)) return 50;
  if (/\b25\s*%/.test(lower)) return 25;
  if (/\b10\s*%/.test(lower)) return 10;
  return undefined;
}

const AMOUNT_RE = /\b(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?)\b/g;

/** An address holds digits that are not an amount. */
const withoutAddresses = (text: string) => text.replace(/\b[GC][A-Za-z0-9]{8,}\b/g, " ");

export function parseSignedAmountIssue(query: string): "negative" | "zero" | "overflow" | null {
  const negMatch = query.match(/(?:^|\s)-\s*(\d+(?:[.,]\d+)?)/);
  if (negMatch) return "negative";
  const nums = withoutAddresses(query).match(AMOUNT_RE);
  if (!nums) return null;
  for (const raw of nums) {
    const n = Number(cleanAmountInput(raw));
    if (Number.isFinite(n) && n === 0 && !/0\.\d*[1-9]/.test(raw)) {
      return "zero";
    }
    if (Number.isFinite(n) && n > 10_000_000) {
      return "overflow";
    }
  }
  return null;
}

export function parseCurrencyCode(text: string): string | null {
  const lower = text.toLowerCase();
  const named: Array<[RegExp, string]> = [
    [/\b(rupiah|idr)\b/, "IDR"],
    [/\b(yen|jpy)\b/, "JPY"],
    [/\b(singapore|sgd)\b/, "SGD"],
    [/\b(pound|gbp)\b/, "GBP"],
    [/\b(won|krw)\b/, "KRW"],
    [/\b(yuan|rmb|cny)\b/, "CNY"],
    [/\b(aud|aussie)\b/, "AUD"],
    [/\b(cad)\b/, "CAD"],
    [/\b(chf|franc)\b/, "CHF"],
    [/\b(euro|eur)\b/, "EUR"],
    [/\b(dollar|usd)\b/, "USD"],
  ];
  for (const [re, code] of named) {
    if (re.test(lower)) return code;
  }
  const iso = text.match(/\b([A-Z]{3})\b/);
  if (iso && iso[1] !== "XLM" && iso[1] !== "APY" && iso[1] !== "TVL" && iso[1] !== "ZAP") {
    return iso[1];
  }
  return null;
}

export function parseVaultMention(text: string): VaultId | null {
  const lower = text.toLowerCase();
  if (/\b(vusdc|usdc)\b/.test(lower)) return "usdc";
  if (/\b(vxlm|xlm)\b/.test(lower)) return "xlm";
  if (/\b(veur|eurc|eur)\b/.test(lower)) return "eur";
  return null;
}

/** The amount the user wrote, or null. A percentage is not an amount. */
export function parseAmount(text: string): string | null {
  const m = withoutAddresses(text)
    .replace(/\d+(?:[.,]\d+)?\s*%/g, " ")
    .match(AMOUNT_RE);
  return m ? cleanAmountInput(m[0]) : null;
}
