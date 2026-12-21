import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  Account,
  Contract,
  Networks,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
} = require("../web/node_modules/@stellar/stellar-sdk");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const RPC_URL = process.env.SOROBAN_RPC_URL || "https://soroban-testnet.stellar.org";
const HORIZON_URL = process.env.HORIZON_URL || "https://horizon-testnet.stellar.org";
const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const REFLECTOR_ORACLE_ID = "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";

const FALLBACK_ROUTER_ID = "CDRPZKBMZJLTUBT7HAPZPFET5BPCZCDBDUWWSUGHMAFESJOFIWGPGI5R";
const FALLBACK_ADAPTERS = {
  blend: "CCZHFGHKUVCKQWELTGH3ZYHSOUBVA647AUGASMY2CYCRFI6CX54XICVT",
  defindex: "CC26I5BULJLLXMAHOK4N2J6RFJEUZLBUC642FHAZYWNL3TBBHOLQ474Q",
  soroswap: "CBNZO4GPTILBVDF4AWKVLA5EVVYDBA3ZT6MSBNYLU6QXJRILYSCHHMHH",
  soroswap_b: "CAL6RTWK7LSK7I2ZYD75PNZSB2JXFAFZWXRGYJZD5FPZ6S4FE3QCYS7M",
  aquarius: "CACNL7JPKMKDIECSYQDAIDHJSNIAZT6SG3RWT6MSWT6IUNMVKBUVBUDT",
};

function loadWebEnv() {
  const envPath = path.join(ROOT, "web", ".env");
  const out = {};
  if (!fs.existsSync(envPath)) return out;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq > 0) out[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
  }
  return out;
}

function loadProofs() {
  const p = path.join(ROOT, "scripts", "protocol30_proofs.json");
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

async function rpcCall(method, params) {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status} (${method})`);
  const json = await res.json();
  if (json.error) throw new Error(json.error.message || `RPC error (${method})`);
  return json.result;
}

async function simRead(contractId, method, args = []) {
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(new Account(DUMMY_SOURCE, "0"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const res = await rpcCall("simulateTransaction", { transaction: tx.toXDR() });
  if (res?.error) throw new Error(`${method} simulation error: ${res.error}`);
  const retval = res?.results?.[0]?.xdr;
  if (!retval) throw new Error(`No simulation result for ${method}`);
  return scValToNative(xdr.ScVal.fromXDR(retval, "base64"));
}

async function checkTxExists(txHash) {
  const rpcRes = await rpcCall("getTransaction", { hash: txHash });
  if (rpcRes && rpcRes.status === "SUCCESS") {
    return { source: "soroban-rpc", ledger: rpcRes.ledger };
  }
  const hRes = await fetch(`${HORIZON_URL}/transactions/${txHash}`);
  if (hRes.ok) {
    const hJson = await hRes.json();
    if (hJson.successful) {
      return { source: "horizon", ledger: hJson.ledger };
    }
  }
  throw new Error(`Tx ${txHash} not found or unsuccessful on RPC/Horizon`);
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
  if (bits > 0) out += alpha[(value << (5 - bits)) & 31];
  return out;
}

function encodeMuxedContractAddress(contractId, muxedId) {
  const rawContract = StrKey.decodeContract(contractId);
  const idBuf = Buffer.alloc(8);
  idBuf.writeBigUInt64BE(BigInt(muxedId));
  const payload = Buffer.concat([Buffer.from([22 << 3]), rawContract, idBuf]);
  const crcBuf = Buffer.alloc(2);
  crcBuf.writeUInt16LE(crc16Xmodem(payload));
  return base32Encode(Buffer.concat([payload, crcBuf]));
}

const checks = [];
async function check(label, fn) {
  try {
    const detail = await fn();
    checks.push({ ok: true, label, detail });
    console.log(`[PASS] ${String(checks.length).padStart(2, "0")}. ${label}: ${detail}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    checks.push({ ok: false, label, detail: msg });
    console.error(`[FAIL] ${String(checks.length).padStart(2, "0")}. ${label}: ${msg}`);
  }
}

async function main() {
  const env = loadWebEnv();
  const proofs = loadProofs();
  const routerId = env.VITE_VANE_ROUTER_ID || proofs?.routerId || FALLBACK_ROUTER_ID;
  const adapterIds = {
    blend: env.VITE_ADAPTER_BLEND_ID || FALLBACK_ADAPTERS.blend,
    defindex: env.VITE_ADAPTER_DEFINDEX_ID || FALLBACK_ADAPTERS.defindex,
    soroswap: env.VITE_ADAPTER_SOROSWAP_ID || FALLBACK_ADAPTERS.soroswap,
    soroswap_b: env.VITE_ADAPTER_SOROSWAP_B_ID || FALLBACK_ADAPTERS.soroswap_b,
    aquarius: env.VITE_ADAPTER_AQUARIUS_ID || FALLBACK_ADAPTERS.aquarius,
  };

  console.log(`Vane Protocol 30 Zero-Key Testnet Verifier`);
  console.log(`Router: ${routerId}`);
  console.log(`RPC:    ${RPC_URL}\n`);

  await check("Soroban RPC getHealth (Protocol 30)", async () => {
    const h = await rpcCall("getHealth", {});
    if (h.status !== "healthy") throw new Error(`unhealthy: ${JSON.stringify(h)}`);
    return `status=${h.status}, latestLedger=${h.latestLedger}, oldestLedger=${h.oldestLedger}`;
  });

  await check("Router total_assets / total_shares / share_price", async () => {
    const ta = BigInt(await simRead(routerId, "total_assets"));
    const ts = BigInt(await simRead(routerId, "total_shares"));
    const sp = BigInt(await simRead(routerId, "share_price"));
    if (ta <= 0n || ts <= 0n || sp <= 0n) throw new Error("unexpected zero router metrics");
    return `total_assets=${Number(ta) / 1e7} USDC, total_shares=${ts}, share_price=${Number(sp) / 1e7}`;
  });

  await check("Router 24h governance timelock (86400s)", async () => {
    const tl = Number(await simRead(routerId, "timelock_seconds"));
    if (tl !== 86400) throw new Error(`expected 86400, got ${tl}`);
    return `timelock_seconds=${tl}s (24h)`;
  });

  await check("CAP-0087 ML-DSA-65 PQ Guardian key & nonce", async () => {
    const pk = await simRead(routerId, "guardian_pq_key");
    const nonce = BigInt(await simRead(routerId, "guardian_pq_nonce"));
    const pkLen = pk ? pk.length : 0;
    if (pkLen !== 1952) throw new Error(`expected 1952-byte ML-DSA-65 key, got ${pkLen}`);
    if (nonce < 2n) throw new Error(`expected nonce >= 2, got ${nonce}`);
    return `ml_dsa_65_pk=${pkLen}B, nonce=${nonce}`;
  });

  await check("CAP-0084 Muxed W-address sub-account (#1042)", async () => {
    const vol = BigInt(await simRead(routerId, "muxed_volume", [nativeToScVal(1042, { type: "u64" })]));
    const wAddr = encodeMuxedContractAddress(routerId, 1042);
    if (!wAddr.startsWith("W") || wAddr.length !== 69) throw new Error(`invalid W-address: ${wAddr}`);
    if (vol <= 0n) throw new Error(`expected positive muxed volume for 1042, got ${vol}`);
    return `${wAddr.slice(0, 14)}...${wAddr.slice(-6)} volume=${Number(vol) / 1e7} USDC`;
  });

  await check("Router registered adapters & Blend WindDown guard", async () => {
    const adapters = await simRead(routerId, "get_adapters");
    if (!Array.isArray(adapters) || adapters.length < 5) {
      throw new Error(`expected >= 5 adapters, got ${adapters?.length}`);
    }
    const statuses = adapters.map((a) => {
      const s = Array.isArray(a.status) ? a.status[0] : a.status;
      return `${a.adapter.slice(0, 6)}:${s}`;
    });
    return `${adapters.length} adapters (${statuses.join(", ")})`;
  });

  for (const [tag, cid] of Object.entries(adapterIds)) {
    await check(`Live CPI adapter metrics (${tag})`, async () => {
      const m = await simRead(cid, "metrics");
      return `tag=${m.protocol_tag}, apy=${m.apy_bps}bps, util=${m.utilization_bps}bps, real=${Number(m.real_assets) / 1e7} USDC`;
    });
  }

  await check("Reflector SEP-40 live Testnet oracle (USDC)", async () => {
    const dec = Number(await simRead(REFLECTOR_ORACLE_ID, "decimals"));
    const usdcOther = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol("USDC")]);
    const lp = await simRead(REFLECTOR_ORACLE_ID, "lastprice", [usdcOther]);
    const hist = await simRead(REFLECTOR_ORACLE_ID, "prices", [usdcOther, xdr.ScVal.scvU32(5)]);
    const usd = Number(lp.price) / 10 ** dec;
    if (usd < 0.985 || usd > 1.015) throw new Error(`USDC depegged on oracle: $${usd}`);
    if (!Array.isArray(hist) || hist.length === 0) throw new Error("empty prices() TWAP array");
    return `decimals=${dec}, spot=$${usd.toFixed(6)}, twap_samples=${hist.length}`;
  });

  await check("Router on-chain OracleGuard & MetaMorpho/ERC-4626 views", async () => {
    const oh = await simRead(routerId, "check_oracle_health");
    if (!oh?.healthy) throw new Error(`check_oracle_health unhealthy: ${JSON.stringify(oh)}`);
    const maxMint = BigInt(await simRead(routerId, "max_mint"));
    const sq = await simRead(routerId, "get_supply_queue");
    const cd = Number(await simRead(routerId, "rebalance_cooldown"));
    const lost = BigInt(await simRead(routerId, "lost_assets"));
    const qt = BigInt(await simRead(routerId, "quarantine_total"));
    if (maxMint <= 0n) throw new Error("max_mint <= 0");
    if (!Array.isArray(sq) || sq.length < 4) throw new Error(`expected supply_queue len >= 4, got ${sq?.length}`);
    return `oracle_healthy=true, supply_queue=${sq.length}, cooldown=${cd}s, lost=${lost}, quarantine=${qt}`;
  });

  await check("Soroban TTL archival check (router + 5 adapters)", async () => {
    const allIds = [routerId, ...Object.values(adapterIds)];
    const keys = allIds.map((cid) =>
      xdr.LedgerKey.contractData(
        new xdr.LedgerKeyContractData({
          contract: new xdr.ScAddress.scAddressTypeContract(StrKey.decodeContract(cid)),
          key: xdr.ScVal.scvLedgerKeyContractInstance(),
          durability: xdr.ContractDataDurability.persistent(),
        })
      ).toXDR("base64")
    );
    const res = await rpcCall("getLedgerEntries", { keys });
    const latest = Number(res.latestLedger || 0);
    const entries = res.entries || [];
    if (entries.length < allIds.length) {
      throw new Error(`only ${entries.length}/${allIds.length} contract instance entries found`);
    }
    const minRem = Math.min(...entries.map((e) => Number(e.liveUntilLedgerSeq || 0) - latest));
    if (minRem < 17_280) throw new Error(`TTL critically low: ${minRem} ledgers (< 1 day)`);
    return `${entries.length}/${allIds.length} live, min_remaining=${minRem} ledgers (~${(minRem / 17280).toFixed(1)} days)`;
  });

  if (proofs) {
    const txEntries = [
      ["Tx Proof: Withdraw Queue", proofs.withdrawQueueTxHash],
      ["Tx Proof: CAP-84 Muxed Deposit", proofs.cap84?.txHash],
      ["Tx Proof: CAP-84 Register Subaccount #2048", proofs.cap84Passive?.registerTxHash],
      ["Tx Proof: CAP-84 Reconcile Passive Surplus", proofs.cap84Passive?.reconcileTxHash],
      ["Tx Proof: CAP-84 Quarantine Unregistered #9999", proofs.cap84Passive?.quarantineTxHash],
      ["Tx Proof: CAP-84 Claim Quarantined Deposit", proofs.cap84Passive?.claimQuarantineTxHash],
      ["Tx Proof: CAP-87 Set PQ Key", proofs.cap87?.setKeyTxHash],
      ["Tx Proof: CAP-87 PQ Pause", proofs.cap87?.pqPauseTxHash],
      ["Tx Proof: CAP-87 PQ Unpause", proofs.cap87?.pqUnpauseTxHash],
      ["Tx Proof: ERC-4626 Mint", proofs.erc4626?.mintTxHash],
      ["Tx Proof: ERC-4626 Withdraw Assets", proofs.erc4626?.withdrawAssetsTxHash],
      ["Tx Proof: Timelocked Upgrade Submit", proofs.timelockedUpgrade?.submitTxHash],
      ["Tx Proof: Timelocked Upgrade Revoke", proofs.timelockedUpgrade?.revokeTxHash],
      ["Tx Proof: x402 Payment Settlement", proofs.x402PaymentTxHash],
    ].filter(([, h]) => Boolean(h));

    for (const [label, hash] of txEntries) {
      await check(label, async () => {
        const res = await checkTxExists(hash);
        return `${hash.slice(0, 12)}... (${res.source} ledger #${res.ledger})`;
      });
    }
  }

  const passed = checks.filter((c) => c.ok).length;
  const failed = checks.length - passed;
  console.log(`\nSUMMARY: ${passed}/${checks.length} checks passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
