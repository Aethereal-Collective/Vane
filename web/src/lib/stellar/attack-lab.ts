import {
  Account,
  Address,
  Contract,
  nativeToScVal,
  scValToNative,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { NETWORK_CONFIG, type NetworkMode, VAULTS } from "../config.js";
import { withRpcRetry } from "../rpcRetry.js";
import { DUMMY_SOURCE } from "../soroban/read.js";
import { simulateRead } from "./rpc.js";

export interface LiveAttackProbeResult {
  id: string;
  title: string;
  target: string;
  contractId: string;
  expectedGuard: string;
  passed: boolean;
  latencyMs: number;
  rawOutcome: string;
}

async function simulateRawProbe(
  network: NetworkMode,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
): Promise<{ ok: boolean; latencyMs: number; rawOutcome: string }> {
  const t0 = performance.now();
  const rpcUrl = NETWORK_CONFIG[network].rpcUrl;
  const contract = new Contract(contractId);
  const dummyAccount = new Account(DUMMY_SOURCE, "0");
  const tx = new TransactionBuilder(dummyAccount, {
    fee: "100",
    networkPassphrase: NETWORK_CONFIG[network].networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const ask = async () => {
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
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const answer = (await res.json()) as {
      error?: { message?: string };
      result?: {
        error?: string;
        results?: Array<{ xdr?: string }>;
      };
    };
    if (answer.error) throw new Error(answer.error.message || "RPC error");
    return answer;
  };
  let json: Awaited<ReturnType<typeof ask>>;
  try {
    json = await withRpcRetry(ask);
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - t0),
      rawOutcome: err instanceof Error ? err.message : String(err),
    };
  }
  const latencyMs = Math.round(performance.now() - t0);
  if (json.result?.error) {
    return { ok: false, latencyMs, rawOutcome: json.result.error };
  }
  const retvalXdr = json.result?.results?.[0]?.xdr;
  if (!retvalXdr) {
    return { ok: true, latencyMs, rawOutcome: "void" };
  }
  const decoded = scValToNative(xdr.ScVal.fromXDR(retvalXdr, "base64"));
  return { ok: true, latencyMs, rawOutcome: String(decoded) };
}

/**
 * Simulation records the required signatures without checking them, so the owner and curator probes below
 * run as if the real key had signed. A block there means the contract stops the key holder too.
 */
export async function runLiveOnChainAttackLab(
  network: NetworkMode = "testnet",
): Promise<LiveAttackProbeResult[]> {
  const xlmRouter = VAULTS.xlm.routerId;
  const [nonce, adapters] = await Promise.all([
    simulateRead<bigint>(network, xlmRouter, "guardian_pq_nonce"),
    simulateRead<Array<Record<string, unknown>>>(network, xlmRouter, "get_adapters"),
  ]);
  const target = adapters[0];
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
  const u32 = (n: number) => nativeToScVal(n, { type: "u32" });

  const probes: Array<{
    id: string;
    title: string;
    method: string;
    args: xdr.ScVal[];
    expectedGuard: string;
    expect: string;
  }> = [
    {
      id: "cap87-pq",
      title: "Pause the vault with a forged post-quantum signature",
      method: "pq_emergency_pause",
      // The live nonce, so the call reaches signature verification.
      args: [
        nativeToScVal(true, { type: "bool" }),
        nativeToScVal(BigInt(nonce), { type: "u64" }),
        nativeToScVal(deadline, { type: "u64" }),
        nativeToScVal(new Uint8Array(3309), { type: "bytes" }),
      ],
      expectedGuard: "ML-DSA-65 verification fails",
      expect: "Error(Crypto",
    },
    {
      id: "owner-fee",
      title: "Owner key doubles the fee without notice",
      method: "set_performance_fee_bps",
      args: [u32(2_000)],
      expectedGuard: "TimelockRequired (#19)",
      expect: "Error(Contract, #19)",
    },
    {
      id: "curator-cap",
      title: "Curator key sends everything to one venue",
      method: "set_adapter_caps",
      args: [
        new Address(String(target.adapter)).toScVal(),
        u32(10_000),
        nativeToScVal(BigInt(String(target.max_absolute_cap)) * 10n, { type: "i128" }),
        u32(0),
      ],
      expectedGuard: "TimelockRequired (#19)",
      expect: "Error(Contract, #19)",
    },
    {
      id: "curator-exit-floor",
      title: "Curator key switches off the exit test",
      method: "set_min_exit_bps",
      args: [u32(0)],
      expectedGuard: "TimelockRequired (#19)",
      expect: "Error(Contract, #19)",
    },
    {
      id: "max-rate-ceiling",
      title: "Curator key lifts the yield speed limit past 200%",
      method: "set_max_rate_bps",
      args: [u32(25_000)],
      expectedGuard: "InvalidConfig (#5)",
      expect: "Error(Contract, #5)",
    },
  ];

  return Promise.all(
    probes.map(async ({ method, args, expect, ...probe }) => {
      const r = await simulateRawProbe(network, xlmRouter, method, args);
      return {
        ...probe,
        target: "vXLM Router",
        contractId: xlmRouter,
        passed: !r.ok && r.rawOutcome.includes(expect),
        latencyMs: r.latencyMs,
        rawOutcome: r.rawOutcome,
      };
    }),
  );
}
