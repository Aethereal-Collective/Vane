import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rpcFetch } from "./rpcFetch.mjs";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const {
  Account,
  Address,
  Contract,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
} = require(path.resolve(__dirname, "../web/node_modules/@stellar/stellar-sdk"));

const RPC_URL = "https://soroban-testnet.stellar.org";
const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const DEPLOYER = "GDKGQ63QUJY5YJMCXJLQQN4HOMQ2XSL5NVYZZXL4YJSPWBEVHEGFXBCL";

const VAULTS = {
  usdc: {
    router: "CAXIWTB5HO66ECSXEYCJX4VM7ELJEWTIULR23I7MMDDR3FCWQMEOFFY2",
    asset: "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU",
    adapter: "CBG66OS3ASGLI3LBBMJ4IGYQ3RF26JLCAV3LUTK5XVNU6YUM6JPRO262",
  },
  xlm: {
    router: "CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3",
    asset: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    blendAdapter: "CANEIFPYCS3PMUSG7L7PURY7SCNWLELIK4QM32OXEMFNP7LGOAJ7J2R2",
  },
  eur: {
    router: "CC4ESP5TO3GQG2TGBZ7NKYKU7UBXC3ZYZIRE3ZQJVPRSJBNFBQURC2PT",
    asset: "CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ",
    adapter: "CB2GTM4PVUAY6UKWRQ77J7S3F2GTFAN3LBJJEX5OZ6H2G3ZPCWRIQ2GT",
  },
};

// Any testnet account that holds more than 5,000 XLM. Nothing is signed or sent.
const DEPOSIT_SOURCE = "GAUQYEAHHR3YIZWT77TAXVX4YKIS7DY2SLS7PCWNM4GRVMUVTOCMCWOK";

async function sim(contractId, method, args = [], enforceAuth = false) {
  const contract = new Contract(contractId);
  const account = new Account(DUMMY_SOURCE, "0");
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const res = await rpcFetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "simulateTransaction",
      params: enforceAuth
        ? { transaction: tx.toXDR(), authMode: "enforce" }
        : { transaction: tx.toXDR() },
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) return { ok: false, error: json.error.message || "RPC error" };
  if (json.result?.error) return { ok: false, error: json.result.error };
  const xdrStr = json.result?.results?.[0]?.xdr;
  return {
    ok: true,
    value: xdrStr ? scValToNative(xdr.ScVal.fromXDR(xdrStr, "base64")) : null,
  };
}

const results = [];
// Names the check on the public run page of GitHub Actions, where the full log needs a login.
const annotate = (level, text) => process.env.GITHUB_ACTIONS && console.log(`::${level}::${text.replace(/\s+/g, " ")}`);

async function check(category, name, fn) {
  const t0 = Date.now();
  try {
    // The keeper can move money between two reads of one check. A real fault fails again one ledger later.
    const detail = await fn().catch(async (err) => {
      console.log(`[RETRY] [${category}] ${name} -> ${err.message}`);
      annotate("warning", `Retried: ${name} -> ${err.message}`);
      await new Promise((done) => setTimeout(done, 6_000));
      return fn();
    });
    results.push({ category, name, pass: true, ms: Date.now() - t0, detail });
    console.log(`[PASS] [${category}] ${name} (${Date.now() - t0}ms) -> ${detail}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ category, name, pass: false, ms: Date.now() - t0, detail: msg });
    console.error(`[FAIL] [${category}] ${name} (${Date.now() - t0}ms) -> ${msg}`);
    annotate("error", `Failed: ${name} -> ${msg}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

// --- 1. NORMAL CASES (6) ---
await check("Normal", "vUSDC live state + metadata + 2 adapters", async () => {
  const [st, nm, sym, ad] = await Promise.all([
    sim(VAULTS.usdc.router, "get_vault_state"),
    sim(VAULTS.usdc.router, "name"),
    sim(VAULTS.usdc.router, "symbol"),
    sim(VAULTS.usdc.router, "get_adapters"),
  ]);
  assert(
    st.ok && st.value && BigInt(st.value.total_assets) > 0n && !st.value.paused,
    `bad state: ok=${st.ok} err=${st.error}`
  );
  assert(nm.value === "Vane Yield USDC" && sym.value === "vUSDC", `bad meta: ${nm.value}/${sym.value}`);
  assert(Array.isArray(ad.value) && ad.value.length === 2, `expected 2 adapters, got ${ad.value?.length}`);
  return `TVL=${st.value.total_assets}, adapters=${ad.value.length}`;
});

await check("Normal", "vXLM live state + 5 adapters", async () => {
  const [st, ad] = await Promise.all([
    sim(VAULTS.xlm.router, "get_vault_state"),
    sim(VAULTS.xlm.router, "get_adapters"),
  ]);
  assert(st.ok && BigInt(st.value.total_assets) > 0n && !st.value.paused, "bad vXLM state");
  assert(Array.isArray(ad.value) && ad.value.length === 5, `expected 5 adapters, got ${ad.value?.length}`);
  return `TVL=${st.value.total_assets}, adapters=${ad.value.length}`;
});

await check("Normal", "vEUR live state + metadata + 2 adapters", async () => {
  const [st, nm, sym, ad] = await Promise.all([
    sim(VAULTS.eur.router, "get_vault_state"),
    sim(VAULTS.eur.router, "name"),
    sim(VAULTS.eur.router, "symbol"),
    sim(VAULTS.eur.router, "get_adapters"),
  ]);
  assert(st.ok && BigInt(st.value.total_assets) > 0n && !st.value.paused, "bad vEUR state");
  assert(nm.value === "Vane Yield EUR" && sym.value === "vEUR", `bad meta: ${nm.value}/${sym.value}`);
  assert(Array.isArray(ad.value) && ad.value.length === 2, `expected 2 adapters, got ${ad.value?.length}`);
  return `TVL=${st.value.total_assets}, adapters=${ad.value.length}`;
});

await check("Normal", "preview_deposit(1 unit) > 0 across all 3 vaults", async () => {
  const [u, x, e] = await Promise.all([
    sim(VAULTS.usdc.router, "preview_deposit", [nativeToScVal(10_000_000n, { type: "i128" })]),
    sim(VAULTS.xlm.router, "preview_deposit", [nativeToScVal(10_000_000n, { type: "i128" })]),
    sim(VAULTS.eur.router, "preview_deposit", [nativeToScVal(10_000_000n, { type: "i128" })]),
  ]);
  assert(u.ok && BigInt(u.value) > 0n && x.ok && BigInt(x.value) > 0n && e.ok && BigInt(e.value) > 0n, "zero preview");
  return `vUSDC=${u.value}, vXLM=${x.value}, vEUR=${e.value}`;
});

await check("Normal", "preview_redeem(1 share) > 0 across all 3 vaults", async () => {
  const [u, x, e] = await Promise.all([
    sim(VAULTS.usdc.router, "preview_redeem", [nativeToScVal(10_000_000n, { type: "i128" })]),
    sim(VAULTS.xlm.router, "preview_redeem", [nativeToScVal(10_000_000n, { type: "i128" })]),
    sim(VAULTS.eur.router, "preview_redeem", [nativeToScVal(10_000_000n, { type: "i128" })]),
  ]);
  assert(u.ok && BigInt(u.value) > 0n && x.ok && BigInt(x.value) > 0n && e.ok && BigInt(e.value) > 0n, "zero redeem");
  return `USDC=${u.value}, XLM=${x.value}, EUR=${e.value}`;
});

await check("Normal", "1 Asset : 1 Vault strict asset isolation", async () => {
  const [su, sx, se] = await Promise.all([
    sim(VAULTS.usdc.router, "get_vault_state"),
    sim(VAULTS.xlm.router, "get_vault_state"),
    sim(VAULTS.eur.router, "get_vault_state"),
  ]);
  assert(su.value.asset === VAULTS.usdc.asset, "vUSDC asset mismatch");
  assert(sx.value.asset === VAULTS.xlm.asset, "vXLM asset mismatch");
  assert(se.value.asset === VAULTS.eur.asset, "vEUR asset mismatch");
  return "3 distinct SACs verified";
});

// --- 2. EDGE CASES (4) ---
await check("Edge", "1-stroop dust preview_deposit safe on all 3 vaults", async () => {
  const [u, x, e] = await Promise.all([
    sim(VAULTS.usdc.router, "preview_deposit", [nativeToScVal(1n, { type: "i128" })]),
    sim(VAULTS.xlm.router, "preview_deposit", [nativeToScVal(1n, { type: "i128" })]),
    sim(VAULTS.eur.router, "preview_deposit", [nativeToScVal(1n, { type: "i128" })]),
  ]);
  assert(u.ok && x.ok && e.ok, "dust preview reverted");
  return `1 stroop -> u=${u.value}, x=${x.value}, e=${e.value}`;
});

await check("Edge", "max_withdraw(empty address) == 0", async () => {
  const r = await sim(VAULTS.usdc.router, "max_withdraw", [new Address(DUMMY_SOURCE).toScVal()]);
  assert(r.ok && BigInt(r.value) === 0n, `expected 0, got ${r.value}`);
  return "max_withdraw=0";
});

await check("Edge", "Blend v2.1 dynamic utilization cap respects kink/ceiling", async () => {
  const [m, st, cap] = await Promise.all([
    sim(VAULTS.xlm.blendAdapter, "metrics"),
    sim(VAULTS.xlm.router, "get_vault_state"),
    sim(VAULTS.xlm.router, "get_dynamic_cap", [new Address(VAULTS.xlm.blendAdapter).toScVal()]),
  ]);
  const util = Number(m.value.utilization_bps);
  const totalAssets = BigInt(st.value.total_assets);
  const maxHardCap = (totalAssets * 2000n) / 10000n;
  const dynCap = BigInt(cap.value);
  assert(cap.ok, "get_dynamic_cap failed");
  if (util > 9000) {
    assert(dynCap === 0n, `expected 0 above 90% util, got ${dynCap}`);
  } else if (util > 6750) {
    assert(dynCap < maxHardCap, `expected kink-tapered cap < ${maxHardCap}, got ${dynCap}`);
  } else {
    assert(dynCap <= maxHardCap, `cap ${dynCap} exceeded ${maxHardCap}`);
  }
  return `util=${util}bps, dynamic_cap=${dynCap}`;
});

await check("Edge", "check_price_anchor live on all 3 vaults (vUSDC, vXLM, vEUR true)", async () => {
  const [u, x, e] = await Promise.all([
    sim(VAULTS.usdc.router, "check_price_anchor"),
    sim(VAULTS.xlm.router, "check_price_anchor"),
    sim(VAULTS.eur.router, "check_price_anchor"),
  ]);
  assert(u.value === true && x.value === true && e.value === true, `anchor invalid: usdc=${u.value}, xlm=${x.value}, eur=${e.value}`);
  return `usdc=${u.value}, xlm=${x.value}, eur=${e.value}`;
});

// --- 3. SPECIAL CASES (4) ---
await check("Special", "first_total_assets transient anchor clean (0) post-TX", async () => {
  // The anchor holds a value for the one ledger in which a transaction touched the vault, so wait out a busy vault.
  const clears = async (router) => {
    for (let i = 0; i < 12; i++) {
      const r = await sim(router, "first_total_assets");
      assert(r.ok, `view failed: ${r.error}`);
      if (BigInt(r.value) === 0n) return true;
      await new Promise((done) => setTimeout(done, 2_500));
    }
    return false;
  };
  const [u, e] = await Promise.all([clears(VAULTS.usdc.router), clears(VAULTS.eur.router)]);
  assert(u && e, `stale anchor: usdc=${!u}, eur=${!e}`);
  return "transient anchor=0";
});

await check("Special", "Morpho V2 max_rate_bps & is_abdicated views live", async () => {
  const [mr, ab] = await Promise.all([
    sim(VAULTS.usdc.router, "max_rate_bps"),
    sim(VAULTS.usdc.router, "is_abdicated", [nativeToScVal("upgrade", { type: "symbol" })]),
  ]);
  assert(mr.ok && ab.ok && ab.value === false, "view failed");
  return `max_rate_bps=${mr.value}, abdicated(upgrade)=${ab.value}`;
});

await check("Special", "CAP-87 guardian_pq_key returns 1,952B FIPS-204 key on vXLM", async () => {
  const r = await sim(VAULTS.xlm.router, "guardian_pq_key");
  assert(r.ok && r.value && r.value.length === 1952, `len=${r.value?.length}`);
  return `key_bytes=${r.value.length}`;
});

await check("Special", "lost_assets & timelock_seconds live across all 3 vaults", async () => {
  const [lu, lx, le, tl] = await Promise.all([
    sim(VAULTS.usdc.router, "lost_assets"),
    sim(VAULTS.xlm.router, "lost_assets"),
    sim(VAULTS.eur.router, "lost_assets"),
    sim(VAULTS.xlm.router, "timelock_seconds"),
  ]);
  assert(lu.ok && lx.ok && le.ok && tl.ok, "view error");
  return `lost(u/x/e)=${lu.value}/${lx.value}/${le.value}, tl=${tl.value}s`;
});

// --- 4. UNWANTED CASES (5) ---
await check("Unwanted", "deposit(0) reverts InvalidAmount (#4)", async () => {
  const r = await sim(VAULTS.usdc.router, "deposit", [
    new Address(DUMMY_SOURCE).toScVal(),
    nativeToScVal(0n, { type: "i128" }),
  ]);
  assert(!r.ok && r.error.includes("#4"), `unexpected: ${JSON.stringify(r)}`);
  return r.error;
});

await check("Unwanted", "withdraw(0) reverts InvalidAmount (#4)", async () => {
  const r = await sim(VAULTS.xlm.router, "withdraw", [
    new Address(DUMMY_SOURCE).toScVal(),
    nativeToScVal(0n, { type: "i128" }),
  ]);
  assert(!r.ok && r.error.includes("#4"), `unexpected: ${JSON.stringify(r)}`);
  return r.error;
});

await check("Unwanted", "rebalance(A, A) self-rebalance rejected", async () => {
  const r = await sim(VAULTS.usdc.router, "rebalance", [
    new Address(VAULTS.usdc.adapter).toScVal(),
    new Address(VAULTS.usdc.adapter).toScVal(),
    nativeToScVal(10_000_000n, { type: "i128" }),
  ]);
  assert(!r.ok && r.error.includes("#14"), `unexpected: ${r.error || r.ok}`);
  return r.error;
});

await check("Unwanted", "set_max_rate_bps(25_000 > 200% APR) rejected", async () => {
  const r = await sim(VAULTS.usdc.router, "set_max_rate_bps", [
    nativeToScVal(25_000, { type: "u32" }),
  ]);
  assert(!r.ok && r.error.includes("#5"), `unexpected: ${r.error || r.ok}`);
  return r.error;
});

await check("Unwanted", "set_vault_metadata('', '') empty rejected", async () => {
  const r = await sim(VAULTS.eur.router, "set_vault_metadata", [
    nativeToScVal("", { type: "string" }),
    nativeToScVal("", { type: "string" }),
  ]);
  assert(!r.ok && r.error.includes("#5"), `unexpected: ${r.error || r.ok}`);
  return r.error;
});

// --- 5. HACK CASES (5) ---
await check("Hack", "CAP-87 forged 3,309B ML-DSA-65 pq_emergency_pause rejected", async () => {
  const sig = new Uint8Array(3309);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
  // The live nonce, so the call reaches signature verification.
  const nonce = await sim(VAULTS.xlm.router, "guardian_pq_nonce");
  const r = await sim(VAULTS.xlm.router, "pq_emergency_pause", [
    nativeToScVal(true, { type: "bool" }),
    nativeToScVal(BigInt(nonce.value), { type: "u64" }),
    nativeToScVal(deadline, { type: "u64" }),
    nativeToScVal(sig, { type: "bytes" }),
  ]);
  assert(!r.ok && r.error.includes("Error(Crypto"), `unexpected: ${r.error || r.ok}`);
  return r.error;
});

await check("Hack", "CAP-87 expired deadline pq_emergency_pause rejected (#29)", async () => {
  const sig = new Uint8Array(3309);
  const nonce = await sim(VAULTS.xlm.router, "guardian_pq_nonce");
  const r = await sim(VAULTS.xlm.router, "pq_emergency_pause", [
    nativeToScVal(true, { type: "bool" }),
    nativeToScVal(BigInt(nonce.value), { type: "u64" }),
    nativeToScVal(1n, { type: "u64" }),
    nativeToScVal(sig, { type: "bytes" }),
  ]);
  assert(!r.ok && r.error.includes("#29"), `unexpected: ${r.error || r.ok}`);
  return r.error;
});

await check("Hack", "CAP-87 replay wrong nonce pq_emergency_pause rejected (#28)", async () => {
  const sig = new Uint8Array(3309);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
  const r = await sim(VAULTS.xlm.router, "pq_emergency_pause", [
    nativeToScVal(true, { type: "bool" }),
    nativeToScVal(999_999n, { type: "u64" }),
    nativeToScVal(deadline, { type: "u64" }),
    nativeToScVal(sig, { type: "bytes" }),
  ]);
  assert(!r.ok && r.error.includes("#28"), `unexpected: ${r.error || r.ok}`);
  return r.error;
});

await check("Hack", "Unauthorized emergency_pause(true) on vUSDC rejected", async () => {
  const r = await sim(
    VAULTS.usdc.router,
    "emergency_pause",
    [nativeToScVal(true, { type: "bool" })],
    true
  );
  assert(!r.ok && r.error.includes("Error(Auth"), `unexpected: ${r.error || r.ok}`);
  return r.error;
});

await check("Hack", "Unauthorized withdraw from deployer shares rejected", async () => {
  const r = await sim(
    VAULTS.xlm.router,
    "withdraw",
    [
      new Address(DEPLOYER).toScVal(),
      nativeToScVal(10_000_000n, { type: "i128" }),
    ],
    true
  );
  assert(!r.ok && r.error.includes("Error(Auth"), `unexpected: ${r.error || r.ok}`);
  return r.error;
});

// A deposit tests and funds a venue by itself, so every size must fit one transaction.
await check("Exit", "vXLM deposits from 1 to 5,000 XLM fit one transaction", async () => {
  const sizes = [1, 20, 50, 100, 200, 400, 1_000, 5_000];
  const res = await Promise.all(
    sizes.map((n) =>
      sim(VAULTS.xlm.router, "deposit", [
        new Address(DEPOSIT_SOURCE).toScVal(),
        nativeToScVal(BigInt(n) * 10_000_000n, { type: "i128" }),
      ])
    )
  );
  const bad = res.map((r, i) => (r.ok ? "" : `${sizes[i]} XLM: ${r.error.slice(0, 80)}`)).filter(Boolean);
  assert(bad.length === 0, bad.join("; "));
  return `${sizes.length} sizes`;
});

// --- 6. EXPLOIT CASES (4) ---
await check("Exploit", "Permissionless force_deallocate on a healthy pool is refused (#32) or only refills the cash buffer", async () => {
  const r = await sim(VAULTS.xlm.router, "force_deallocate", [
    new Address(DUMMY_SOURCE).toScVal(),
    new Address("CBHFZHAQQ4KC7QW35MGS6CSKQNLC4SVZSQZL6EFU4IGRQW6AF7G53Z3J").toScVal(),
    nativeToScVal(1_000_000_000n, { type: "i128" }),
  ]);
  if (!r.ok) {
    assert(r.error.includes("#32"), `unexpected: ${r.error}`);
    return r.error;
  }
  const { value: v } = await sim(VAULTS.xlm.router, "get_vault_state");
  const missing = (v.total_assets * BigInt(v.idle_buffer_bps)) / 10_000n - v.idle_assets;
  // Yield between the two reads can move the target by a few units.
  assert(r.value <= missing + 1_000n, `pulled ${r.value}, buffer was short by ${missing}`);
  return `asked for 1000000000, got ${r.value}, buffer short by ${missing}`;
});

await check("Exploit", "Timelock bypass accept_fee_increase rejected (#26)", async () => {
  const r = await sim(VAULTS.usdc.router, "accept_fee_increase");
  assert(!r.ok && r.error.includes("#26"), `unexpected: ${JSON.stringify(r)}`);
  return r.error;
});

await check("Exploit", "Timelock bypass accept_timelock_reduction rejected (#25)", async () => {
  const r = await sim(VAULTS.usdc.router, "accept_timelock_reduction");
  assert(!r.ok && r.error.includes("#25"), `unexpected: ${JSON.stringify(r)}`);
  return r.error;
});

await check("Exploit", "Unauthorized accept_upgrade without pending upgrade rejected", async () => {
  const r = await sim(VAULTS.eur.router, "accept_upgrade");
  assert(!r.ok && r.error.includes("#33"), `unexpected: ${r.error || r.ok}`);
  return r.error;
});

await check("Normal", "VaneZapper v2 quote_best_route evaluates Direct vs Multi-Hop vs Split on live Testnet", async () => {
  const ZAPPER_V2 = "CBNGQQMKT4TV76SXFQHWBNXKPDGLBT5GVOT72RSPDMY2MCA27T7OBHB7";
  const USDC_SAC = "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU";
  const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
  const P_UX = "CBR76WMT6J733CCVBP23M2EL5QGP5HXLPEFNFZGZ7IB6QHOJAHP7YM3V";
  const P_UE = "CAKF65K72WQ5N3LOSDX3GRLZQPN5D2MJVTXJBF4J3EZNLH4GTX4PKEIW";
  const P_EX = "CBN4KOPLJLU5BV76APSVSY62ASNDJDYYXJU64URZDD2UZROLLON32FLY";
  const r = await sim(ZAPPER_V2, "quote_best_route", [
    new Address(XLM_SAC).toScVal(),
    nativeToScVal(1_000_000_000n, { type: "i128" }),
    new Address(VAULTS.eur.router).toScVal(),
    new Address(P_EX).toScVal(),
    new Address(P_UX).toScVal(),
    new Address(USDC_SAC).toScVal(),
    new Address(P_UE).toScVal(),
  ]);
  assert(r.ok && r.value, `quote_best_route failed: ${r.error || "empty"}`);
  const v = r.value;
  assert(Number(v.best_amount_out) >= Number(v.direct_amount_out) && Number(v.best_amount_out) > 0, "expected best_amount_out >= direct_amount_out");
  return `best_kind=${String(v.best_kind)}, best=${String(v.best_amount_out)}, direct=${String(v.direct_amount_out)}, multi_hop=${String(v.multi_hop_amount_out)}`;
});

await check("Exit", "Every funded venue clears the 99% exit floor in a live rehearsal", async () => {
  const lines = [];
  for (const [id, v] of Object.entries(VAULTS)) {
    const [floor, ad] = await Promise.all([sim(v.router, "min_exit_bps"), sim(v.router, "get_adapters")]);
    assert(Number(floor.value) === 9900, `${id} exit floor is ${floor.value}`);
    const legs = await Promise.all(
      ad.value.map((a) => sim(v.router, "exit_leg", [new Address(a.adapter).toScVal()]))
    );
    let funded = 0;
    for (const leg of legs) {
      assert(leg.ok, `${id} exit_leg failed: ${leg.error}`);
      if (BigInt(leg.value.claimed) === 0n) continue;
      funded += 1;
      assert(leg.value.recoverable_bps >= 9900, `${id} ${leg.value.adapter} returns ${leg.value.recoverable_bps} bps`);
    }
    assert(funded > 0, `${id} has no funded venue`);
    lines.push(`${id}=${funded}/${legs.length} funded`);
  }
  return lines.join(", ");
});

await check("Exit", "Curator key cannot lower the exit floor (#19)", async () => {
  const r = await sim(VAULTS.xlm.router, "set_min_exit_bps", [nativeToScVal(0, { type: "u32" })]);
  assert(!r.ok && r.error.includes("#19"), `unexpected: ${r.error || r.ok}`);
  return r.error;
});

await check("Exit", "withdraw_degraded refused while every venue answers (#43)", async () => {
  const r = await sim(VAULTS.xlm.router, "withdraw_degraded", [
    new Address(DEPLOYER).toScVal(),
    nativeToScVal(10_000_000n, { type: "i128" }),
    nativeToScVal(1n, { type: "i128" }),
  ]);
  assert(!r.ok && r.error.includes("#43"), `unexpected: ${r.error || r.ok}`);
  return r.error;
});

const passed = results.filter((r) => r.pass).length;
const failed = results.length - passed;
console.log(`\n=== LIVE TESTNET UAT SUMMARY: ${passed}/${results.length} PASSED (${failed} FAILED) ===`);
if (failed > 0) process.exit(1);
