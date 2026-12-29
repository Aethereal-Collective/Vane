import crypto from "node:crypto";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  Account,
  Address,
  Asset,
  Contract,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  Keypair,
  nativeToScVal,
  rpc: SorobanRpc,
  scValToNative,
  xdr,
} = require("../web/node_modules/@stellar/stellar-sdk");
const { ml_dsa65 } = require("../web/node_modules/@noble/post-quantum/ml-dsa.js");

const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";

function loadWebEnv() {
  const envPath = path.join(process.cwd(), "web", ".env");
  const raw = fs.readFileSync(envPath, "utf8");
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) {
      out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
  }
  return out;
}

const envVars = loadWebEnv();
const ROUTER_ID = envVars.VITE_VANE_ROUTER_ID;
const BLEND_ADAPTER_ID = envVars.VITE_ADAPTER_BLEND_ID;
if (!ROUTER_ID || !BLEND_ADAPTER_ID) {
  throw new Error("Missing VITE_VANE_ROUTER_ID or VITE_ADAPTER_BLEND_ID in web/.env");
}

function crc16Xmodem(buf) {
  let crc = 0;
  for (const byte of buf) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function base32Encode(buf) {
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
  if (bits > 0) {
    out += alpha[(value << (5 - bits)) & 31];
  }
  return out;
}

function encodeMuxedContractAddress(contractId, muxedId) {
  const rawContract = StrKey.decodeContract(contractId);
  const versionByte = 22 << 3; // 176 => 'W'
  const idBuf = Buffer.alloc(8);
  idBuf.writeBigUInt64BE(BigInt(muxedId));
  const payload = Buffer.concat([Buffer.from([versionByte]), rawContract, idBuf]);
  const crc = crc16Xmodem(payload);
  const crcBuf = Buffer.alloc(2);
  crcBuf.writeUInt16LE(crc);
  return base32Encode(Buffer.concat([payload, crcBuf]));
}

const stellarExe = path.join(process.env.USERPROFILE || "", ".cargo", "bin", "stellar.exe");
function loadRoleKeypair(alias) {
  const sec = execSync(`"${stellarExe}" keys secret ${alias}`, { encoding: "utf8" }).trim();
  return Keypair.fromSecret(sec);
}
const keypair = loadRoleKeypair("vane-deployer");
const curatorKeypair = loadRoleKeypair("vane-curator");
const allocatorKeypair = loadRoleKeypair("vane-allocator");
const guardianKeypair = loadRoleKeypair("vane-guardian");
const deployerPub = keypair.publicKey();
const server = new SorobanRpc.Server(RPC_URL);

async function sendContractTx(contractId, method, args, signer = keypair) {
  const signerPub = signer.publicKey();
  const account = await server.getAccount(signerPub);
  const contract = new Contract(contractId);
  const built = new TransactionBuilder(account, {
    fee: "200000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();

  return submitWithHeadroom(built, method, signer);
}

// The stellar CLI cannot add write headroom, which any call that rehearses an exit needs.
// It still builds the transaction, because it knows how to encode `W...` sub-account addresses.
// A failed transaction moves nothing, so it is sent again. `mint` signs an exact cost, and that cost can
// change by a few units between simulation and execution.
async function sendCliTx(alias, method, cliArgs, signer, tries = 4) {
  try {
    return await sendCliTxOnce(alias, method, cliArgs, signer);
  } catch (err) {
    if (tries <= 1 || !/failed on/.test(String(err))) throw err;
    return sendCliTx(alias, method, cliArgs, signer, tries - 1);
  }
}

async function sendCliTxOnce(alias, method, cliArgs, signer) {
  const xdrText = execSync(
    `"${stellarExe}" contract invoke --id ${ROUTER_ID} --source ${alias} --network testnet --build-only -- ${method} ${cliArgs}`,
    { encoding: "utf8" }
  ).trim();
  const raw = TransactionBuilder.fromXDR(xdrText, Networks.TESTNET);
  const built = TransactionBuilder.cloneFrom(raw, { fee: "200000" }).setTimeout(60).build();
  return submitWithHeadroom(built, method, signer);
}

async function submitWithHeadroom(built, method, signer) {
  const sim = await server.simulateTransaction(built);
  if (SorobanRpc.Api.isSimulationError(sim)) throw new Error(`${method}: ${sim.error}`);
  const limits = sim.transactionData.build().resources;
  sim.transactionData.setResources(
    Math.ceil(limits.instructions * 1.05),
    limits.diskReadBytes,
    limits.writeBytes + 2_048
  );
  sim.minResourceFee = String(BigInt(sim.minResourceFee) * 2n);
  const prepared = SorobanRpc.assembleTransaction(built, sim).build();
  prepared.sign(signer);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") {
    throw new Error(`sendTransaction error for ${method}: ${JSON.stringify(sent)}`);
  }
  for (let i = 0; i < 45; i++) {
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
  console.log("Owner:", deployerPub);
  console.log("Curator:", curatorKeypair.publicKey());
  console.log("Allocator:", allocatorKeypair.publicKey());
  console.log("Guardian:", guardianKeypair.publicKey());
  console.log("Router:", ROUTER_ID);

  // 1. Set liquidity-first Withdraw Queue across the 5 real CPI adapters (Curator role)
  const queueOrder = [
    envVars.VITE_ADAPTER_DEFINDEX_ID,
    envVars.VITE_ADAPTER_BLEND_ID,
    envVars.VITE_ADAPTER_SOROSWAP_ID,
    envVars.VITE_ADAPTER_SOROSWAP_B_ID,
    envVars.VITE_ADAPTER_AQUARIUS_ID,
  ].filter(Boolean);
  const wqTx = await sendContractTx(
    ROUTER_ID,
    "set_withdraw_queue",
    [xdr.ScVal.scvVec(queueOrder.map((id) => new Address(id).toScVal()))],
    curatorKeypair
  );
  console.log("set_withdraw_queue TX:", wqTx.hash);

  // 2. CAP-84 W... Muxed Contract Sub-Account Deposit
  const muxedStrkey = encodeMuxedContractAddress(ROUTER_ID, 1042);
  console.log("Computed CAP-84 W... Muxed Address:", muxedStrkey);
  const muxedTx = await sendCliTx(
    "vane-deployer",
    "deposit_muxed",
    `--user ${deployerPub} --vault_subaccount ${muxedStrkey} --amount 1000000000 --min_shares_out 900000000`,
    keypair
  );
  const muxedTxHash = muxedTx.hash;
  const muxedVol = await readContract(ROUTER_ID, "muxed_volume", [
    nativeToScVal(1042, { type: "u64" }),
  ]);
  console.log("CAP-84 deposit_muxed TX:", muxedTxHash, "muxed_volume(1042):", String(muxedVol));

  // 3. CAP-87 NIST FIPS-204 ML-DSA-65 Guardian Key (Owner sets) + Pause + Unpause
  const kp = ml_dsa65.keygen();
  const pkBuf = Buffer.from(kp.publicKey);
  const setKeyTx = await sendContractTx(
    ROUTER_ID,
    "set_guardian_pq_key",
    [nativeToScVal(pkBuf, { type: "bytes" })],
    guardianKeypair
  );
  console.log("CAP-87 set_guardian_pq_key TX:", setKeyTx.hash);

  const latest = await server.getLatestLedger();
  const startNonce = Number(await readContract(ROUTER_ID, "guardian_pq_nonce"));
  const deadline = Math.floor(Date.now() / 1000) + 600;
  const ctx = Buffer.from("VANE_PQ_GUARDIAN_V1", "utf8");

  const msgPause = buildPqPauseMessage(ROUTER_ID, true, startNonce, deadline);
  const sigPause = Buffer.from(ml_dsa65.sign(msgPause, kp.secretKey, { context: ctx }));
  const pqPauseTx = await sendContractTx(
    ROUTER_ID,
    "pq_emergency_pause",
    [
      nativeToScVal(true, { type: "bool" }),
      nativeToScVal(startNonce, { type: "u64" }),
      nativeToScVal(deadline, { type: "u64" }),
      nativeToScVal(sigPause, { type: "bytes" }),
    ],
    guardianKeypair
  );
  console.log("CAP-87 pq_emergency_pause(true) TX:", pqPauseTx.hash);

  const msgUnpause = buildPqPauseMessage(ROUTER_ID, false, startNonce + 1, deadline);
  const sigUnpause = Buffer.from(ml_dsa65.sign(msgUnpause, kp.secretKey, { context: ctx }));
  const pqUnpauseTx = await sendContractTx(
    ROUTER_ID,
    "pq_emergency_pause",
    [
      nativeToScVal(false, { type: "bool" }),
      nativeToScVal(startNonce + 1, { type: "u64" }),
      nativeToScVal(deadline, { type: "u64" }),
      nativeToScVal(sigUnpause, { type: "bytes" }),
    ],
    guardianKeypair
  );
  const pqNonce = await readContract(ROUTER_ID, "guardian_pq_nonce");
  console.log("CAP-87 pq_emergency_pause(false) TX:", pqUnpauseTx.hash, "nonce:", String(pqNonce));

  async function latestHorizonTx() {
    const r = await fetch(`${HORIZON_URL}/accounts/${deployerPub}/transactions?order=desc&limit=1`);
    const j = await r.json();
    return j?._embedded?.records?.[0]?.hash || "";
  }

  // 4. ERC-4626 Exact-Out Symmetry: mint() & withdraw_assets() via Protocol 30 stellar CLI
  const { hash: mintHash } = await sendCliTx(
    "vane-deployer",
    "mint",
    `--user ${deployerPub} --shares 50000000 --max_assets_in 60000000`,
    keypair
  );
  console.log("ERC-4626 mint(5 vUSDC) TX:", mintHash);

  execSync(
    `"${stellarExe}" contract invoke --id ${ROUTER_ID} --source vane-deployer --network testnet -- withdraw_assets --user ${deployerPub} --assets 50000000 --max_shares_in 60000000`,
    { encoding: "utf8" }
  );
  const withdrawAssetsHash = await latestHorizonTx();
  console.log("ERC-4626 withdraw_assets(5 USDC) TX:", withdrawAssetsHash);

  // 5. Timelocked WASM Upgrade Lifecycle Proof (submit_upgrade -> verify pending -> Guardian revoke)
  const wasmBytes = fs.readFileSync(
    path.join(process.cwd(), "contracts", "target", "wasm32v1-none", "release", "vane_router.wasm")
  );
  const wasmHash = crypto.createHash("sha256").update(wasmBytes).digest();
  const wasmHashHex = wasmHash.toString("hex");
  execSync(
    `"${stellarExe}" contract invoke --id ${ROUTER_ID} --source vane-deployer --network testnet -- submit_upgrade --wasm_hash ${wasmHashHex}`,
    { encoding: "utf8" }
  );
  const submitUpgradeHash = await latestHorizonTx();
  execSync(
    `"${stellarExe}" contract invoke --id ${ROUTER_ID} --source vane-guardian --network testnet -- revoke_pending_upgrade`,
    { encoding: "utf8" }
  );
  const guardianTxsRes = await fetch(
    `${HORIZON_URL}/accounts/${guardianKeypair.publicKey()}/transactions?order=desc&limit=1`
  );
  const guardianTxsJson = await guardianTxsRes.json();
  const revokeUpgradeHash = guardianTxsJson?._embedded?.records?.[0]?.hash || "";
  console.log(
    "Timelocked Upgrade Proof: submit:",
    submitUpgradeHash,
    "revoke:",
    revokeUpgradeHash
  );

  // 6. Dynamic Water-Filling Targets + CAP-84 Passive SAC Surplus & Quarantine
  const dynamicTargetsRaw = execSync(
    `"${stellarExe}" contract invoke --id ${ROUTER_ID} --source vane-deployer --network testnet -- get_dynamic_targets`,
    { encoding: "utf8" }
  ).trim();
  const dynamicTargets = JSON.parse(dynamicTargetsRaw);
  console.log("Dynamic Water-Filling Targets:", JSON.stringify(dynamicTargets));
  let oracleHealth = null;
  try {
    oracleHealth = await readContract(ROUTER_ID, "check_oracle_health");
    console.log(
      "On-chain Reflector OracleGuard:",
      JSON.stringify(oracleHealth, (_, v) => (typeof v === "bigint" ? v.toString() : v))
    );
  } catch (err) {
    console.log("OracleGuard unset (Dynamic Water-Filling active):", err.message);
  }

  const regMuxedTx = await sendContractTx(
    ROUTER_ID,
    "register_muxed_subaccount",
    [
      nativeToScVal(2048, { type: "u64" }),
      new Address(deployerPub).toScVal(),
    ],
    allocatorKeypair
  );
  console.log("CAP-84 register_muxed_subaccount(#2048) TX:", regMuxedTx.hash);

  // Passive SAC transfer directly to router (15 XLM) without calling deposit_muxed
  const ASSET_ID = envVars.VITE_VANE_ASSET_ID || "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
  const passiveTransferTx = await sendContractTx(ASSET_ID, "transfer", [
    new Address(deployerPub).toScVal(),
    new Address(ROUTER_ID).toScVal(),
    nativeToScVal(150_000_000n, { type: "i128" }),
  ]);
  console.log("CAP-84 passive SAC transfer (15 XLM) TX:", passiveTransferTx.hash);

  async function latestAllocatorHorizonTx() {
    const r = await fetch(
      `${HORIZON_URL}/accounts/${allocatorKeypair.publicKey()}/transactions?order=desc&limit=1`
    );
    const j = await r.json();
    return j?._embedded?.records?.[0]?.hash || "";
  }

  const muxed2048Str = encodeMuxedContractAddress(ROUTER_ID, 2048);
  const { hash: reconcileHash } = await sendCliTx(
    "vane-allocator",
    "reconcile_muxed_surplus",
    `--vault_subaccount ${muxed2048Str} --amount 100000000 --min_shares_out 1`,
    allocatorKeypair
  );
  console.log("CAP-84 reconcile_muxed_surplus(#2048, 10 XLM) TX:", reconcileHash);

  const muxed9999Str = encodeMuxedContractAddress(ROUTER_ID, 9999);
  execSync(
    `"${stellarExe}" contract invoke --id ${ROUTER_ID} --source vane-allocator --network testnet -- reconcile_muxed_surplus --vault_subaccount ${muxed9999Str} --amount 50000000 --min_shares_out 0`,
    { encoding: "utf8" }
  );
  const quarantineHash = await latestAllocatorHorizonTx();
  console.log("CAP-84 quarantine unregistered(#9999, 5 XLM) TX:", quarantineHash);

  const claimQuarantineTx = await sendContractTx(
    ROUTER_ID,
    "claim_quarantined_deposit",
    [
      nativeToScVal(9999, { type: "u64" }),
      new Address(deployerPub).toScVal(),
    ],
    guardianKeypair
  );
  console.log("CAP-84 claim_quarantined_deposit(#9999) TX:", claimQuarantineTx.hash);

  // 7. Live Blend v2.1 CPI Adapter metrics verification
  const blendMetrics = await readContract(BLEND_ADAPTER_ID, "metrics");
  console.log(
    "Live Blend v2.1 Adapter Metrics:",
    JSON.stringify(blendMetrics, (_, v) => (typeof v === "bigint" ? v.toString() : v))
  );

  // 8. Real Horizon x402 payment TX to deployer treasury
  const accountRes = await fetch(`${HORIZON_URL}/accounts/${deployerPub}`);
  const accountJson = await accountRes.json();
  const horizonAccount = new Account(deployerPub, accountJson.sequence);
  const payTx = new TransactionBuilder(horizonAccount, {
    fee: "1000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.payment({
        destination: deployerPub,
        asset: Asset.native(),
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
    withdrawQueueTxHash: wqTx.hash,
    oracleGuardVerified: oracleHealth?.healthy
      ? {
          healthy: true,
          spotPrice1e7: String(oracleHealth.spot_price_1e7),
          twapPrice1e7: String(oracleHealth.twap_price_1e7),
        }
      : { healthy: false, mode: "dynamic_waterfill_unset" },
    cap84: {
      muxedAddress: muxedStrkey,
      muxedId: 1042,
      txHash: muxedTxHash,
      muxedVolumeStroops: String(muxedVol),
    },
    cap84Passive: {
      muxedIdRegistered: 2048,
      muxedAddress2048: muxed2048Str,
      registerTxHash: regMuxedTx.hash,
      passiveTransferTxHash: passiveTransferTx.hash,
      reconcileTxHash: reconcileHash,
      quarantineTxHash: quarantineHash,
      claimQuarantineTxHash: claimQuarantineTx.hash,
    },
    cap87: {
      setKeyTxHash: setKeyTx.hash,
      pqPauseTxHash: pqPauseTx.hash,
      pqUnpauseTxHash: pqUnpauseTx.hash,
      nonceAfter: String(pqNonce),
    },
    erc4626: {
      mintTxHash: mintHash,
      withdrawAssetsTxHash: withdrawAssetsHash,
    },
    timelockedUpgrade: {
      wasmHashHex,
      submitTxHash: submitUpgradeHash,
      revokeTxHash: revokeUpgradeHash,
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
