import { rpc as SorobanRpc, xdr } from "@stellar/stellar-sdk";
import { NETWORK_CONFIG, type NetworkMode } from "../config.js";
import { withRpcRetry } from "../rpcRetry.js";
import { readContract } from "../soroban/read.js";

export function getServer(network: NetworkMode) {
  return new SorobanRpc.Server(NETWORK_CONFIG[network].rpcUrl);
}

export function simulateRead<T>(
  network: NetworkMode,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = [],
): Promise<T> {
  const { rpcUrl, networkPassphrase } = NETWORK_CONFIG[network];
  return readContract<T>(rpcUrl, contractId, method, args, networkPassphrase);
}

export function parseAdapterStatus(raw: unknown): "Active" | "WindDown" | "Impaired" | "Removed" {
  if (typeof raw === "string") {
    if (raw === "WindDown" || raw === "Impaired" || raw === "Removed") return raw;
    return "Active";
  }
  if (Array.isArray(raw) && typeof raw[0] === "string") {
    const s = raw[0];
    if (s === "WindDown" || s === "Impaired" || s === "Removed") return s;
  }
  if (typeof raw === "number") {
    if (raw === 1) return "WindDown";
    if (raw === 2) return "Impaired";
    if (raw === 3) return "Removed";
  }
  return "Active";
}

export async function fetchLiveNetworkInfo(network: NetworkMode) {
  const server = getServer(network);
  const latest = await withRpcRetry(() => server.getLatestLedger());
  return {
    latestLedger: latest.sequence,
    protocolVersion: Number(latest.protocolVersion),
  };
}
