import {
  Account,
  Address,
  Contract,
  rpc,
  scValToNative,
  SorobanDataBuilder,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { withRpcRetry } from "./rpcRetry.js";

/**
 * A deposit rehearses the venue's exit and rolls it back. The network counts the entries that rehearsal
 * touched as writes, but simulation does not, so the simulated limits need headroom.
 */
export function withRehearsalHeadroom(
  sim: rpc.Api.SimulateTransactionResponse
): rpc.Api.SimulateTransactionSuccessResponse {
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const res = sim.transactionData.build().resources;
  sim.transactionData.setResources(
    Math.ceil(res.instructions * 1.05),
    res.diskReadBytes,
    res.writeBytes + 2_048
  );
  sim.minResourceFee = String(BigInt(sim.minResourceFee) * 2n);
  return sim;
}

type Simulated = rpc.Api.SimulateTransactionSuccessResponse;

const MAX_INSTRUCTIONS = 400_000_000;
const VENUE_INSTRUCTIONS = 50_000_000;
const VENUE_WRITE_BYTES = 16_384;

/**
 * The vault picks a venue when the transaction runs, not when it is simulated. If someone else deposits in
 * between, it can pick another venue, and the network rejects any entry the transaction did not declare.
 * This declares the entries of every venue and of both fee receivers, so the deposit lands either way.
 */
async function coverEveryVenue(
  server: rpc.Server,
  passphrase: string,
  source: string,
  routerId: string,
  sim: Simulated
): Promise<Simulated> {
  const router = new Contract(routerId);
  const read = async (method: string, ...args: xdr.ScVal[]): Promise<Simulated> => {
    const tx = new TransactionBuilder(new Account(source, "0"), { fee: "100", networkPassphrase: passphrase })
      .addOperation(router.call(method, ...args))
      .setTimeout(30)
      .build();
    const res = await withRpcRetry(() => server.simulateTransaction(tx));
    if (!rpc.Api.isSimulationSuccess(res)) throw new Error(`${method} could not be simulated`);
    return res;
  };

  const [adapters, roles] = (await Promise.all([read("get_adapters"), read("get_roles")])).map((s) =>
    scValToNative(s.result!.retval)
  ) as [Array<{ adapter: string }>, { fee_receiver: string; protocol_treasury: string }];
  // A venue that cannot be simulated is left out: the deposit then works as it would without this step.
  const legs = (
    await Promise.allSettled(adapters.map((a) => read("exit_leg", new Address(a.adapter).toScVal())))
  ).flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));

  const own = sim.transactionData.build().resources;
  const footprints = [own, ...legs.map((l) => l.transactionData.build().resources)].map((r) => r.footprint);
  const refused = adapters.map((a) =>
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(routerId).toScAddress(),
        key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("ExitRefusedAt"), new Address(a.adapter).toScVal()]),
        durability: xdr.ContractDataDurability.temporary,
      })
    )
  );
  // The fee is minted while the transaction runs, so a gain that appears after simulation writes these two balances.
  const feeBalances = [roles.fee_receiver, roles.protocol_treasury].map((who) =>
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(routerId).toScAddress(),
        key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("ShareBalance"), new Address(who).toScVal()]),
        durability: xdr.ContractDataDurability.persistent,
      })
    )
  );
  const byKey = (keys: readonly xdr.LedgerKey[]) => new Map(keys.map((k) => [k.toXDR("base64"), k]));
  const readWrite = byKey([...footprints.flatMap((f) => f.readWrite), ...refused, ...feeBalances]);
  const readOnly = byKey(footprints.flatMap((f) => f.readOnly));
  for (const k of readWrite.keys()) readOnly.delete(k);

  // Stellar refunds the unused part of this limit that covers rent and events.
  sim.minResourceFee = String(legs.reduce((n, l) => n + BigInt(l.minResourceFee), BigInt(sim.minResourceFee)));
  sim.transactionData = new SorobanDataBuilder(sim.transactionData.build())
    .setFootprint([...readOnly.values()], [...readWrite.values()])
    .setResources(
      Math.min(MAX_INSTRUCTIONS, own.instructions + VENUE_INSTRUCTIONS),
      own.diskReadBytes + legs.reduce((n, l) => n + l.transactionData.build().resources.diskReadBytes, 0),
      own.writeBytes + VENUE_WRITE_BYTES
    )
    .setResourceFee(sim.minResourceFee);
  return sim;
}

/** Prepares simulated limits for a vault transaction so it still fits when other users change the vault first. */
export async function withVaultHeadroom(
  server: rpc.Server,
  passphrase: string,
  source: string,
  routerId: string,
  simulated: rpc.Api.SimulateTransactionResponse
): Promise<Simulated> {
  const sim = withRehearsalHeadroom(simulated);
  return coverEveryVenue(server, passphrase, source, routerId, sim).catch(() => sim);
}
