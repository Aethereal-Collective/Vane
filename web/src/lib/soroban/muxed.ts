import { StrKey } from "@stellar/stellar-sdk";

function crc16Xmodem(buf: Uint8Array): number {
  let crc = 0;
  for (const byte of buf) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function base32Encode(buf: Uint8Array): string {
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += alpha[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += alpha[(value << (5 - bits)) & 31];
  return out;
}

/** Packs a contract address and a sub-account ID into one CAP-84 muxed address (M...). */
export function encodeMuxedContractAddress(contractId: string, muxedId: number | bigint): string {
  const rawContract = StrKey.decodeContract(contractId);
  const idBytes = new Uint8Array(8);
  new DataView(idBytes.buffer).setBigUint64(0, BigInt(muxedId), false);
  const payload = new Uint8Array(1 + rawContract.length + 8);
  payload[0] = 22 << 3;
  payload.set(rawContract, 1);
  payload.set(idBytes, 1 + rawContract.length);
  const crc = crc16Xmodem(payload);
  const full = new Uint8Array(payload.length + 2);
  full.set(payload, 0);
  full[payload.length] = crc & 0xff;
  full[payload.length + 1] = (crc >> 8) & 0xff;
  return base32Encode(full);
}
