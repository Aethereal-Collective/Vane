import type { VaultId } from "../config.js";

export const AGENT_STARTER_PROMPTS = [
  "Compare live vault yields",
  "Run live safety & PQ check",
  "Quote 25 XLM to vUSDC Zap",
  "Check my vault position",
] as const;

export function isIndonesianQuery(lower: string): boolean {
  return /\b(berapa|saya|aku|gw|gue|kamu|tolong|ganti|ubah|pindahin|buka|cek|tarik|narik|cairin|kirim|untung|rugi|cuan|aman|tema|saldo|duit|mata uang|riwayat|keamanan|jelasin|batal|klaim|panen|tukar|naro|naruh|nabung|semua|apa|bisa|mau|biar|resep|siapa|kenapa)\b/.test(
    lower,
  );
}

export const couldNotRead = (isId: boolean, what: string) =>
  isId
    ? `Data ${what} tidak bisa dibaca dari jaringan saat ini, jadi aku tidak bisa kasih angka. Coba lagi sebentar.`
    : `I could not read ${what} from the network right now, so I have no figures to give. Please try again shortly.`;

export function vaultLabel(id: VaultId): string {
  return id === "usdc" ? "vUSDC" : id === "eur" ? "vEUR" : "vXLM";
}

export function assetLabel(id: VaultId): string {
  return id === "usdc" ? "USDC" : id === "eur" ? "EUR" : "XLM";
}

const ROUTE_KIND_LABELS: Record<string, string> = {
  direct: "Direct Pool",
  multi_hop: "2-Hop Smart Route",
  split: "Split Smart Route",
  sdex: "Stellar order book",
};

export function extractSmartRouteSummary(d: Record<string, unknown>): {
  routeName: string;
  estimatedShares: number;
  priceImpactPct: number;
  amountOut: number;
  transactions: number;
} {
  const best =
    d.bestRoute && typeof d.bestRoute === "object" && !Array.isArray(d.bestRoute)
      ? (d.bestRoute as Record<string, unknown>)
      : null;

  const rawKind = best ? String(best.kind || "") : "";
  const routeName =
    typeof d.routeLabel === "string" && d.routeLabel.trim()
      ? d.routeLabel.trim()
      : typeof d.bestRoute === "string" && d.bestRoute.trim()
        ? d.bestRoute.trim()
        : ROUTE_KIND_LABELS[rawKind] || "Smart Route";

  const estimatedShares = Number(
    best?.estimatedShares ?? d.estimatedSharesOut ?? d.estimatedShares ?? 0,
  );
  const priceImpactPct = Number(best?.priceImpactPct ?? d.priceImpactPct ?? 0);
  const amountOut = Number(best?.amountOut ?? d.amountOut ?? 0);

  return {
    routeName,
    estimatedShares: Number.isFinite(estimatedShares) ? estimatedShares : 0,
    priceImpactPct: Number.isFinite(priceImpactPct) ? priceImpactPct : 0,
    amountOut: Number.isFinite(amountOut) ? amountOut : 0,
    transactions: rawKind === "sdex" ? 2 : 1,
  };
}
