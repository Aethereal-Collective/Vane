import { nativeToScVal, StrKey } from "@stellar/stellar-sdk";
import type { NetworkMode } from "../config.js";
import { getActiveVault } from "./active-vault.js";
import { simulateRead } from "./rpc.js";

export function encodePartnerMuxedAddress(contractId: string, muxedId: number): string {
  if (!contractId || !Number.isFinite(muxedId) || muxedId < 0) return "";
  try {
    const rawContract = StrKey.decodeContract(contractId);
    const idBuf = new Uint8Array(8);
    let val = BigInt(Math.floor(muxedId));
    for (let i = 7; i >= 0; i--) {
      idBuf[i] = Number(val & 0xffn);
      val >>= 8n;
    }
    const payload = new Uint8Array(1 + rawContract.length + 8);
    payload[0] = 22 << 3;
    payload.set(rawContract, 1);
    payload.set(idBuf, 1 + rawContract.length);

    let crc = 0;
    for (const byte of payload) {
      crc ^= byte << 8;
      for (let i = 0; i < 8; i++) {
        crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
      }
    }
    const full = new Uint8Array(payload.length + 2);
    full.set(payload, 0);
    full[payload.length] = crc & 0xff;
    full[payload.length + 1] = (crc >> 8) & 0xff;

    const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = 0;
    let acc = 0;
    let out = "";
    for (const b of full) {
      acc = (acc << 8) | b;
      bits += 8;
      while (bits >= 5) {
        out += alpha[(acc >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) {
      out += alpha[(acc << (5 - bits)) & 31];
    }
    return out;
  } catch {
    return "";
  }
}

export async function fetchPartnerVolumeUsd(
  network: NetworkMode,
  partnerId: number,
): Promise<{ directUsd: number; muxedUsd: number } | null> {
  if (
    network !== "testnet" ||
    !getActiveVault().routerId ||
    !Number.isFinite(partnerId) ||
    partnerId <= 0
  ) {
    return null;
  }
  try {
    const idU32 = nativeToScVal(Math.floor(partnerId), { type: "u32" });
    const idU64 = nativeToScVal(Math.floor(partnerId), { type: "u64" });
    const [directRaw, muxedRaw] = await Promise.all([
      simulateRead<number | bigint>(network, getActiveVault().routerId, "partner_volume", [idU32]),
      simulateRead<number | bigint>(network, getActiveVault().routerId, "muxed_volume", [idU64]),
    ]);
    return {
      directUsd: Number(directRaw ?? 0) / 10_000_000,
      muxedUsd: Number(muxedRaw ?? 0) / 10_000_000,
    };
  } catch {
    return null;
  }
}
