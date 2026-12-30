// Drives the live app with the real Varial (formerly Freighter) extension. Nothing is simulated: the
// extension holds the key, opens its own windows, and every transaction is approved by clicking in them.
//
// Setup: unzip build-<version>.zip from github.com/stellar/freighter/releases, then
//   VARIAL_DIR=<unzipped folder> node scripts/e2e_real_wallet.mjs [baseUrl]
// Each run creates a new testnet wallet in a throwaway browser profile.
import { patientServer } from "./rpcFetch.mjs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = require(process.env.PLAYWRIGHT_DIR || "../web/node_modules/playwright");
const Sdk = require(path.resolve(here, "../web/node_modules/@stellar/stellar-sdk"));

const BASE = process.argv[2] || "https://vane.aethereal.top";
const EXT = process.env.VARIAL_DIR;
if (!EXT) throw new Error("Set VARIAL_DIR to the unzipped extension folder");
const VXLM = "CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3";
const VUSDC = "CAXIWTB5HO66ECSXEYCJX4VM7ELJEWTIULR23I7MMDDR3FCWQMEOFFY2";
const XLM = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const USDC = "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU";
const server = patientServer(new Sdk.rpc.Server("https://soroban-testnet.stellar.org"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
function check(name, ok, detail = "") {
  results.push(Boolean(ok));
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name} -> ${detail}`);
}
async function balance(contractId, addr) {
  const tx = new Sdk.TransactionBuilder(new Sdk.Account(addr, "0"), { fee: "100", networkPassphrase: Sdk.Networks.TESTNET })
    .addOperation(new Sdk.Contract(contractId).call("balance", new Sdk.Address(addr).toScVal()))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  return sim.result ? Number(Sdk.scValToNative(sim.result.retval)) / 1e7 : 0;
}

const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  viewport: { width: 1280, height: 900 },
});
const worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const home = `chrome-extension://${worker.url().split("/")[2]}/index.html`;
const password = `Test-${Sdk.Keypair.random().publicKey().slice(0, 12)}a9!`;

// Create a wallet through the extension's own onboarding.
await sleep(2500);
const ext = ctx.pages().find((p) => p.url().startsWith(home)) || (await ctx.newPage());
if (!ext.url().startsWith(home)) await ext.goto(home);
await ext.getByText("Create new wallet").click();
await ext.fill("#new-password-input", password);
await ext.fill("#confirm-password-input", password);
await ext.locator("#termsOfUse-input").check({ force: true });
await ext.click('[data-testid="account-creator-submit"]');
await ext.getByText("Do this later").click();
await sleep(1500);

/** Answers the extension's windows the way a person would. Returns what was shown. */
const seen = [];
let decline = "";
ctx.on("page", async (p) => {
  await p.waitForURL(/chrome-extension/, { timeout: 5000 }).catch(() => {});
  if (!p.url().startsWith(home)) return;
  for (let i = 0; i < 60 && !p.isClosed(); i++) {
    await sleep(500);
    const unlock = p.locator('input[type="password"]');
    const gotIt = p.getByText("Got it", { exact: true });
    const grant = p.locator('[data-testid="grant-access-connect-button"]');
    const sign = p.locator('[data-testid="sign-transaction-sign"]');
    const token = p.locator('[data-testid="add-token-approve"]');
    try {
      if (await unlock.isVisible()) {
        seen.push("unlock");
        await unlock.fill(password);
        await p.locator('button[type="submit"]').click();
        await sleep(1500);
      } else if (await gotIt.isVisible()) {
        seen.push(`warning:${(await p.locator("body").innerText()).split("\n")[0]}`);
        await gotIt.click();
      } else if (await grant.isVisible()) {
        seen.push("grant");
        await grant.click();
        return;
      } else if (await token.isVisible()) {
        if (await token.isDisabled()) continue;
        seen.push(decline ? "token-declined" : "token-added");
        if (decline) await p.getByText("Cancel", { exact: true }).click();
        else await token.click();
        decline = "";
        return;
      } else if (await sign.isVisible()) {
        const body = await p.locator("body").innerText();
        const fee = Number(body.match(/([\d.]+) XLM/)?.[1]);
        if (await sign.isDisabled()) {
          if (i < 50) continue;
          seen.push("confirm-disabled");
          return await p.close();
        }
        if (decline) {
          seen.push("declined");
          decline = "";
          await p.getByText("Cancel", { exact: true }).click();
        } else {
          seen.push(`signed:${fee}`);
          await sign.click();
        }
        return;
      }
    } catch {
      if (p.isClosed()) return;
    }
  }
});

const wallet = await ctx.newPage();
async function setNetwork(name) {
  await wallet.goto(`${home}#/settings`);
  await wallet.getByText("Network", { exact: true }).first().click();
  await wallet.locator("select").first().selectOption(name);
  await sleep(2500);
}

const errors = [];
const page = await ctx.newPage();
page.on("pageerror", (e) => errors.push(e.message));
const text = () => page.evaluate(() => document.body.innerText);
const errorText = async () => (await page.locator(".t-input.is-error").last().innerText({ timeout: 1500 }).catch(() => "")).trim();
const amount = () => page.locator('input[aria-label^="Amount in"], input[aria-label^="Shares amount"]').first();
const tab = async (name) => {
  await page.click(`[role="tab"]:has-text("${name}")`);
  await sleep(500);
};
async function act(button, wanted, failed) {
  seen.length = 0;
  await page.locator(`button:has-text("${button}")`).first().click();
  const h = await page
    .waitForFunction((o) => o.find((s) => document.body.innerText.includes(s)) || false, [wanted, failed], { timeout: 150000 })
    .catch(() => null);
  const got = h ? await h.jsonValue() : "no result";
  const detail = `${got} [wallet: ${seen.join(", ")}] ${await errorText()}`;
  await page.waitForFunction(() => !document.body.innerText.includes("Confirming..."), undefined, { timeout: 40000 }).catch(() => {});
  await page.evaluate(() => document.querySelectorAll('button[aria-label="Dismiss notification"]').forEach((b) => b.click()));
  await sleep(1200);
  return { ok: got === wanted, detail };
}
async function openVault(id) {
  await page.goto(`${BASE}/vaults/${id}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => /Balance:\s*[^\d\n]?[\d,.]+/.test(document.body.innerText), undefined, { timeout: 40000 });
  await sleep(1500);
}
async function payWith(asset, value) {
  await page.click('[aria-label="Pay with asset"]');
  await page.locator('[role="option"]').filter({ hasText: asset }).first().click();
  await sleep(1500);
  await amount().fill(value);
  await page.waitForSelector("text=/1-TX atomic|2-TX/", { timeout: 40000 });
  await sleep(1000);
}
const acceptImpact = async () => {
  const box = page.locator('text="I accept the price impact on this route"');
  if (await box.isVisible().catch(() => false)) await box.click();
};

try {
  // The extension starts on Main Net, so this is what every newcomer meets.
  await page.goto(`${BASE}/vaults/xlm`, { waitUntil: "domcontentloaded" });
  await page.click('header button:has-text("Connect Wallet")');
  await page.locator("li").filter({ hasText: "Varial" }).first().click({ timeout: 20000 });
  await page.waitForFunction(() => document.body.innerText.includes("Wrong Wallet Network"), undefined, { timeout: 30000 }).catch(() => {});
  const warned = await page.locator('[role="alert"]').first().innerText().catch(() => "");
  check("Connect on Main Net: told to switch", /Main Net/.test(warned) && seen.includes("grant"), warned);

  await setNetwork("Test Net");
  await page.bringToFront();
  const synced = await page.waitForFunction(() => !document.body.innerText.includes("Wrong Wallet Network"), undefined, { timeout: 20000 }).then(() => true, () => false);
  check("Switching the wallet to Test Net clears the warning", synced);
  // The browser also stores the vault's operator addresses, so match the one shown in the header.
  const [head, tail] = (await page.locator("header button").filter({ hasText: /^G\w{5}\.\.\.\w{6}$/ }).innerText()).split("...");
  const stored = await page.evaluate(() => Object.values(localStorage).join(" ").match(/G[A-Z2-7]{55}/g) || []);
  const addr = stored.find((a) => a.startsWith(head) && a.endsWith(tail));
  if (!addr) throw new Error("connected address not found");
  console.log(`  wallet ${addr}`);

  await page.click('button:has-text("Get 10,000 XLM")');
  const funded = await page.waitForFunction(() => /Balance:\s*10,000/.test(document.body.innerText), undefined, { timeout: 40000 }).then(() => true, () => false);
  check("Faucet funds the wallet", funded);
  await page.waitForFunction(() => !document.body.innerText.includes("Confirming..."), undefined, { timeout: 40000 });

  await amount().fill("50");
  let r = await act("Deposit XLM", "Deposit confirmed", "Transaction failed");
  check("Deposit right after the network switch", r.ok && (await balance(VXLM, addr)) > 49, r.detail);

  const addToken = page.locator('button:text-is("Add vXLM to wallet")');
  decline = "yes";
  await addToken.click();
  for (let i = 0; i < 40 && !seen.includes("token-declined"); i++) await sleep(500);
  const offeredAgain = await addToken.waitFor({ timeout: 10000 }).then(() => true, () => false);
  await addToken.click();
  const added = await page.waitForSelector("text=vXLM added to wallet", { timeout: 30000 }).then(() => true, () => false);
  await wallet.goto(`${home}#/`);
  const listed = await wallet.waitForSelector("text=vXLM", { timeout: 20000 }).then(() => true, () => false);
  await page.bringToFront();
  check("Add vXLM to wallet: decline, then approve", offeredAgain && added && listed, `again=${offeredAgain} added=${added} listed=${listed} [${seen.join(", ")}]`);

  await amount().fill("5");
  decline = "yes";
  r = await act("Deposit XLM", "Transaction failed", "Deposit confirmed");
  check("Declining in the wallet moves nothing", r.ok && seen.includes("declined") && (await balance(VXLM, addr)) < 51, r.detail);

  await page.reload({ waitUntil: "domcontentloaded" });
  const kept = await page.waitForSelector(`header button:has-text("${addr.slice(0, 6)}")`, { timeout: 25000 }).then(() => true, () => false);
  check("Reload keeps the wallet connected", kept);
  await page.waitForFunction(() => /Balance:\s*9,9/.test(document.body.innerText), undefined, { timeout: 30000 });

  await tab("Withdraw");
  await amount().fill("10");
  await sleep(1000);
  r = await act("Withdraw Exact XLM", "Withdrawal confirmed", "Transaction failed");
  check("Partial withdrawal", r.ok, r.detail);

  await tab("Transfer");
  await amount().fill("1");
  const friend = Sdk.Keypair.random().publicKey();
  await page.fill("#vusdc-transfer-to", friend);
  r = await act("Transfer vXLM", "Transfer confirmed", "Transfer failed");
  check("Transfer shares", r.ok && (await balance(VXLM, friend)) === 1, r.detail);

  await tab("Deposit");
  await page.click('button:text-is("Max")');
  r = await act("Deposit XLM", "Deposit confirmed", "Transaction failed");
  check("Max deposit", r.ok, r.detail);
  await tab("Withdraw");
  await page.click('button:text-is("Max")');
  await sleep(1000);
  r = await act("Withdraw Exact XLM", "Withdrawal confirmed", "Transaction failed");
  check("Max withdrawal returns everything", r.ok && (await balance(VXLM, addr)) === 0 && (await balance(XLM, addr)) > 9990, `${r.detail} wallet=${await balance(XLM, addr)}`);

  await openVault("usdc");
  await payWith("XLM", "20");
  const cmp = page.locator('button:has-text("Compare")');
  if (!(await text()).includes("2-TX") && (await cmp.isVisible().catch(() => false))) {
    await cmp.click();
    await page.locator("button").filter({ hasText: "SDEX" }).first().click();
    await sleep(800);
  }
  const twoStep = (await text()).includes("2-TX");
  await acceptImpact();
  r = await act("Swap & Deposit", "Swap & Deposit confirmed", "Swap & Deposit failed");
  check("Two-step swap: XLM into vUSDC", twoStep && r.ok && (await balance(VUSDC, addr)) > 0, r.detail);

  await payWith("XLM", "20");
  const cmp2 = page.locator('button:has-text("Compare")');
  if ((await text()).includes("2-TX") && (await cmp2.isVisible().catch(() => false))) {
    await cmp2.click();
    await page.locator("button").filter({ hasText: "Impact:" }).filter({ hasNotText: "SDEX" }).first().click();
    await sleep(800);
  }
  const oneStep = (await text()).includes("1-TX atomic");
  await acceptImpact();
  r = await act("Swap & Deposit", "Swap & Deposit confirmed", "Swap & Deposit failed");
  check("One-step swap: XLM into vUSDC", oneStep && r.ok, r.detail);

  await tab("Withdraw");
  await page.click('button:text-is("Max")');
  await sleep(1000);
  r = await act("Withdraw Exact USDC", "Withdrawal confirmed", "Transaction failed");
  check("Withdraw all USDC", r.ok && (await balance(VUSDC, addr)) === 0 && (await balance(USDC, addr)) > 0, `${r.detail} usdc=${await balance(USDC, addr)}`);

  await wallet.goto(`${home}#/settings`);
  await wallet.getByText("Lock Varial").click();
  await sleep(1500);
  await openVault("xlm").catch(() => {});
  if (await page.locator('header button:has-text("Connect Wallet")').isVisible()) {
    check("Locked wallet", false, "the site dropped the session");
  } else {
    await amount().fill("5");
    r = await act("Deposit XLM", "Deposit confirmed", "Transaction failed");
    check("Locked wallet: unlock, then the deposit goes through", r.ok && seen.includes("unlock"), r.detail);
  }
  check("No page errors", errors.length === 0, errors.join(" | ").slice(0, 300));
} catch (e) {
  check("Suite finished", false, `${String(e.message).split("\n").slice(0, 3).join(" ")} [wallet: ${seen.join(", ")}]`);
  await page.screenshot({ path: path.join(process.env.TEMP || ".", "vane_real_wallet_fail.png") }).catch(() => {});
}
await ctx.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
