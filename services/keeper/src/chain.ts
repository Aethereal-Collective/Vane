import {
  Account,
  Address,
  Contract,
  Keypair,
  TransactionBuilder,
  scValToNative,
  xdr,
  rpc as SorobanRpc,
} from "@stellar/stellar-sdk";
import { withRpcRetry } from "./rpcRetry";
import type { VaultStateSnapshot, VenueSnapshot } from "./waterfill";

const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export function simulateRead<T>(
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
  const res = await fetch(server.serverURL, {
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

export async function submitSignedCall(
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

export async function readSnapshot(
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
