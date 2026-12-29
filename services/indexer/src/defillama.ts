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

export function normalizeProtocolTag(project: string): string | null {
  const lower = project.toLowerCase();
  for (const tag of KNOWN_TAGS) {
    if (lower.includes(tag)) return tag;
  }
  return null;
}

/** Only pools the index lists. A venue without a figure is left out, never filled with an estimate. */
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
