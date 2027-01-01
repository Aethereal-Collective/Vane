import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { getActiveVault } from "./active-vault.js";
import { submitContractCall } from "./submit.js";

export async function executeEmergencyPause(userAddress: string, paused: boolean): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "emergency_pause", [
    nativeToScVal(paused, { type: "bool" }),
  ]);
}

export async function executeForceMarkImpaired(
  userAddress: string,
  adapter: string,
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "force_mark_impaired", [
    new Address(adapter).toScVal(),
  ]);
}

export async function executeMarkImpairedAndUnwind(
  userAddress: string,
  adapter: string,
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "mark_impaired_and_unwind", [
    new Address(adapter).toScVal(),
  ]);
}

export async function executeResetPriceAnchor(userAddress: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "reset_price_anchor", []);
}

export async function executeCheckPriceAnchor(userAddress: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "check_price_anchor", []);
}

/** One venue per transaction: the router rehearses its exit first, and sends nothing if the test fails. */
export async function executeRouteTo(userAddress: string, adapterId: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "route_to", [
    new Address(adapterId).toScVal(),
    nativeToScVal(10n ** 18n, { type: "i128" }),
  ]);
}

export async function executeSetAdapterCaps(
  userAddress: string,
  adapter: string,
  maxAllocationBps: number,
  maxAbsoluteCapStroops: bigint,
  statusCode: 0 | 1 | 2 | 3,
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "set_adapter_caps", [
    new Address(adapter).toScVal(),
    nativeToScVal(maxAllocationBps, { type: "u32" }),
    nativeToScVal(maxAbsoluteCapStroops, { type: "i128" }),
    nativeToScVal(statusCode, { type: "u32" }),
  ]);
}

export async function executeSubmitCapIncrease(
  userAddress: string,
  adapter: string,
  maxAllocationBps: number,
  maxAbsoluteCapStroops: bigint,
  statusCode: 0 | 1 | 2 | 3 = 0,
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "submit_cap_increase", [
    new Address(adapter).toScVal(),
    nativeToScVal(maxAllocationBps, { type: "u32" }),
    nativeToScVal(maxAbsoluteCapStroops, { type: "i128" }),
    nativeToScVal(statusCode, { type: "u32" }),
  ]);
}

export async function executeAcceptCapIncrease(
  userAddress: string,
  adapter: string,
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "accept_cap_increase", [
    new Address(adapter).toScVal(),
  ]);
}

export async function executeRevokePendingCap(
  userAddress: string,
  adapter: string,
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "revoke_pending_cap", [
    new Address(adapter).toScVal(),
  ]);
}

export async function executeRemoveAdapter(userAddress: string, adapter: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "remove_adapter", [
    new Address(adapter).toScVal(),
  ]);
}

export async function executeSetProfitUnlockPeriod(
  userAddress: string,
  seconds: number,
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "set_profit_unlock_period", [
    nativeToScVal(BigInt(Math.max(0, Math.floor(seconds))), { type: "u64" }),
  ]);
}

export async function executeSetIdleBufferBps(userAddress: string, bps: number): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "set_idle_buffer_bps", [
    nativeToScVal(Math.max(0, Math.min(5000, Math.floor(bps))), { type: "u32" }),
  ]);
}

export async function executeProposeOwner(userAddress: string, newOwner: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "propose_owner", [
    new Address(newOwner).toScVal(),
  ]);
}

export async function executeAcceptOwner(userAddress: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "accept_owner", []);
}

export async function executeSweepExcessTokens(userAddress: string, to: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "sweep_excess_tokens", [
    new Address(to).toScVal(),
  ]);
}

export async function executeSweepOtherToken(
  userAddress: string,
  tokenAddr: string,
  to: string,
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "sweep_other_token", [
    new Address(tokenAddr).toScVal(),
    new Address(to).toScVal(),
  ]);
}

export async function executeSetWithdrawQueue(
  userAddress: string,
  queue: string[],
): Promise<string> {
  const vecScVal = xdr.ScVal.scvVec(queue.map((addr) => new Address(addr).toScVal()));
  return submitContractCall(userAddress, getActiveVault().routerId, "set_withdraw_queue", [
    vecScVal,
  ]);
}

export async function executeSetDepositLimit(
  userAddress: string,
  limitStroops: bigint,
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "set_deposit_limit", [
    nativeToScVal(limitStroops, { type: "i128" }),
  ]);
}

export async function executeSetGroupCap(
  userAddress: string,
  group: string,
  maxGroupBps: number,
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "set_group_cap", [
    nativeToScVal(group, { type: "symbol" }),
    nativeToScVal(maxGroupBps, { type: "u32" }),
  ]);
}

export async function executeSetAdapterGroup(
  userAddress: string,
  adapterId: string,
  group: string,
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "set_adapter_group", [
    new Address(adapterId).toScVal(),
    nativeToScVal(group, { type: "symbol" }),
  ]);
}

export async function executeForceDeallocate(
  userAddress: string,
  adapterId: string,
  amountStroops: bigint,
): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "force_deallocate", [
    new Address(userAddress).toScVal(),
    new Address(adapterId).toScVal(),
    nativeToScVal(amountStroops, { type: "i128" }),
  ]);
}

function hexToBytes32(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error("WASM hash must be a 64-character hex string");
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function executeSubmitUpgrade(
  userAddress: string,
  wasmHashHex: string,
): Promise<string> {
  const hashBytes = hexToBytes32(wasmHashHex);
  return submitContractCall(userAddress, getActiveVault().routerId, "submit_upgrade", [
    xdr.ScVal.scvBytes(Buffer.from(hashBytes)),
  ]);
}

export async function executeAcceptUpgrade(userAddress: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "accept_upgrade", []);
}

export async function executeRevokePendingUpgrade(userAddress: string): Promise<string> {
  return submitContractCall(userAddress, getActiveVault().routerId, "revoke_pending_upgrade", []);
}
