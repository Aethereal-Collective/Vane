import {
  Account,
  Address,
  Contract,
  Keypair,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
  rpc as SorobanRpc,
} from "@stellar/stellar-sdk";
import { withRpcRetry } from "./rpcRetry";
import { dispatchAlert, type AlertConfig, type AlertPayload } from "./alerts";
import {
  planBufferRefill,
  planWaterFillRebalances,
  riskAdjustedScore,
  type RebalanceMove,
  type VaultStateSnapshot,
  type VenueSnapshot,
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

export function isReflectorUsdcHealthy(priceUsd: number, ageSecs: number): boolean {
  return priceUsd >= 0.985 && priceUsd <= 1.015 && ageSecs <= 1800;
}

export function isTtlHealthy(remainingLedgers: number): boolean {
  return remainingLedgers >= 120_960;
}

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

const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

function simulateRead<T>(
  server: SorobanRpc.Server,
  passphrase: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = []
): Promise<T> {
  return withRpcRetry(() => simulateOnce<T>(server, passphrase, contractId, method, args));
}

async function simulateOnce<T>(
  server: SorobanRpc.Server,
  passphrase: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[]
): Promise<T> {
  const contract = new Contract(contractId);
  const dummy = new Account(DUMMY_SOURCE, "0");
  const tx = new TransactionBuilder(dummy, { fee: "100", networkPassphrase: passphrase })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();
  const rpcUrl = (server as unknown as { serverURL?: { toString(): string } }).serverURL?.toString() || "https://soroban-testnet.stellar.org";
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "simulateTransaction",
      params: { transaction: tx.toXDR() },
    }),
  });
  if (!res.ok) throw new Error(`Soroban RPC HTTP ${res.status} for ${method}`);
  const json = (await res.json()) as {
    error?: { message?: string };
    result?: { error?: string; results?: Array<{ xdr?: string }> };
  };
  if (json.error) throw new Error(json.error.message || `RPC error for ${method}`);
  if (json.result?.error) throw new Error(json.result.error);
  const retXdr = json.result?.results?.[0]?.xdr;
  if (!retXdr) {
    throw new Error(`No simulation result for ${method}`);
  }
  return scValToNative(xdr.ScVal.fromXDR(retXdr, "base64")) as T;
}

async function submitSignedCall(
  server: SorobanRpc.Server,
  passphrase: string,
  signer: Keypair,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = []
): Promise<{ hash: string; value: unknown }> {
  const account = await withRpcRetry(() => server.getAccount(signer.publicKey()));
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(account, { fee: "100000", networkPassphrase: passphrase })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();
  const sim = await withRpcRetry(() => server.simulateTransaction(tx));
  if (SorobanRpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  // A rolled-back exit rehearsal leaves entries that simulation does not count as writes but the network does.
  const res = sim.transactionData.build().resources;
  sim.transactionData.setResources(
    Math.ceil(res.instructions * 1.05),
    res.diskReadBytes,
    res.writeBytes + 2_048
  );
  sim.minResourceFee = String(BigInt(sim.minResourceFee) * 2n);
  // A fee that is zero in simulation can be above zero on chain, and then the call writes both fee balances.
  const roles = await simulateRead<{ fee_receiver: string; protocol_treasury: string }>(
    server,
    passphrase,
    contractId,
    "get_roles"
  );
  const feeKeys = [roles.fee_receiver, roles.protocol_treasury].map((who) =>
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(contractId).toScAddress(),
        key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("ShareBalance"), new Address(who).toScVal()]),
        durability: xdr.ContractDataDurability.persistent,
      })
    )
  );
  const writes = new Map([...res.footprint.readWrite, ...feeKeys].map((k) => [k.toXDR("base64"), k]));
  sim.transactionData.setFootprint(
    res.footprint.readOnly.filter((k) => !writes.has(k.toXDR("base64"))),
    [...writes.values()]
  );
  const prepared = SorobanRpc.assembleTransaction(tx, sim).build();
  prepared.sign(signer);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") {
    throw new Error(`Transaction rejected: ${JSON.stringify(sent.errorResult)}`);
  }
  if (sent.status === "TRY_AGAIN_LATER") {
    throw new Error(`The network is busy and did not take ${method}.`);
  }
  // The transaction is valid for 60 seconds, so by the end of this loop it has landed or expired.
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const st = await server.getTransaction(sent.hash).catch(() => null);
    if (!st) continue;
    if (st.status === "SUCCESS") {
      return { hash: sent.hash, value: st.returnValue ? scValToNative(st.returnValue) : null };
    }
    if (st.status === "FAILED") throw new Error(`Transaction failed: ${sent.hash}`);
  }
  throw new Error(`No result for ${method}: ${sent.hash}`);
}

function parseStatus(raw: unknown): VenueSnapshot["status"] {
  const s = Array.isArray(raw) ? String(raw[0]) : String(raw);
  if (s === "WindDown" || s === "1") return "WindDown";
  if (s === "Impaired" || s === "2") return "Impaired";
  if (s === "Removed" || s === "3") return "Removed";
  return "Active";
}

async function readSnapshot(
  server: SorobanRpc.Server,
  passphrase: string,
  routerId: string
): Promise<{ vault: VaultStateSnapshot; venues: VenueSnapshot[]; unreadable: string[] }> {
  const rawState = await simulateRead<Record<string, unknown>>(
    server,
    passphrase,
    routerId,
    "get_vault_state"
  );
  const vault: VaultStateSnapshot = {
    paused: Boolean(rawState.paused),
    totalAssets: BigInt(String(rawState.total_assets ?? 0)),
    idleAssets: BigInt(String(rawState.idle_assets ?? 0)),
    sharePrice: BigInt(String(rawState.share_price ?? 10_000_000)),
    highWaterMark: BigInt(String(rawState.high_water_mark ?? 10_000_000)),
    idleBufferBps: Number(rawState.idle_buffer_bps ?? 1000),
  };

  const rawAdapters = await simulateRead<Array<Record<string, unknown>>>(
    server,
    passphrase,
    routerId,
    "get_adapters"
  );

  const unreadable: string[] = [];
  const read = await Promise.all(
    rawAdapters.map(async (cfg): Promise<VenueSnapshot | null> => {
      const adapter = String(cfg.adapter);
      let m: Record<string, unknown>;
      try {
        m = await simulateRead<Record<string, unknown>>(server, passphrase, adapter, "metrics");
      } catch {
        // One silent venue must not stop the others; without figures it is left out of every plan.
        if (parseStatus(cfg.status) !== "Removed") unreadable.push(adapter);
        return null;
      }
      return {
        adapter,
        name: String(m.name ?? adapter.slice(0, 8)),
        status: parseStatus(cfg.status),
        riskTier: Number(cfg.risk_tier ?? 2),
        apyBps: Number(m.apy_bps ?? 0),
        utilizationBps: Number(m.utilization_bps ?? 0),
        maxUtilBps: Number(cfg.max_util_bps ?? 9000),
        maxAllocationBps: Number(cfg.max_allocation_bps ?? 0),
        maxAbsoluteCap: BigInt(String(cfg.max_absolute_cap ?? 0)),
        realAssets: BigInt(String(m.real_assets ?? 0)),
      };
    })
  );

  return { vault, venues: read.filter((v): v is VenueSnapshot => v !== null), unreadable };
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

  try {
    const latestInfo = await server.getLatestLedger();
    const instanceKey = xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: xdr.ScAddress.scAddressTypeContract(
          StrKey.decodeContract(routerId) as unknown as xdr.ContractId
        ),
        key: xdr.ScVal.scvLedgerKeyContractInstance(),
        durability: xdr.ContractDataDurability.persistent,
      })
    );
    const entriesRes = await server.getLedgerEntries(instanceKey);
    const entry = entriesRes.entries?.[0];
    if (entry?.liveUntilLedgerSeq != null) {
      const rem = Number(entry.liveUntilLedgerSeq) - latestInfo.sequence;
      if (!isTtlHealthy(rem)) {
        await alert({
          severity: rem < 34_560 ? "CRITICAL" : "WARN",
          title: "Router Contract Storage TTL Low",
          details: `Remaining TTL is ${rem} ledgers (~${(rem / 17_280).toFixed(1)} days). Extend instance TTL.`,
        });
      }
    }
  } catch {
    // Non-fatal if TTL check skipped
  }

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
