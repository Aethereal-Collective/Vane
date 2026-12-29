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
import { dispatchAlert, type AlertConfig } from "./alerts";
import {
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

export interface KeeperCycleResult {
  dryRun: boolean;
  paused: boolean;
  anchorHealthy: boolean;
  harvestedTx?: string;
  routeTxs: string[];
  rebalanceTxs: string[];
  plannedMoves: RebalanceMove[];
  alertsSent: number;
}

const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const SCALE_STROOPS = 10_000_000n;

async function simulateRead<T>(
  server: SorobanRpc.Server,
  passphrase: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = []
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
): Promise<string> {
  const account = await server.getAccount(signer.publicKey());
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(account, { fee: "100000", networkPassphrase: passphrase })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (SorobanRpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  // A rolled-back exit rehearsal leaves entries that simulation does not count as writes but the network does.
  const res = sim.transactionData.build().resources;
  sim.transactionData.setResources(
    Math.ceil(res.instructions * 1.05),
    res.diskReadBytes,
    res.writeBytes + 2_048
  );
  sim.minResourceFee = String(BigInt(sim.minResourceFee) * 2n);
  const prepared = SorobanRpc.assembleTransaction(tx, sim).build();
  prepared.sign(signer);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") {
    throw new Error(`Transaction rejected: ${JSON.stringify(sent.errorResult)}`);
  }
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const st = await server.getTransaction(sent.hash);
    if (st.status === "SUCCESS") return sent.hash;
    if (st.status === "FAILED") throw new Error(`Transaction failed: ${sent.hash}`);
  }
  return sent.hash;
}

function parseStatus(raw: unknown): VenueSnapshot["status"] {
  const s = Array.isArray(raw) ? String(raw[0]) : String(raw);
  if (s === "WindDown" || s === "1") return "WindDown";
  if (s === "Impaired" || s === "2") return "Impaired";
  if (s === "Removed" || s === "3") return "Removed";
  return "Active";
}

export async function runKeeperCycle(env: KeeperEnv): Promise<KeeperCycleResult> {
  const dryRun = env.DRY_RUN !== "false";
  const server = new SorobanRpc.Server(env.STELLAR_RPC_URL);
  const passphrase = env.STELLAR_NETWORK_PASSPHRASE;
  const routerId = env.VANE_ROUTER_ID;

  let alertsSent = 0;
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

  if (vault.paused) {
    await dispatchAlert(
      {
        severity: "CRITICAL",
        title: "Vault is PAUSED",
        details: `Router ${routerId} is currently paused. Guardian action required.`,
      },
      env
    );
    alertsSent++;
  }

  const anchorHealthy = await simulateRead<boolean>(
    server,
    passphrase,
    routerId,
    "check_price_anchor"
  );
  if (!anchorHealthy) {
    await dispatchAlert(
      {
        severity: "CRITICAL",
        title: "Price Anchor Deviation Detected",
        details: `check_price_anchor() returned false on ${routerId}.`,
      },
      env
    );
    alertsSent++;
  }

  const oracleId = env.REFLECTOR_ORACLE_ID || DEFAULT_REFLECTOR_ORACLE_ID;
  let pegHealthy = true;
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
      if (!isReflectorUsdcHealthy(priceUsd, ageSecs)) {
        pegHealthy = false;
        await dispatchAlert(
          {
            severity: "CRITICAL",
            title: "USDC Peg Guard Triggered",
            details: `Reflector USDC=$${priceUsd.toFixed(4)} (age ${ageSecs}s). Rebalance halted.`,
          },
          env
        );
        alertsSent++;
      }
    }
  } catch {
    // Non-fatal if oracle RPC temporarily unreachable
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
        await dispatchAlert(
          {
            severity: rem < 34_560 ? "CRITICAL" : "WARN",
            title: "Router Contract Storage TTL Low",
            details: `Remaining TTL is ${rem} ledgers (~${(rem / 17_280).toFixed(1)} days). Extend instance TTL.`,
          },
          env
        );
        alertsSent++;
      }
    }
  } catch {
    // Non-fatal if TTL check skipped
  }

  const rawAdapters = await simulateRead<Array<Record<string, unknown>>>(
    server,
    passphrase,
    routerId,
    "get_adapters"
  );

  const venues: VenueSnapshot[] = await Promise.all(
    rawAdapters.map(async (cfg) => {
      const adapter = String(cfg.adapter);
      const m = await simulateRead<Record<string, unknown>>(server, passphrase, adapter, "metrics");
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

  const minMoveUsd = BigInt(Math.max(1, Number(env.MIN_REBALANCE_USD ?? "25")));
  const plannedMoves = planWaterFillRebalances(vault, venues, {
    minMoveStroops: minMoveUsd * SCALE_STROOPS,
    maxMovesPerCycle: 4,
  });

  const rebalanceTxs: string[] = [];
  let harvestedTx: string | undefined;
  const routeTxs: string[] = [];

  if (!dryRun && env.ALLOCATOR_SECRET && !vault.paused && pegHealthy) {
    const signer = Keypair.fromSecret(env.ALLOCATOR_SECRET);

    if (anchorHealthy) {
      await submitSignedCall(server, passphrase, signer, routerId, "check_price_anchor");
    }
    harvestedTx = await submitSignedCall(server, passphrase, signer, routerId, "harvest_and_accrue");

    const targetBuffer = (vault.totalAssets * BigInt(vault.idleBufferBps)) / 10_000n;
    if (vault.idleAssets > targetBuffer + minMoveUsd * SCALE_STROOPS) {
      // One venue per transaction: the router rehearses the exit and sends nothing if the test fails.
      const ranked = venues
        .filter((v) => v.status === "Active")
        .sort((a, b) => riskAdjustedScore(b.apyBps, b.riskTier) - riskAdjustedScore(a.apyBps, a.riskTier));
      for (const v of ranked) {
        routeTxs.push(
          await submitSignedCall(server, passphrase, signer, routerId, "route_to", [
            new Address(v.adapter).toScVal(),
            nativeToScVal(vault.idleAssets, { type: "i128" }),
          ])
        );
      }
    }

    for (const move of plannedMoves) {
      const tx = await submitSignedCall(server, passphrase, signer, routerId, "rebalance", [
        new Address(move.fromAdapter).toScVal(),
        new Address(move.toAdapter).toScVal(),
        nativeToScVal(move.amountStroops, { type: "i128" }),
      ]);
      rebalanceTxs.push(tx);
    }

    if (rebalanceTxs.length > 0) {
      await dispatchAlert(
        {
          severity: "INFO",
          title: `Executed ${rebalanceTxs.length} rebalance(s)`,
          details: plannedMoves
            .map((m) => `${m.reason} ($${(Number(m.amountStroops) / 1e7).toFixed(2)})`)
            .join("\n"),
        },
        env
      );
      alertsSent++;
    }
  }

  return {
    dryRun,
    paused: vault.paused,
    anchorHealthy,
    harvestedTx,
    routeTxs,
    rebalanceTxs,
    plannedMoves,
    alertsSent,
  };
}
