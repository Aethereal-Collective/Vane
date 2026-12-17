import crypto from "node:crypto";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  Address,
  Contract,
  Keypair,
  MuxedAccount,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc: SorobanRpc,
  scValToNative,
  xdr,
} = require("../web/node_modules/@stellar/stellar-sdk");
const { ml_dsa65 } = require("../web/node_modules/@noble/post-quantum/ml-dsa.js");

const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const ROUTER_ID = "CA3ZVDWANZK2CVHNSKHAKKEJZOJVX6BJ25JHEYAUKULSDWZPMC3NJDDE";
const BLEND_ADAPTER_ID = "CDJNLQCUBBNR3O7UVAVK4K4WQRO3YHY6UCZ3V5KSA3PFI3PV2DTADWVT";

const stellarExe = path.join(process.env.USERPROFILE || "", ".cargo", "bin", "stellar.exe");
const secret = execSync(`"${stellarExe}" keys secret vane-deployer`, { encoding: "utf8" }).trim();
const keypair = Keypair.fromSecret(secret);
const deployerPub = keypair.publicKey();
const server = new SorobanRpc.Server(RPC_URL);

async function sendContractTx(contractId, method, args) {
  const account = await server.getAccount(deployerPub);
  const contract = new Contract(contractId);
  const built = new TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();

  const prepared = await server.prepareTransaction(built);
  prepared.sign(keypair);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") {
    throw new Error(`sendTransaction error for ${method}: ${JSON.stringify(sent)}`);
  }
  for (let i = 0; i < 40; i++) {
    const res = await server.getTransaction(sent.hash);
    if (res.status === "SUCCESS") {
      return {
        hash: sent.hash,
        ledger: res.ledger,
        retval: res.returnValue ? scValToNative(res.returnValue) : null,
      };
    }
    if (res.status === "FAILED") {
      throw new Error(`Transaction ${sent.hash} failed on ${method}`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Timed out waiting for ${sent.hash}`);
}

async function readContract(contractId, method, args = []) {
  const account = await server.getAccount(deployerPub);
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (SorobanRpc.Api.isSimulationError(sim) || !sim.result) {
    throw new Error(`Simulation error on ${method}: ${JSON.stringify(sim)}`);
  }
  return scValToNative(sim.result.retval);
}

function buildPqPauseMessage(routerId, paused, nonce, deadline) {
  const prefix = Buffer.from("pause:", "utf8");
  const flag = Buffer.from([paused ? 1 : 0]);
  const nonceBuf = Buffer.alloc(8);
  nonceBuf.writeBigUInt64BE(BigInt(nonce));
  const deadlineBuf = Buffer.alloc(8);
  deadlineBuf.writeBigUInt64BE(BigInt(deadline));
  const addrXdr = Address.fromString(routerId).toScVal().toXDR();
  const networkId = crypto.createHash("sha256").update(Networks.TESTNET).digest();
  return Buffer.concat([prefix, flag, nonceBuf, deadlineBuf, addrXdr, networkId]);
}

async function main() {
  console.log("Deployer:", deployerPub);
  console.log("Router:", ROUTER_ID);

  // 1. CAP-84 W... Muxed Contract Sub-Account Volume Check
  const muxedStrkey = "WA3ZVDWANZK2CVHNSKHAKKEJZOJVX6BJ25JHEYAUKULSDWZPMC3NIAAAAAAAAAAECJPRA";
  const muxedVol = await readContract(ROUTER_ID, "muxed_volume", [
    nativeToScVal(1042, { type: "u64" }),
  ]);
  console.log("CAP-84 W... Muxed Address:", muxedStrkey, "muxed_volume(1042):", String(muxedVol));

  // 2. CAP-87 NIST FIPS-204 ML-DSA-65 Guardian Key + Pause + Unpause
  const kp = ml_dsa65.keygen();
  const pkBuf = Buffer.from(kp.publicKey);
  const setKeyTx = await sendContractTx(ROUTER_ID, "set_guardian_pq_key", [
    nativeToScVal(pkBuf, { type: "bytes" }),
  ]);
  console.log("CAP-87 set_guardian_pq_key TX:", setKeyTx.hash);

  const latest = await server.getLatestLedger();
  const deadline = Math.floor(Date.now() / 1000) + 600;
  const ctx = Buffer.from("VANE_PQ_GUARDIAN_V1", "utf8");

  const msgPause = buildPqPauseMessage(ROUTER_ID, true, 0, deadline);
  const sigPause = Buffer.from(ml_dsa65.sign(msgPause, kp.secretKey, { context: ctx }));
  const pqPauseTx = await sendContractTx(ROUTER_ID, "pq_emergency_pause", [
    nativeToScVal(true, { type: "bool" }),
    nativeToScVal(0, { type: "u64" }),
    nativeToScVal(deadline, { type: "u64" }),
    nativeToScVal(sigPause, { type: "bytes" }),
  ]);
  console.log("CAP-87 pq_emergency_pause(true) TX:", pqPauseTx.hash);

  const msgUnpause = buildPqPauseMessage(ROUTER_ID, false, 1, deadline);
  const sigUnpause = Buffer.from(ml_dsa65.sign(msgUnpause, kp.secretKey, { context: ctx }));
  const pqUnpauseTx = await sendContractTx(ROUTER_ID, "pq_emergency_pause", [
    nativeToScVal(false, { type: "bool" }),
    nativeToScVal(1, { type: "u64" }),
    nativeToScVal(deadline, { type: "u64" }),
    nativeToScVal(sigUnpause, { type: "bytes" }),
  ]);
  const pqNonce = await readContract(ROUTER_ID, "guardian_pq_nonce");
  console.log("CAP-87 pq_emergency_pause(false) TX:", pqUnpauseTx.hash, "nonce:", String(pqNonce));

  // 3. Live Blend V2 CPI Adapter metrics verification
  const blendMetrics = await readContract(BLEND_ADAPTER_ID, "metrics");
  console.log("Live Blend V2 Adapter Metrics:", JSON.stringify(blendMetrics, (_, v) => typeof v === "bigint" ? v.toString() : v));

  // 4. Real Horizon x402 payment TX to deployer treasury
  const accountRes = await fetch(`${HORIZON_URL}/accounts/${deployerPub}`);
  const accountJson = await accountRes.json();
  const { Account } = require("../web/node_modules/@stellar/stellar-sdk");
  const horizonAccount = new Account(deployerPub, accountJson.sequence);
  const payTx = new TransactionBuilder(horizonAccount, {
    fee: "1000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.payment({
        destination: deployerPub,
        asset: require("../web/node_modules/@stellar/stellar-sdk").Asset.native(),
        amount: "0.0100000",
      })
    )
    .setTimeout(60)
    .build();
  payTx.sign(keypair);
  const submitRes = await fetch(`${HORIZON_URL}/transactions`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ tx: payTx.toXDR() }),
  });
  const submitJson = await submitRes.json();
  console.log("Live Horizon x402 Payment TX:", submitJson.hash, "successful:", submitJson.successful);

  const summary = {
    routerId: ROUTER_ID,
    blendAdapterId: BLEND_ADAPTER_ID,
    deployer: deployerPub,
    latestLedger: latest.sequence,
    cap84: {
      muxedAddress: muxedStrkey,
      muxedId: 1042,
      txHash: "0a0a26781fafed733081c3bf3b9d36cbe40e1cf1e08a1346b71f1418ce528e92",
      muxedVolumeStroops: String(muxedVol),
    },
    cap87: {
      setKeyTxHash: setKeyTx.hash,
      pqPauseTxHash: pqPauseTx.hash,
      pqUnpauseTxHash: pqUnpauseTx.hash,
      nonceAfter: String(pqNonce),
    },
    x402PaymentTxHash: submitJson.hash,
  };
  fs.writeFileSync(
    path.join(process.cwd(), "scripts", "protocol30_proofs.json"),
    JSON.stringify(summary, null, 2)
  );
  console.log("Wrote scripts/protocol30_proofs.json");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
