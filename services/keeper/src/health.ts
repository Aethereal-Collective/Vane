import { Contract, rpc as SorobanRpc, xdr } from "@stellar/stellar-sdk";
import type { AlertPayload } from "./alerts";
import { simulateRead } from "./chain";
import { withRpcRetry } from "./rpcRetry";

type Alert = (payload: AlertPayload) => Promise<void>;

export function isReflectorUsdcHealthy(priceUsd: number, ageSecs: number): boolean {
  return priceUsd >= 0.985 && priceUsd <= 1.015 && ageSecs <= 1800;
}

export function isTtlHealthy(remainingLedgers: number): boolean {
  return remainingLedgers >= 120_960;
}

/** True only when the oracle answers with a fresh price inside the band. */
export async function checkUsdcPeg(
  server: SorobanRpc.Server,
  passphrase: string,
  oracleId: string,
  alert: Alert
): Promise<boolean> {
  let pegHealthy = false; // Until the oracle answers. No price is not a good price.
  try {
    const usdcAsset = xdr.ScVal.scvVec([
      xdr.ScVal.scvSymbol("Other"),
      xdr.ScVal.scvSymbol("USDC"),
    ]);
    const [dec, spot] = await Promise.all([
      simulateRead<number>(server, passphrase, oracleId, "decimals"),
      simulateRead<{ price: bigint | number; timestamp: bigint | number } | null>(
        server,
        passphrase,
        oracleId,
        "lastprice",
        [usdcAsset]
      ),
    ]);
    if (spot && spot.price != null) {
      const priceUsd = Number(spot.price) / 10 ** Number(dec || 14);
      const ageSecs = Math.max(0, Math.floor(Date.now() / 1000) - Number(spot.timestamp || 0));
      pegHealthy = isReflectorUsdcHealthy(priceUsd, ageSecs);
      if (!pegHealthy) {
        await alert({
          severity: "CRITICAL",
          title: "USDC Peg Guard Triggered",
          details: `Reflector USDC=$${priceUsd.toFixed(4)} (age ${ageSecs}s). Rebalance halted.`,
        });
      }
    } else {
      throw new Error("the oracle has no USDC price");
    }
  } catch (err) {
    await alert({
      severity: "WARN",
      title: "USDC price could not be read",
      details: `Nothing is moved this cycle. ${err instanceof Error ? err.message : String(err)}`,
    });
  }
  return pegHealthy;
}

/** Warns before the router's storage expires, and also when its lifetime cannot be read. */
export async function checkStorageLifetime(
  server: Pick<SorobanRpc.Server, "getLatestLedger" | "getLedgerEntries">,
  routerId: string,
  alert: Alert
): Promise<void> {
  try {
    const [latest, found] = await withRpcRetry(() =>
      Promise.all([
        server.getLatestLedger(),
        server.getLedgerEntries(new Contract(routerId).getFootprint()),
      ])
    );
    const liveUntil = found.entries[0]?.liveUntilLedgerSeq;
    if (liveUntil == null) throw new Error("the network returned no lifetime for the router");
    const rem = liveUntil - latest.sequence;
    if (isTtlHealthy(rem)) return;
    await alert({
      severity: rem < 34_560 ? "CRITICAL" : "WARN",
      title: "Router Contract Storage TTL Low",
      details: `Remaining TTL is ${rem} ledgers (~${(rem / 17_280).toFixed(1)} days). Extend instance TTL.`,
    });
  } catch (err) {
    await alert({
      severity: "WARN",
      title: "Router storage lifetime could not be read",
      details: err instanceof Error ? err.message : String(err),
    });
  }
}
