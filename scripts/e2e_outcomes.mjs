// Outcomes the other browser suites do not reach: a whole-balance round trip, a network that
// stalls or drops answers, a half-finished two-step swap, double clicks, pasted amounts, every page.
// Usage: node scripts/e2e_outcomes.mjs [baseUrl] [comma-separated scenario names]
import { patientServer } from "./rpcFetch.mjs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = require("C:/Users/rezar/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright");
const Sdk = require(path.resolve(here, "../web/node_modules/@stellar/stellar-sdk"));

const BASE = process.argv[2] || "https://vane.aethereal.top";
const ONLY = process.argv[3]?.split(",");
const PASS = "Test SDF Network ; September 2015";
const RPC = "https://soroban-testnet.stellar.org";
const VXLM = process.env.VXLM || "CDXF45B2NDV36EF236BYDEWA76SCY77MBFMG5AK7I3W77IS4FJPVAGZB";
const XLM = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const server = patientServer(new Sdk.rpc.Server(RPC));

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name} -> ${detail}`);
}

async function balance(contractId, addr) {
  const tx = new Sdk.TransactionBuilder(new Sdk.Account(addr, "0"), { fee: "100", networkPassphrase: PASS })
    .addOperation(new Sdk.Contract(contractId).call("balance", new Sdk.Address(addr).toScVal()))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (!sim.result) throw new Error(`balance read failed: ${sim.error}`);
  return Number(Sdk.scValToNative(sim.result.retval)) / 1e7;
}

async function wallet(funded = true) {
  const kp = Sdk.Keypair.random();
  if (funded) {
    const r = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
    if (!r.ok) throw new Error(`friendbot ${r.status}`);
  }
  return kp;
}

async function open(browser, kp, route = "/vaults/xlm") {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const state = { signs: 0, rejectOn: 0, signDelay: 0, errors: [] };
  page.on("pageerror", (e) => state.errors.push(e.message));
  await page.exposeFunction("__sign", async (xdrStr) => {
    state.signs += 1;
    if (state.signDelay) await new Promise((r) => setTimeout(r, state.signDelay));
    if (state.rejectOn === state.signs) return "";
    const tx = Sdk.TransactionBuilder.fromXDR(xdrStr, PASS);
    tx.sign(kp);
    return tx.toXDR();
  });
  await page.addInitScript(({ addr, pass }) => {
    window.freighter = true;
    window.addEventListener("message", async (ev) => {
      const d = ev.data;
      if (ev.source !== window || d?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
      const reply = (p) =>
        window.postMessage({ source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: d.messageId, ...p }, location.origin);
      if (d.type === "REQUEST_CONNECTION_STATUS") return reply({ isConnected: true });
      if (/ALLOWED_STATUS/.test(d.type)) return reply({ isAllowed: true });
      if (/REQUEST_ACCESS|REQUEST_PUBLIC_KEY/.test(d.type)) return reply({ publicKey: addr });
      if (d.type === "REQUEST_NETWORK_DETAILS")
        return reply({ networkDetails: { network: "TESTNET", networkUrl: "https://horizon-testnet.stellar.org", networkPassphrase: pass, sorobanRpcUrl: "https://soroban-testnet.stellar.org" } });
      if (d.type === "SUBMIT_TRANSACTION") {
        const signed = await window.__sign(d.transactionXdr);
        return signed
          ? reply({ signedTransaction: signed, signerAddress: addr })
          : reply({ apiError: { code: -4, message: "User declined access" } });
      }
      reply({});
    });
  }, { addr: kp.publicKey(), pass: PASS });
  await page.goto(BASE + route, { waitUntil: "domcontentloaded", timeout: 60000 });
  return { ctx, page, state };
}

async function connect(page) {
  await page.click('header button:has-text("Connect Wallet")');
  const terms = page.locator('[aria-labelledby="vane-terms-modal-title"]');
  const varial = page.locator("li").filter({ hasText: "Varial" }).first();
  await terms.or(varial).first().waitFor({ state: "visible", timeout: 15000 });
  if (await terms.isVisible()) {
    for (const b of await terms.getByRole("checkbox").all()) await b.click();
    await terms.locator("button").last().click();
    await varial.waitFor({ state: "visible", timeout: 15000 });
  }
  await varial.click();
  await page.waitForFunction(() => /Balance:\s*[^\d\n]?[\d,.]+/.test(document.body.innerText), undefined, { timeout: 30000 });
}

const text = (page) => page.evaluate(() => document.body.innerText);
const amount = (page) => page.locator('input[aria-label^="Amount in"], input[aria-label^="Shares amount"]').first();
const tab = async (page, name) => {
  await page.click(`[role="tab"]:has-text("${name}")`);
  await page.waitForTimeout(400);
};

/** Waits for one of the given strings, returns the one that appeared (or "" on timeout). */
async function outcome(page, options, timeout = 100000) {
  const h = await page
    .waitForFunction((o) => o.find((s) => document.body.innerText.includes(s)) || false, options, { timeout })
    .catch(() => null);
  return h ? h.jsonValue() : "";
}

async function errorText(page) {
  return (await page.locator(".t-input.is-error").last().innerText({ timeout: 2000 }).catch(() => "")).trim();
}

const RESULT = ["Deposit confirmed", "Withdrawal confirmed", "Transaction failed", "not confirmed yet"];
// The success notice appears before the balances are read again, so wait for the panel to settle first.
const dismiss = async (page) => {
  await page.waitForFunction(() => !document.body.innerText.includes("Confirming..."), undefined, { timeout: 40000 });
  await page.evaluate(() => document.querySelectorAll('button[aria-label="Dismiss notification"]').forEach((b) => b.click()));
  await page.waitForTimeout(1200);
};

/** Answers one JSON-RPC method in the page; every other call reaches the real network. */
async function intercept(page, method, handler) {
  await page.route(`${RPC}/**`, async (route) => {
    const body = route.request().postDataJSON();
    if (body?.method !== method) return route.fallback();
    return handler(route, body);
  });
}
const rpcReply = (route, body, result) =>
  route.fulfill({
    status: 200,
    headers: { "access-control-allow-origin": "*" },
    contentType: "application/json",
    body: JSON.stringify({ jsonrpc: "2.0", id: body.id, result }),
  });

const scenarios = {
  // The first thing a newcomer does: faucet, deposit everything, take everything back.
  async roundtrip(browser) {
    const kp = await wallet();
    const { ctx, page, state } = await open(browser, kp);
    await connect(page);
    const start = await balance(XLM, kp.publicKey());
    await page.click('button:text-is("Max")');
    await page.click('button:has-text("Deposit XLM")');
    const dep = await outcome(page, RESULT);
    const shares = await balance(VXLM, kp.publicKey());
    check("Round trip: Max deposit of a fresh 10,000 XLM wallet", dep === "Deposit confirmed" && shares > 0, `${dep} shares=${shares} ${await errorText(page)}`);
    await dismiss(page);
    await tab(page, "Withdraw");
    await page.click('button:text-is("Max")');
    await page.waitForTimeout(800);
    const cta = page.locator('button:has-text("Withdraw Exact XLM"), button:has-text("Request Async Redeem")').first();
    console.log("  withdraw button:", await cta.innerText());
    await cta.click();
    const wd = await outcome(page, ["Withdrawal confirmed", "Transaction failed", "Redemption queued", "not confirmed yet"]);
    const err = await errorText(page);
    const left = await balance(VXLM, kp.publicKey());
    const end = await balance(XLM, kp.publicKey());
    check("Round trip: Max withdraw returns everything in one go", wd === "Withdrawal confirmed" && left === 0 && end > start * 0.99, `${wd} sharesLeft=${left} wallet ${start} -> ${end} ${err}`);
    check("Round trip: no page errors", state.errors.length === 0, state.errors.join("|").slice(0, 200));
    await ctx.close();
  },

  async amounts(browser) {
    const { ctx, page, state } = await open(browser, await wallet());
    await connect(page);
    const got = {};
    for (const v of ["1,000", "1,234.56", "1.234,56", "1,5", "0,125", "10,000,000"]) {
      await amount(page).fill(v);
      got[v] = await amount(page).inputValue();
    }
    const want = { "1,000": "1000", "1,234.56": "1234.56", "1.234,56": "1234.56", "1,5": "1.5", "0,125": "0.125", "10,000,000": "10000000" };
    check("Amounts: pasted thousands separators keep their value", Object.keys(want).every((k) => Number(got[k]) === Number(want[k])), JSON.stringify(got));
    check("Amounts: nothing reached the wallet", state.signs === 0);
    await ctx.close();
  },

  async doubleclick(browser) {
    const kp = await wallet();
    const { ctx, page, state } = await open(browser, kp);
    await connect(page);
    state.signDelay = 1500;
    await amount(page).fill("5");
    await page.evaluate(() => {
      const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes("Deposit XLM"));
      b.click(); b.click(); b.click();
    });
    const r = await outcome(page, RESULT);
    await page.waitForTimeout(4000);
    const shares = await balance(VXLM, kp.publicKey());
    check("Triple click deposits once", r === "Deposit confirmed" && state.signs === 1 && shares < 5.5, `${r} signs=${state.signs} shares=${shares}`);
    await ctx.close();
  },

  // Someone else's deposit can change which venue comes next while this one is being signed.
  async crowd(browser) {
    const users = [];
    for (let i = 0; i < 4; i++) {
      const kp = await wallet();
      const o = await open(browser, kp);
      await connect(o.page);
      o.state.signDelay = 1500 * i; // spreads the landings over several ledgers after near-equal simulations
      users.push({ ...o, kp, amt: String(20 + i * 15) });
    }
    const bad = [];
    for (let round = 1; round <= 3; round++) {
      await Promise.all(users.map(async ({ page, amt }, i) => {
        await amount(page).fill(amt);
        await page.click('button:has-text("Deposit XLM")');
        const r = await outcome(page, RESULT);
        if (r !== "Deposit confirmed") bad.push(`round ${round} user ${i}: ${(await errorText(page)).slice(0, 170)}`);
        await dismiss(page);
      }));
    }
    check("Four people depositing at once: all 12 deposits land", bad.length === 0, bad.length ? `${bad.length} failed. ${bad.join(" | ")}` : "12/12");
    const stuck = [];
    await Promise.all(users.map(async ({ page, kp }, i) => {
      await tab(page, "Withdraw");
      await page.click('button:text-is("Max")');
      await page.waitForTimeout(800);
      await page.click('button:has-text("Withdraw Exact XLM")');
      const r = await outcome(page, RESULT);
      const left = await balance(VXLM, kp.publicKey());
      if (r !== "Withdrawal confirmed" || left !== 0) stuck.push(`user ${i}: left=${left} ${(await errorText(page)).slice(0, 170)}`);
    }));
    check("Four people withdrawing everything at once: all land", stuck.length === 0, stuck.join(" | ") || "4/4");
    for (const u of users) await u.ctx.close();
  },

  // The network accepts the transaction but it never lands.
  async neverlands(browser) {
    const kp = await wallet();
    const { ctx, page } = await open(browser, kp);
    await connect(page);
    await intercept(page, "sendTransaction", (route, body) =>
      rpcReply(route, body, { status: "PENDING", hash: "ab".repeat(32), latestLedger: 1, latestLedgerCloseTime: "1" }));
    await amount(page).fill("5");
    await page.click('button:has-text("Deposit XLM")');
    const r = await outcome(page, RESULT, 260000);
    const shares = await balance(VXLM, kp.publicKey());
    check("A transaction that never lands is not called confirmed", r && r !== "Deposit confirmed" && shares === 0, `ui="${r}" shares=${shares} err="${await errorText(page)}"`);
    await ctx.close();
  },

  // The deposit lands while status polling hits network errors.
  async flakypoll(browser) {
    const kp = await wallet();
    const { ctx, page } = await open(browser, kp);
    await connect(page);
    let n = 0;
    await intercept(page, "getTransaction", (route) => (++n <= 2 ? route.abort() : route.fallback()));
    await amount(page).fill("5");
    await page.click('button:has-text("Deposit XLM")');
    const r = await outcome(page, RESULT);
    await new Promise((res) => setTimeout(res, 6000));
    const shares = await balance(VXLM, kp.publicKey());
    check("A dropped status check does not report a landed deposit as failed", r === "Deposit confirmed" && shares > 0, `ui="${r}" shares=${shares} err="${await errorText(page)}"`);
    await ctx.close();
  },

  async busyrpc(browser) {
    const kp = await wallet();
    const { ctx, page } = await open(browser, kp);
    await connect(page);
    await intercept(page, "sendTransaction", (route, body) =>
      rpcReply(route, body, { status: "TRY_AGAIN_LATER", hash: "cd".repeat(32), latestLedger: 1, latestLedgerCloseTime: "1" }));
    await amount(page).fill("5");
    await page.click('button:has-text("Deposit XLM")');
    const r = await outcome(page, RESULT, 260000);
    check("A busy network is reported as not sent", r === "Transaction failed", `ui="${r}" err="${await errorText(page)}"`);
    await ctx.close();
  },

  // The user leaves the wallet prompt open past the transaction's lifetime.
  async slowsigner(browser) {
    const kp = await wallet();
    const { ctx, page, state } = await open(browser, kp);
    await connect(page);
    state.signDelay = 186000;
    await amount(page).fill("5");
    await page.click('button:has-text("Deposit XLM")');
    const r = await outcome(page, RESULT, 260000);
    check("Signing too late is explained", r === "Transaction failed" && /ran out|expired/.test(await errorText(page)), `ui="${r}" err="${await errorText(page)}"`);
    await ctx.close();
  },

  // Two-step swap where the user signs the swap and declines the deposit.
  async halfswap(browser) {
    const kp = await wallet();
    const { ctx, page, state } = await open(browser, kp, "/vaults/usdc");
    await connect(page);
    await page.click('[aria-label="Pay with asset"]');
    await page.locator('[role="option"]').filter({ hasText: "XLM" }).first().click();
    await page.waitForTimeout(1500);
    await amount(page).fill("20");
    await page.waitForSelector("text=/1-TX atomic|2-TX/", { timeout: 40000 });
    const cmp = page.locator('button:has-text("Compare")');
    if (await cmp.isVisible().catch(() => false)) {
      await cmp.click();
      await page.locator("button").filter({ hasText: "SDEX" }).first().click();
    }
    await page.waitForTimeout(800);
    if (!(await text(page)).includes("2-TX")) {
      check("Half-finished swap tells the user where the money is", false, "SDEX route was not offered, not tested");
      return ctx.close();
    }
    const impact = page.locator('text="I accept the price impact on this route"');
    if (await impact.isVisible().catch(() => false)) await impact.click();
    state.rejectOn = 2;
    await page.click('button:has-text("Swap & Deposit")');
    const r = await outcome(page, ["Swap & Deposit confirmed", "Swap & Deposit failed"]);
    const err = await errorText(page);
    const usdc = await balance("CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA", kp.publicKey());
    check("Half-finished swap tells the user where the money is", r === "Swap & Deposit failed" && usdc > 0 && /USDC/.test(err) && /wallet/i.test(err), `signs=${state.signs} usdcInWallet=${usdc} err="${err}"`);
    await ctx.close();
  },

  // Needs a disposable vault whose every role is OWNER_SECRET, with VENUE as its only venue,
  // and a web build pointed at it (VITE_VANE_ROUTER_ID). Never run it against a live vault.
  async operator(browser) {
    if (!process.env.OWNER_SECRET) return console.log("[SKIP] operator: no disposable vault given");
    const kp = Sdk.Keypair.fromSecret(process.env.OWNER_SECRET);
    const call = async (method, ...args) => {
      const tx = new Sdk.TransactionBuilder(await server.getAccount(kp.publicKey()), { fee: "1000000", networkPassphrase: PASS })
        .addOperation(new Sdk.Contract(VXLM).call(method, ...args))
        .setTimeout(60)
        .build();
      const ready = await server.prepareTransaction(tx);
      ready.sign(kp);
      const { hash } = await server.sendTransaction(ready);
      const done = await server.pollTransaction(hash, { attempts: 40 });
      if (done.status !== "SUCCESS") throw new Error(`${method} ${done.status}`);
    };
    const { nativeToScVal: v } = Sdk;
    const venueStatus = (n) =>
      call("set_adapter_caps", new Sdk.Address(process.env.VENUE).toScVal(), v(6000, { type: "u32" }), v(10n ** 12n, { type: "i128" }), v(n, { type: "u32" }));
    await venueStatus(0);
    // Clears what an interrupted earlier run left in the queue.
    await call("cancel_redeem", new Sdk.Address(kp.publicKey()).toScVal()).catch(() => {});
    const { ctx, page } = await open(browser, kp);
    await connect(page);
    const refresh = async () => {
      await page.click('button[aria-label="Refresh vault balances"]');
      await page.waitForTimeout(5000);
    };
    await amount(page).fill("100");
    await page.click('button:has-text("Deposit XLM")');
    check("Disposable vault: deposit", (await outcome(page, RESULT)) === "Deposit confirmed", await errorText(page));
    await dismiss(page);

    await call("emergency_pause", v(true));
    await refresh();
    const pausedCta = page.locator('button:has-text("Vault Paused")');
    check("Paused vault: deposit is blocked and explained", (await pausedCta.isDisabled({ timeout: 15000 }).catch(() => false)) && (await text(page)).includes("Guardian Circuit Breaker Active"));
    await tab(page, "Withdraw");
    await amount(page).fill("5");
    await page.waitForTimeout(800);
    await page.click('button:has-text("Withdraw Exact XLM")');
    check("Paused vault: withdrawal still works", (await outcome(page, RESULT)) === "Withdrawal confirmed", await errorText(page));
    await dismiss(page);
    await call("emergency_pause", v(false));

    // An impaired venue cannot pay out at once, so a large withdrawal goes to the queue.
    await venueStatus(2);
    await refresh();
    const before = await balance(VXLM, kp.publicKey());
    const queue = async () => {
      await page.click('button:text-is("Max")');
      await page.waitForTimeout(800);
      await page.click('button:has-text("Request Async Redeem")', { timeout: 15000 });
      return outcome(page, ["Redemption queued", "Redeem request failed"]);
    };
    check("Queue: large withdrawal is queued from the UI", (await queue()) === "Redemption queued", await errorText(page));
    await dismiss(page);
    await page.click('button:has-text("Cancel Queue")', { timeout: 20000 });
    const canceled = await outcome(page, ["Queue canceled", "Cancel failed"]);
    check("Queue: cancel gives the shares back", canceled === "Queue canceled" && (await balance(VXLM, kp.publicKey())) === before, `${canceled} shares=${await balance(VXLM, kp.publicKey())} before=${before}`);
    await dismiss(page);
    check("Queue: queued again", (await queue()) === "Redemption queued", await errorText(page));
    await dismiss(page);
    await venueStatus(0);
    await refresh();
    const cash = await balance(XLM, kp.publicKey());
    await page.click('button:has-text("Fulfill (")', { timeout: 20000 });
    const paid = await outcome(page, ["Redemption fulfilled", "Fulfill failed"]);
    const got = (await balance(XLM, kp.publicKey())) - cash;
    check("Queue: fulfil pays the user", paid === "Redemption fulfilled" && got > 85, `${paid} received=${got.toFixed(4)} ${await errorText(page)}`);
    await ctx.close();
  },

  async rpcdown(browser) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route(`${RPC}/**`, (r) => r.abort());
    await page.goto(`${BASE}/vaults/usdc`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(12000);
    const t = await text(page);
    check("RPC down: page stays up without crashing", t.includes("Vane USDC Vault") && errors.length === 0, `errors=${errors.join("|").slice(0, 200)} notice="${await errorText(page)}"`);
    await page.unroute(`${RPC}/**`);
    await page.click('button[aria-label="Refresh vault balances"]');
    await page.waitForTimeout(12000);
    check("RPC back: refresh recovers", (await errorText(page)) === "" && !/NaN|undefined|Infinity/.test(await text(page)), `notice="${await errorText(page)}"`);
    await ctx.close();
  },

  async reload(browser) {
    const kp = await wallet();
    const { ctx, page } = await open(browser, kp);
    await connect(page);
    const short = kp.publicKey().slice(0, 6);
    await page.reload({ waitUntil: "domcontentloaded" });
    const back = await page.waitForSelector(`header button:has-text("${short}")`, { timeout: 20000 }).then(() => true, () => false);
    check("Reload keeps the wallet connected", back);
    await page.goto(`${BASE}/risk`);
    await page.goto(`${BASE}/vaults/eur`);
    await page.goBack({ waitUntil: "domcontentloaded" });
    check("Browser Back returns to the previous page", page.url().endsWith("/risk"), page.url());
    await ctx.close();
  },

  async pages(browser) {
    const routes = [
      "/", "/risk", "/ops", "/verify", "/legal/terms", "/legal/risk", "/legal/privacy", "/legal/verify", "/nope", "/vaults/doge", "/docs/nope",
      ...["xlm", "usdc", "eur"].flatMap((v) => ["", "/markets", "/breakdown", "/position", "/rebalancing", "/activity"].map((t) => `/vaults/${v}${t}`)),
      ...["", "/water-filling", "/risk-graph", "/tiering", "/protocol-selection", "/security", "/fees", "/governance-legal", "/contracts", "/sdk-widget", "/api"].map((c) => `/docs${c}`),
    ];
    const links = new Set();
    for (const [w, h] of [[1280, 900], [768, 1024], [360, 740]]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      const page = await ctx.newPage();
      let errs = [];
      page.on("pageerror", (e) => errs.push(e.message));
      page.on("console", (m) => m.type() === "error" && errs.push(m.text()));
      const bad = [];
      for (const r of routes) {
        errs = [];
        await page.goto(BASE + r, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(2500);
        const s = await page.evaluate(() => ({
          over: document.documentElement.scrollWidth - innerWidth,
          len: document.body.innerText.length,
          junk: (document.body.innerText.match(/.{0,30}(NaN|undefined|Infinity|\[object|\u2014).{0,30}/) || [""])[0],
          img: [...document.images].filter((i) => i.complete && !i.naturalWidth).map((i) => i.src),
          links: [...document.links].map((a) => a.href).filter((u) => u.startsWith("http")),
        }));
        s.links.forEach((u) => links.add(u.split("#")[0]));
        if (s.over > 2) bad.push(`${r} overflow ${s.over}px`);
        if (s.len < 200) bad.push(`${r} nearly empty`);
        if (s.junk) bad.push(`${r} text "${s.junk}"`);
        if (s.img.length) bad.push(`${r} broken image ${s.img[0]}`);
        if (errs.length) bad.push(`${r} error ${errs[0].slice(0, 140)}`);
      }
      check(`Pages: ${routes.length} pages clean at ${w}px`, bad.length === 0, bad.join(" ; ") || "ok");
      await ctx.close();
    }
    const dead = [];
    await Promise.all([...links].map(async (u) => {
      const res = await fetch(u, { redirect: "follow", signal: AbortSignal.timeout(20000) }).catch(() => null);
      if (!res) dead.push(`${u} (no answer)`);
      else if (res.status === 404 || res.status >= 500) dead.push(`${u} (${res.status})`);
    }));
    check(`Pages: ${links.size} links answer`, dead.length === 0, dead.join(" ; ") || "ok");
  },
};

const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const queue = Object.entries(scenarios).filter(([n]) => !ONLY || ONLY.includes(n));
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let next; (next = queue.shift()); ) {
    try {
      await next[1](browser);
    } catch (e) {
      check(`${next[0]}: scenario crashed`, false, String(e.message).split("\n").slice(0, 3).join(" "));
    }
  }
}));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
