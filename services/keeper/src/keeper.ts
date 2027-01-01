import { Address, Keypair, nativeToScVal, xdr, rpc as SorobanRpc } from "@stellar/stellar-sdk";
import { dispatchAlert, type AlertConfig, type AlertPayload } from "./alerts";
import { readSnapshot, simulateRead, submitSignedCall } from "./chain";
import { checkStorageLifetime, checkUsdcPeg } from "./health";
import {
  planBufferRefill,
  planWaterFillRebalances,
  riskAdjustedScore,
  type RebalanceMove,
} from "./waterfill";

export interface KeeperEnv extends AlertConfig {
  STELLAR_RPC_URL: string;
  STELLAR_NETWORK_PASSPHRASE: string;
  VANE_ROUTER_ID: string;
  REFLECTOR_ORACLE_ID?: string;
  ALLOCATOR_SECRET?: string;
  DRY_RUN?: string;
  MIN_REBALANCE_USD?: string;
  MAX_ANCHOR_WARN_BPS?: string;
}

const DEFAULT_REFLECTOR_ORACLE_ID = "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";

/** Smallest move worth its fee, in vault units. Fractions are allowed so a small vault is kept in order too. */
export function minMoveStroops(raw = "25"): bigint {
  const units = Number(raw);
  return BigInt(Math.round((units > 0 && Number.isFinite(units) ? units : 25) * 1e7)) || 1n;
}

export interface KeeperCycleResult {
  dryRun: boolean;
  paused: boolean;
  anchorHealthy: boolean;
  harvestedTx?: string;
  routeTxs: string[];
  rebalanceTxs: string[];
  refillTxs: string[];
  plannedRefills: ReturnType<typeof planBufferRefill>;
  plannedMoves: RebalanceMove[];
  alertsSent: number;
  errors: string[];
}

/** A cycle that dies silently looks the same as a quiet market, so a crash always alerts first. */
export async function runKeeperCycle(env: KeeperEnv): Promise<KeeperCycleResult> {
  try {
    return await runCycle(env);
  } catch (err) {
    await dispatchAlert(
      {
        severity: "CRITICAL",
        title: "Keeper cycle failed",
        details: `${env.VANE_ROUTER_ID}: ${err instanceof Error ? err.message : String(err)}`,
      },
      env
    );
    throw err;
  }
}

async function runCycle(env: KeeperEnv): Promise<KeeperCycleResult> {
  const dryRun = env.DRY_RUN !== "false";
  const server = new SorobanRpc.Server(env.STELLAR_RPC_URL);
  const passphrase = env.STELLAR_NETWORK_PASSPHRASE;
  const routerId = env.VANE_ROUTER_ID;

  let alertsSent = 0;
  const alert = async (payload: AlertPayload) => {
    const { sentTelegram, sentDiscord } = await dispatchAlert(payload, env);
    if (sentTelegram || sentDiscord) alertsSent++;
  };
  const { vault, venues, unreadable } = await readSnapshot(server, passphrase, routerId);

  if (unreadable.length > 0) {
    await alert({
      severity: "CRITICAL",
      title: `${unreadable.length} venue(s) do not answer`,
      details: unreadable.join("\n"),
    });
  }

  if (vault.paused) {
    await alert({
      severity: "CRITICAL",
      title: "Vault is PAUSED",
      details: `Router ${routerId} is currently paused. Guardian action required.`,
    });
  }

  const anchorHealthy = await simulateRead<boolean>(
    server,
    passphrase,
    routerId,
    "check_price_anchor"
  );
  if (!anchorHealthy) {
    await alert({
      severity: "CRITICAL",
      title: "Price Anchor Deviation Detected",
      details: `check_price_anchor() returned false on ${routerId}. A live keeper now pauses the vault.`,
    });
  }

  const oracleId = env.REFLECTOR_ORACLE_ID || DEFAULT_REFLECTOR_ORACLE_ID;
  const pegHealthy = await checkUsdcPeg(server, passphrase, oracleId, alert);
  await checkStorageLifetime(server, routerId, alert);

  const minMove = minMoveStroops(env.MIN_REBALANCE_USD);
  const plannedMoves = planWaterFillRebalances(vault, venues, {
    minMoveStroops: minMove,
    maxMovesPerCycle: 4,
  });

  const plannedRefills = planBufferRefill(vault, venues, minMove);

  const rebalanceTxs: string[] = [];
  const refillTxs: string[] = [];
  let harvestedTx: string | undefined;
  const routeTxs: string[] = [];
  const errors: string[] = [];

  if (!dryRun && env.ALLOCATOR_SECRET && !vault.paused) {
    const signer = Keypair.fromSecret(env.ALLOCATOR_SECRET);
    let coolingDown = false;
    const attempt = async (what: string, txs: string[], method: string, args: xdr.ScVal[] = []) => {
      const submit = () => submitSignedCall(server, passphrase, signer, routerId, method, args);
      try {
        // The vault can change between simulation and execution. The network then rolls everything back, so try once more.
        const { hash, value } = await submit().catch((err) => {
          if (String(err).includes("Transaction failed")) return submit();
          throw err;
        });
        if (method === "route_to" && value === 0n) return false; // Accepted, but the venue was refused.
        txs.push(hash);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        coolingDown = msg.includes("Error(Contract, #40)");
        if (!coolingDown) errors.push(`${what}: ${msg}`);
        return false;
      }
    };

    // On chain this call pauses the vault when the price is off, so it matters most when the check failed.
    await attempt("price anchor check", [], "check_price_anchor");
    const mayMove = anchorHealthy && pegHealthy;
    if (mayMove) {
      const harvests: string[] = [];
      await attempt("harvest", harvests, "harvest_and_accrue");
      harvestedTx = harvests[0];
    }

    // Cash for withdrawals comes first. A venue whose rehearsed exit pays badly right now is left alone.
    if (mayMove && plannedRefills.length > 0) {
      const minExitBps = Number(await simulateRead(server, passphrase, routerId, "min_exit_bps").catch(() => 0)) || 9_900;
      for (const refill of plannedRefills) {
        const venue = new Address(refill.adapter).toScVal();
        const leg = await simulateRead<{ recoverable_bps?: number }>(server, passphrase, routerId, "exit_leg", [
          venue,
        ]).catch(() => null);
        if (Number(leg?.recoverable_bps ?? 0) < minExitBps) {
          errors.push(`refill from ${refill.name}: the exit test pays below ${minExitBps / 100}%`);
          continue;
        }
        await attempt(`refill from ${refill.name}`, refillTxs, "force_deallocate", [
          new Address(signer.publicKey()).toScVal(),
          venue,
          nativeToScVal(refill.amountStroops, { type: "i128" }),
        ]);
      }
    }

    // Moves come before new cash, or the cash fills the room that an over-limit venue has to drain into.
    let live = await readSnapshot(server, passphrase, routerId);
    const doneMoves: RebalanceMove[] = [];
    const plan = mayMove
      ? planWaterFillRebalances(live.vault, live.venues, { minMoveStroops: minMove, maxMovesPerCycle: 4 })
      : [];
    for (const move of plan) {
      const from = new Address(move.fromAdapter).toScVal();
      const amount = nativeToScVal(move.amountStroops, { type: "i128" });
      const failures = errors.length;
      let ok = await attempt(move.reason, rebalanceTxs, "rebalance", [
        from,
        new Address(move.toAdapter).toScVal(),
        amount,
      ]);
      if (!ok && errors.length > failures && errors[failures].includes("Error(Budget, ExceededLimit)")) {
        // Too large for one transaction on a vault with many venues: pull to cash here, and the routing step sends it on.
        errors.length = failures;
        ok = await attempt(`${move.reason} (to cash)`, rebalanceTxs, "force_deallocate", [
          new Address(signer.publicKey()).toScVal(),
          from,
          amount,
        ]);
      }
      if (ok) doneMoves.push(move);
      if (coolingDown) break; // The rest of the plan waits for the next cycle.
    }

    // One venue per transaction: the router rehearses the exit and sends nothing if the test fails.
    const ranked = venues
      .filter((v) => v.status === "Active")
      .sort((a, b) => riskAdjustedScore(b.apyBps, b.riskTier) - riskAdjustedScore(a.apyBps, a.riskTier));
    if (rebalanceTxs.length > 0) live = await readSnapshot(server, passphrase, routerId);
    for (const v of mayMove ? ranked : []) {
      const targetBuffer = (live.vault.totalAssets * BigInt(live.vault.idleBufferBps)) / 10_000n;
      if (live.vault.idleAssets <= targetBuffer + minMove) break;
      await attempt(`route to ${v.name}`, routeTxs, "route_to", [
        new Address(v.adapter).toScVal(),
        nativeToScVal(live.vault.idleAssets, { type: "i128" }),
      ]);
      live = await readSnapshot(server, passphrase, routerId);
    }

    if (errors.length > 0) {
      await alert({
        severity: "WARN",
        title: `${errors.length} keeper transaction(s) did not go through`,
        details: errors.join("\n"),
      });
    }
    if (rebalanceTxs.length > 0) {
      await alert({
        severity: "INFO",
        title: `Executed ${rebalanceTxs.length} rebalance(s)`,
        details: doneMoves
          .map((m) => `${m.reason} (${(Number(m.amountStroops) / 1e7).toFixed(2)} units)`)
          .join("\n"),
      });
    }
  }

  return {
    dryRun,
    paused: vault.paused,
    anchorHealthy,
    harvestedTx,
    routeTxs,
    rebalanceTxs,
    refillTxs,
    plannedRefills,
    plannedMoves,
    alertsSent,
    errors,
  };
}
