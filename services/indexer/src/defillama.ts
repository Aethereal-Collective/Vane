export interface VenueTvlRecord {
  protocolTag: string;
  poolTvlUsd: number;
  apyBps: number;
  source: string;
  updatedAt: number;
}

const KNOWN_TAGS = [
  "blend",
  "defindex",
  "aquarius",
  "soroswap",
  "curve",
  "spectra",
  "templar",
  "xoxno",
  "zenex",
  "axis",
] as const;

export const FALLBACK_POOL_TVL_USD: Record<string, number> = {
  blend: 18_500_000,
  curve: 12_000_000,
  templar: 9_500_000,
  defindex: 8_000_000,
  aquarius: 7_500_000,
  xoxno: 6_500_000,
  spectra: 5_000_000,
  soroswap: 4_500_000,
  zenex: 1_800_000,
  axis: 1_400_000,
};

export function normalizeProtocolTag(project: string): string | null {
  const lower = project.toLowerCase();
  for (const tag of KNOWN_TAGS) {
    if (lower.includes(tag)) return tag;
  }
  return null;
}

export function parseLlamaPools(
  pools: Array<{ chain?: string; project?: string; symbol?: string; tvlUsd?: number; apy?: number }>,
  nowSec = Math.floor(Date.now() / 1000)
): VenueTvlRecord[] {
  const bestByTag = new Map<string, VenueTvlRecord>();

  for (const p of pools) {
    const chain = (p.chain ?? "").toLowerCase();
    if (chain !== "stellar" && chain !== "soroban") continue;
    const tag = normalizeProtocolTag(p.project ?? "");
    if (!tag) continue;
    const sym = (p.symbol ?? "").toUpperCase();
    if (sym && !sym.includes("USDC") && !sym.includes("USD")) continue;

    const tvl = Number(p.tvlUsd ?? 0);
    const apyBps = Math.round(Number(p.apy ?? 0) * 100);
    const existing = bestByTag.get(tag);
    if (!existing || tvl > existing.poolTvlUsd) {
      bestByTag.set(tag, {
        protocolTag: tag,
        poolTvlUsd: Number.isFinite(tvl) ? tvl : 0,
        apyBps: Number.isFinite(apyBps) ? apyBps : 0,
        source: "defillama",
        updatedAt: nowSec,
      });
    }
  }

  for (const tag of KNOWN_TAGS) {
    if (!bestByTag.has(tag)) {
      bestByTag.set(tag, {
        protocolTag: tag,
        poolTvlUsd: FALLBACK_POOL_TVL_USD[tag] ?? 5_000_000,
        apyBps: 0,
        source: "benchmark",
        updatedAt: nowSec,
      });
    }
  }

  return Array.from(bestByTag.values());
}

export async function fetchStellarTvlFromLlama(nowSec = Math.floor(Date.now() / 1000)): Promise<VenueTvlRecord[]> {
  try {
    const res = await fetch("https://yields.llama.fi/pools");
    if (!res.ok) {
      return parseLlamaPools([], nowSec);
    }
    const body = (await res.json()) as { data?: Array<{ chain?: string; project?: string; symbol?: string; tvlUsd?: number; apy?: number }> };
    return parseLlamaPools(body.data ?? [], nowSec);
  } catch {
    return parseLlamaPools([], nowSec);
  }
}
