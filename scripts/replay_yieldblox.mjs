// Replays the 22 Feb 2026 YieldBlox exploit from mainnet ledger data. Read-only, no keys.
// Usage: node scripts/replay_yieldblox.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { xdr, scValToNative, StrKey } = require("../web/node_modules/@stellar/stellar-sdk");

const RPC = process.env.ARCHIVE_RPC_URL || "https://archive-rpc.lightsail.network";
const POOL = "CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS";
const ASSETS = {
  CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75: "USDC",
  CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA: "XLM",
};
const TXS = [
  ["USDC", "ae721cacee382bdecac8d2c47286ecd42cb4711f658bb2aec7cba60dc64a31ff", 61340384],
  ["XLM", "3e81a3f7b6e17cc22d0a1f33e9dcf90e5664b125b9e61f108b8d2f082f2d4657", 61340408],
];
// vXLM limits, as set on testnet for the Blend adapter.
const VANE = { maxAllocationBps: 2000, maxUtilBps: 9000 };

async function getTransaction(hash, sequence) {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getLedgers",
      params: { startLedger: sequence, pagination: { limit: 1 } },
    }),
    signal: AbortSignal.timeout(40_000),
  });
  const { result, error } = await res.json();
  if (error) throw new Error(`ledger ${sequence}: ${error.message}`);
  const [ledger] = result.ledgers;
  if (ledger.sequence !== sequence) throw new Error(`asked for ${sequence}, got ${ledger.sequence}`);
  const close = xdr.LedgerCloseMeta.fromXDR(ledger.metadataXdr, "base64");
  const tx = close[close.type].txProcessing.find(
    (t) => Buffer.from(t.result.transactionHash.value).toString("hex") === hash
  );
  if (!tx) throw new Error(`${hash} is not in ledger ${sequence}`);
  const apply = tx.txApplyProcessing;
  return { ledger: sequence, closedAt: ledger.ledgerCloseTime, operations: apply[apply.type].operations };
}

/** First and last state of each reserve touched by the transaction. */
function reserveStates(operations) {
  const out = {};
  for (const change of operations.flatMap((op) => op.changes)) {
    const entry = change.state ?? change.updated;
    const cd = entry?.data.contractData;
    if (cd?.contract.type !== "scAddressTypeContract") continue;
    if (StrKey.encodeContract(Buffer.from(cd.contract.contractId.value)) !== POOL) continue;
    const key = scValToNative(cd.key);
    if (!Array.isArray(key) || key[0] !== "ResData" || !ASSETS[key[1]]) continue;
    const slot = (out[ASSETS[key[1]]] ??= {});
    if (change.state) slot.before ??= scValToNative(cd.val);
    else slot.after = scValToNative(cd.val);
  }
  return out;
}

const SCALE = 10n ** 12n;
const describe = (d) => {
  const supplied = (d.b_supply * d.b_rate) / SCALE;
  const borrowed = (d.d_supply * d.d_rate) / SCALE;
  return { supplied, borrowed, free: supplied - borrowed, utilBps: Number((borrowed * 10_000n) / supplied) };
};
const n = (stroops) => (Number(stroops) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 0 });
// Same formula as `dynamic_effective_cap` in vane-router.
const cap = (utilBps) => {
  if (utilBps > VANE.maxUtilBps) return 0;
  const kink = (VANE.maxUtilBps * 75) / 100;
  const taper = utilBps <= kink ? 10_000 : 2_000 + (8_000 * (VANE.maxUtilBps - utilBps)) / (VANE.maxUtilBps - kink);
  return (VANE.maxAllocationBps * taper) / 10_000 / 100;
};

const results = await Promise.all(TXS.map(async ([asset, hash, ledger]) => [asset, hash, await getTransaction(hash, ledger)]));
for (const [asset, hash, tx] of results) {
  const state = reserveStates(tx.operations)[asset];
  if (!state?.before || !state?.after) throw new Error(`No ${asset} reserve change in ${hash}`);
  const before = describe(state.before);
  const after = describe(state.after);
  console.log(`\n${asset} reserve, ledger ${tx.ledger}, ${new Date(Number(tx.closedAt) * 1000).toISOString()}`);
  console.log(`  tx ${hash}`);
  for (const [label, s] of [["before", before], ["after ", after]]) {
    console.log(
      `  ${label} supplied ${n(s.supplied)}  borrowed ${n(s.borrowed)}  free ${n(s.free)}  ` +
        `utilization ${(s.utilBps / 100).toFixed(2)}%  Vane cap ${cap(s.utilBps).toFixed(1)}%`
    );
  }
  console.log(`  a position above ${n(after.free)} ${asset} could no longer leave in full`);
  console.log(`  taken in this transaction: ${n(after.borrowed - before.borrowed)} ${asset}`);
  const lost = Number(after.borrowed - before.borrowed) / Number(before.supplied);
  console.log(
    `  if that debt were never repaid: a direct lender loses ${(lost * 100).toFixed(1)}%, ` +
      `a vault at its ${VANE.maxAllocationBps / 100}% cap loses at most ${((lost * VANE.maxAllocationBps) / 100).toFixed(1)}%`
  );
}
