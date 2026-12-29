import { rpc } from "@stellar/stellar-sdk";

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
