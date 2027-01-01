import { Contract, xdr } from "@stellar/stellar-sdk";
import { readContract } from "../soroban/read.js";
import type {
  IssuerAssetFlags,
  OracleFeedsStatus,
  PegGuardStatus,
  TtlHealthStatus,
} from "./alert-report.js";
import { REFLECTOR_ORACLE_ID } from "./constants.js";

interface OraclePrice {
  price: bigint | number;
  timestamp: bigint | number;
}

/** Both are null when the oracle does not answer. The caller reports that as unchecked. */
export async function readPriceFeeds(
  rpcUrl: string,
): Promise<{ pegGuard: PegGuardStatus | null; oracleFeeds: OracleFeedsStatus | null }> {
  let pegGuard: PegGuardStatus | null = null;
  let oracleFeeds: OracleFeedsStatus | null = null;
  try {
    const makeOtherAsset = (sym: string) =>
      xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(sym)]);
    const usdcAsset = makeOtherAsset("USDC");
    const xlmAsset = makeOtherAsset("XLM");
    const eurcAsset = makeOtherAsset("EURC");
    const [dec, spot, xlmSpot, eurcSpot, hist] = await Promise.all([
      readContract<number>(rpcUrl, REFLECTOR_ORACLE_ID, "decimals"),
      readContract<OraclePrice | null>(rpcUrl, REFLECTOR_ORACLE_ID, "lastprice", [usdcAsset]),
      readContract<OraclePrice | null>(rpcUrl, REFLECTOR_ORACLE_ID, "lastprice", [xlmAsset]).catch(
        () => null,
      ),
      readContract<OraclePrice | null>(rpcUrl, REFLECTOR_ORACLE_ID, "lastprice", [eurcAsset]).catch(
        () => null,
      ),
      readContract<Array<OraclePrice> | null>(rpcUrl, REFLECTOR_ORACLE_ID, "prices", [
        usdcAsset,
        xdr.ScVal.scvU32(5),
      ]).catch(() => null),
    ]);
    const scale = 10 ** Number(dec || 14);
    const nowSec = Math.floor(Date.now() / 1000);
    const usdcUsd =
      spot && spot.price != null ? Number((Number(spot.price) / scale).toFixed(6)) : null;
    const xlmUsd =
      xlmSpot && xlmSpot.price != null ? Number((Number(xlmSpot.price) / scale).toFixed(6)) : null;
    const eurcUsd =
      eurcSpot && eurcSpot.price != null
        ? Number((Number(eurcSpot.price) / scale).toFixed(6))
        : null;
    const updatedAt = Number(spot?.timestamp || xlmSpot?.timestamp || eurcSpot?.timestamp || 0);
    const ageSecs = updatedAt > 0 ? Math.max(0, nowSec - updatedAt) : 0;
    const usdcInPeg = usdcUsd !== null ? usdcUsd >= 0.985 && usdcUsd <= 1.015 : null;
    const eurcInRange = eurcUsd !== null ? eurcUsd >= 0.8 && eurcUsd <= 1.4 : null;

    if (usdcUsd !== null || xlmUsd !== null || eurcUsd !== null) {
      oracleFeeds = {
        contractId: REFLECTOR_ORACLE_ID,
        usdcUsd,
        xlmUsd,
        eurcUsd,
        updatedAt,
        ageSecs,
        usdcInPeg,
        eurcInRange,
      };
    }

    if (spot && spot.price != null && usdcUsd !== null) {
      const twapList = Array.isArray(hist) && hist.length > 0 ? hist : [spot];
      const twapUsd =
        twapList.reduce((acc, p) => acc + Number(p.price) / scale, 0) / twapList.length;
      const fresh = ageSecs <= 1800;
      const healthy = usdcInPeg === true && fresh;
      const reason = !usdcInPeg
        ? `USDC spot $${usdcUsd.toFixed(4)} breached $0.985-$1.015 peg band.`
        : !fresh
          ? `Price feed stale (${Math.round(ageSecs / 60)}m old).`
          : undefined;
      pegGuard = {
        priceUsd: usdcUsd,
        twapUsd: Number(twapUsd.toFixed(6)),
        updatedAt,
        ageSecs,
        healthy,
        ...(reason ? { reason } : {}),
      };
    }
    return { pegGuard, oracleFeeds };
  } catch {
    return { pegGuard: null, oracleFeeds: null };
  }
}

/** How long the contracts stay on the ledger before their storage has to be extended. */
export async function readTtlHealth(
  rpcUrl: string,
  contractIds: string[],
  latestLedger: number,
): Promise<TtlHealthStatus | null> {
  try {
    const ledgerKeys = contractIds.map((cid) => new Contract(cid).getFootprint().toXDR("base64"));
    const ttlRes = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getLedgerEntries",
        params: { keys: ledgerKeys },
      }),
    });
    if (ttlRes.ok) {
      const ttlJson = (await ttlRes.json()) as {
        result?: { entries?: Array<{ liveUntilLedgerSeq?: number }> };
      };
      const entries = ttlJson.result?.entries ?? [];
      if (entries.length > 0) {
        const minRem = Math.min(
          ...entries.map((e) => Math.max(0, Number(e.liveUntilLedgerSeq || 0) - latestLedger)),
        );
        return {
          minRemainingLedgers: minRem,
          minRemainingDays: Math.round((minRem / 17_280) * 10) / 10,
          checkedContracts: entries.length,
          healthy: minRem >= 120_960,
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

/** An issuer that does not answer is left out. The caller reports a short list as unchecked. */
export async function readIssuerFlags(horizonUrl: string): Promise<IssuerAssetFlags[]> {
  const issuers: Array<{ assetSymbol: "USDC" | "EURC"; issuer: string }> = [
    { assetSymbol: "USDC", issuer: "GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56" },
    { assetSymbol: "EURC", issuer: "GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO" },
  ];
  const fetched = await Promise.all(
    issuers.map(async (item): Promise<IssuerAssetFlags | null> => {
      try {
        const res = await fetch(`${horizonUrl}/accounts/${item.issuer}`);
        if (!res.ok) return null;
        const acct = (await res.json()) as {
          flags?: {
            auth_required?: boolean;
            auth_revocable?: boolean;
            auth_immutable?: boolean;
            auth_clawback_enabled?: boolean;
          };
        };
        const f = acct.flags ?? {};
        const authClawbackEnabled = Boolean(f.auth_clawback_enabled);
        return {
          assetSymbol: item.assetSymbol,
          issuer: item.issuer,
          isNative: false,
          authRequired: Boolean(f.auth_required),
          authRevocable: Boolean(f.auth_revocable),
          authImmutable: Boolean(f.auth_immutable),
          authClawbackEnabled,
          clawbackSafe: !authClawbackEnabled,
        };
      } catch {
        return null;
      }
    }),
  );
  return [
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
    ...fetched.filter((x): x is IssuerAssetFlags => x !== null),
  ];
}
