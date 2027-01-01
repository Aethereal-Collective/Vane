import { Address, rpc as SorobanRpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { NETWORK_CONFIG, type VaultId, VAULTS } from "../config.js";
import { parseAdapterStatus, simulateRead } from "./rpc.js";

export function getExitProfile(tag: string): "Instant" | "Queued" | "Fixed-Term" {
  if (tag === "spectra") return "Fixed-Term";
  if (tag === "zenex" || tag === "axis") return "Queued";
  return "Instant";
}

export interface ExitLeg {
  adapter: string;
  claimed: number;
  recoverable: number;
  recoverableBps: number;
  /** Set only for a venue that holds nothing because its last test failed. */
  refusal?: ExitRefusal;
}

/** The vault tested this venue's exit, too little came back, and it sent nothing. */
export interface ExitRefusal {
  amount: number;
  recoveredBps: number;
  requiredBps: number;
  at: string;
  txHash: string;
}

/** Latest refusal per venue in the last 10 hours or so. Extra evidence only, so a failed read returns none. */
async function fetchExitRefusals(routerId: string): Promise<Map<string, ExitRefusal>> {
  const latest = new Map<string, ExitRefusal>();
  try {
    const server = new SorobanRpc.Server(NETWORK_CONFIG.testnet.rpcUrl);
    const { sequence } = await server.getLatestLedger();
    const { events } = await server.getEvents({
      startLedger: sequence - 7_000,
      filters: [
        {
          type: "contract",
          contractIds: [routerId],
          topics: [[xdr.ScVal.scvSymbol("exit_refused").toXDR("base64"), "*"]],
        },
      ],
      limit: 200,
    });
    for (const e of events) {
      const v = scValToNative(e.value) as {
        amount: bigint;
        recovered_bps: number;
        required_bps: number;
      };
      latest.set(String(scValToNative(e.topic[1])), {
        amount: Number(v.amount),
        recoveredBps: v.recovered_bps,
        requiredBps: v.required_bps,
        at: e.ledgerClosedAt,
        txHash: e.txHash,
      });
    }
  } catch {
    // The live exit test above this still stands without the history.
  }
  return latest;
}

export interface ExitReport {
  idle: number;
  claimed: number;
  recoverable: number;
  coverageBps: number;
  minExitBps: number;
  legs: ExitLeg[];
}

/** Simulates a full withdrawal from every venue on chain. Each one is rolled back by the contract. */
export async function fetchExitReport(vaultId: VaultId): Promise<ExitReport> {
  const routerId = VAULTS[vaultId].routerId;
  const [state, adapters, minExitBps] = await Promise.all([
    simulateRead<Record<string, unknown>>("testnet", routerId, "get_vault_state"),
    simulateRead<Array<Record<string, unknown>>>("testnet", routerId, "get_adapters"),
    simulateRead<number>("testnet", routerId, "min_exit_bps"),
  ]);
  const refusals = fetchExitRefusals(routerId);
  const legs = await Promise.all(
    adapters
      .filter((a) => ["Active", "WindDown", "Impaired"].includes(parseAdapterStatus(a.status)))
      .map(async (a): Promise<ExitLeg> => {
        if (parseAdapterStatus(a.status) === "Impaired") {
          // Out of the share price until the guardian recovers it, but still depositors' money.
          const stuck = await simulateRead<bigint>(
            "testnet",
            String(a.adapter),
            "real_assets",
          ).catch(() => 0n);
          return {
            adapter: String(a.adapter),
            claimed: Number(stuck),
            recoverable: 0,
            recoverableBps: 0,
          };
        }
        const leg = await simulateRead<Record<string, unknown>>("testnet", routerId, "exit_leg", [
          new Address(String(a.adapter)).toScVal(),
        ]);
        const claimed = Number(leg.claimed);
        return {
          adapter: String(leg.adapter),
          refusal: claimed > 0 ? undefined : (await refusals).get(String(leg.adapter)),
          claimed,
          recoverable: Number(leg.recoverable),
          recoverableBps: Number(leg.recoverable_bps),
        };
      }),
  );
  const idle = Number(state.idle_assets);
  const claimed = legs.reduce((sum, l) => sum + l.claimed, idle);
  const recoverable = legs.reduce((sum, l) => sum + l.recoverable, idle);
  return {
    idle,
    claimed,
    recoverable,
    coverageBps: claimed > 0 ? Math.floor((recoverable * 10_000) / claimed) : 10_000,
    minExitBps: Number(minExitBps),
    legs,
  };
}
