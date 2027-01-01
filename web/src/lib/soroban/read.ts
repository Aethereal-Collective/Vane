import { withRpcRetry } from "../rpcRetry.js";
import {
  Account,
  Contract,
  Networks,
  TransactionBuilder,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

/** A simulated read needs a source account, and any valid address will do. */
export const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

/** Simulates one contract call and returns its result as plain values. Nothing is signed or sent. */
export async function readContract<T>(
  rpcUrl: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = [],
  networkPassphrase: string = Networks.TESTNET,
): Promise<T> {
  const contract = new Contract(contractId);
  const dummyAccount = new Account(DUMMY_SOURCE, "0");
  const tx = new TransactionBuilder(dummyAccount, {
    fee: "100",
    networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  // Direct JSON-RPC call + results[0].xdr decode avoids @stellar/stellar-sdk
  // crashing on Protocol 30 diagnostic events (ScValType 22).
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "simulateTransaction",
    params: { transaction: tx.toXDR() },
  });

  return withRpcRetry(async () => {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Soroban RPC HTTP ${res.status} for ${method}`);
    const json = (await res.json()) as {
      error?: { message?: string };
      result?: {
        error?: string;
        results?: Array<{ xdr?: string }>;
      };
    };
    if (json.error) throw new Error(json.error.message || `Soroban RPC error for ${method}`);
    if (json.result?.error) throw new Error(json.result.error);
    const retvalXdr = json.result?.results?.[0]?.xdr;
    if (!retvalXdr) throw new Error(`No simulation result for ${method}`);
    return scValToNative(xdr.ScVal.fromXDR(retvalXdr, "base64")) as T;
  });
}
