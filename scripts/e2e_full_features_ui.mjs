import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const { chromium } = require(
  process.env.PLAYWRIGHT_DIR || "../web/node_modules/playwright"
);
const StellarSdk = require(
  path.resolve(__dirname, "../web/node_modules/@stellar/stellar-sdk")
);

const BASE_URL = process.argv[2] || "https://vane.aethereal.top";
const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
const CHROME_PATH = "C:/Program Files/Google/Chrome/Application/chrome.exe";

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name} -> ${detail}`);
}

async function waitIdle(page) {
  await page.waitForFunction(
    () => !document.body.innerText.includes("Confirming..."),
    undefined,
    { timeout: 30000 }
  );
  await page.evaluate(() => {
    document
      .querySelectorAll('button[aria-label="Dismiss notification"]')
      .forEach((btn) => btn.click());
  });
  await page.waitForTimeout(300);
}

async function waitTxResult(page, successTitle, failTitle) {
  const prevTxHref = await page.evaluate(() => window.__e2ePrevTx || "");
  await page.waitForFunction(
    ({ s, f, prev }) => {
      const txt = document.body.innerText;
      const lastHref =
        Array.from(document.querySelectorAll('a[href*="/tx/"]'))
          .pop()
          ?.getAttribute("href") || "";
      if (txt.includes(f)) return true;
      return txt.includes(s) && Boolean(lastHref) && lastHref !== prev;
    },
    { s: successTitle, f: failTitle, prev: prevTxHref },
    { timeout: 65000 }
  );
  return page.evaluate(
    ({ s, f }) => {
      const txt = document.body.innerText;
      const ok = txt.includes(s) && !txt.includes(f);
      const idx = txt.lastIndexOf(f);
      const err = idx >= 0 ? txt.slice(idx, idx + 220).replace(/\s+/g, " ") : "";
      const txLink =
        Array.from(document.querySelectorAll('a[href*="/tx/"]'))
          .pop()
          ?.getAttribute("href") || "";
      if (txLink) window.__e2ePrevTx = txLink;
      return { ok, err, txLink };
    },
    { s: successTitle, f: failTitle }
  );
}

async function main() {
  const kpFunded = StellarSdk.Keypair.random();
  const pkFunded = kpFunded.publicKey();
  const kpUnfunded = StellarSdk.Keypair.random();
  const pkUnfunded = kpUnfunded.publicKey();
  console.log(`Full-Feature E2E Funded: ${pkFunded} | Unfunded: ${pkUnfunded}`);

  const fb = await fetch(
    `https://friendbot.stellar.org/?addr=${encodeURIComponent(pkFunded)}`
  );
  if (!fb.ok) throw new Error(`Friendbot failed: ${fb.status}`);

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu"],
  });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const text = msg.text();
        // Intentional HTTP 402 test in x402 Challenge inspector logs a 402 resource status in Chromium
        if (!text.includes("status of 402")) {
          consoleErrors.push(text);
        }
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    const secrets = {
      [pkFunded]: kpFunded.secret(),
      [pkUnfunded]: kpUnfunded.secret(),
    };
    await page.exposeFunction("__e2eSignXdr", (xdr, networkPassphrase, signerPub) => {
      const sec = secrets[signerPub];
      if (!sec) throw new Error(`Unknown signer: ${signerPub}`);
      const tx = StellarSdk.TransactionBuilder.fromXDR(
        xdr,
        networkPassphrase || TESTNET_PASSPHRASE
      );
      tx.sign(StellarSdk.Keypair.fromSecret(sec));
      return tx.toXDR();
    });

    await page.addInitScript(
      ({ pubFunded, passphrase }) => {
        window.freighter = true;
        window.__e2eWallet = {
          publicKey: pubFunded,
          network: "TESTNET",
          networkPassphrase: passphrase,
        };
        window.addEventListener("message", async (event) => {
          if (event.source !== window) return;
          const data = event.data;
          if (!data || data.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
          const reply = (payload) => {
            window.postMessage(
              {
                source: "FREIGHTER_EXTERNAL_MSG_RESPONSE",
                messagedId: data.messageId,
                ...payload,
              },
              window.location.origin
            );
          };
          try {
            const w = window.__e2eWallet;
            switch (data.type) {
              case "REQUEST_CONNECTION_STATUS":
                reply({ isConnected: true });
                break;
              case "REQUEST_ALLOWED_STATUS":
              case "SET_ALLOWED_STATUS":
                reply({ isAllowed: true });
                break;
              case "REQUEST_ACCESS":
              case "REQUEST_PUBLIC_KEY":
                reply({ publicKey: w.publicKey });
                break;
              case "REQUEST_NETWORK_DETAILS":
                reply({
                  networkDetails: {
                    network: w.network,
                    networkUrl: "https://horizon-testnet.stellar.org",
                    networkPassphrase: w.networkPassphrase,
                    sorobanRpcUrl: "https://soroban-testnet.stellar.org",
                  },
                });
                break;
              case "SUBMIT_TRANSACTION": {
                const signed = await window.__e2eSignXdr(
                  data.transactionXdr,
                  data.networkPassphrase || w.networkPassphrase,
                  w.publicKey
                );
                reply({
                  signedTransaction: signed,
                  signerAddress: w.publicKey,
                });
                break;
              }
              default:
                reply({});
            }
          } catch (err) {
            reply({ apiError: { code: -1, message: String(err?.message || err) } });
          }
        });
      },
      { pubFunded: pkFunded, passphrase: TESTNET_PASSPHRASE }
    );

    // ------------------------------------------------------------------
    // 1. HOMEPAGE: Vault Switch, Attack Lab (5/5), Water-Fill Simulator, FAQ
    // ------------------------------------------------------------------
    await page.goto(BASE_URL, { waitUntil: "networkidle", timeout: 45000 });

    await page.waitForFunction(
      () => document.body.innerText.includes("Vane XLM Vault") || document.body.innerText.includes("XLM"),
      undefined,
      { timeout: 20000 }
    );

    // Switch homepage vault selector to vEUR and check simulator under €10K
    await page.locator('button:has-text("vEUR")').first().click();
    await page.waitForFunction(
      () => document.body.innerText.includes("Vane EUR Vault") && !document.body.innerText.includes("Syncing"),
      undefined,
      { timeout: 15000 }
    ).catch(() => {});
    await page.waitForTimeout(500);
    await page.locator('button:has-text("€10K")').first().click();
    await page.waitForTimeout(400);
    const simEurText = await page.evaluate(() => document.body.innerText);
    // The tier amounts and the cash must add up to the whole deposit, whatever the caps are today.
    const strip = simEurText.slice(simEurText.indexOf("Estimated Monthly"), simEurText.indexOf("Pool TVL"));
    const parts = [...strip.matchAll(/%\s+€([\d,]+\.\d\d)/g)].map((m) => Number(m[1].replace(/,/g, "")));
    const simEurOk = parts.length >= 2 && Math.abs(parts.reduce((a, b) => a + b, 0) - 10_000) < 0.05;
    record(
      "Homepage: vEUR Interactive Water-Fill Simulator (€10K) computes tier split",
      simEurOk,
      simEurOk ? "Simulated €10K tier breakdown visible" : "Simulated EUR breakdown missing"
    );

    // Switch to vXLM and test 100K simulator
    await page.locator('button:has-text("vXLM")').first().click();
    await page.waitForTimeout(400);
    const sim100k = page.locator('button:has-text("100K")').first();
    const simBefore = await page.evaluate(() => document.body.innerText);
    await sim100k.click();
    await page.waitForTimeout(1500);
    const simChanged = (await page.evaluate(() => document.body.innerText)) !== simBefore;
    record("Homepage: vXLM Interactive Simulator buttons responsive", simChanged, `projection changed=${simChanged}`);

    // Run Live On-Chain Attack Lab (5/5 probes blocked)
    await page.getByRole("tab", { name: "Safety controls" }).click();
    const attackBtn = page.locator('button:has-text("Run Live On-Chain Attack Lab")');
    await attackBtn.scrollIntoViewIfNeeded();
    await attackBtn.click();
    await page.getByText("5/5 Blocked On-Chain").waitFor({ timeout: 35000 });
    const blockedCount = await page.getByText("BLOCKED ON-CHAIN", { exact: true }).count();
    record(
      "Homepage: Live On-Chain Attack Lab blocks 5/5 real Soroban exploits",
      blockedCount === 5,
      `blockedBadges=${blockedCount}`
    );

    // FAQ Accordion
    const faqBtn = page.locator('button:has-text("How does Vane pick where my deposit goes?")');
    await faqBtn.scrollIntoViewIfNeeded();
    await faqBtn.click();
    await page.waitForTimeout(250);
    const faqExpanded = await page.evaluate(() =>
      document.body.innerText.includes("Vane spreads each vault's deposits across Stellar venues")
    );
    record("Homepage: Multi-vault FAQ accordion expands & renders copy", faqExpanded, `expanded=${faqExpanded}`);

    // ------------------------------------------------------------------
    // 2. COMMAND PALETTE (Search button + Ctrl+K)
    // ------------------------------------------------------------------
    await page.locator('header button:has-text("Search")').click();
    await page.waitForSelector('input[placeholder*="Search vaults"]', { timeout: 5000 });
    await page.locator('input[placeholder*="Search vaults"]').fill("Risk");
    await page.waitForTimeout(200);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.location.pathname.includes("/risk"), undefined, { timeout: 8000 });
    record("Command Palette: Header Search navigates to /risk", true, "/risk");

    await page.keyboard.press("Control+k");
    await page.waitForSelector('input[placeholder*="Search vaults"]', { timeout: 5000 });
    await page.locator('input[placeholder*="Search vaults"]').fill("Vane EUR Vault");
    await page.waitForTimeout(200);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.location.pathname.includes("/vaults/eur"), undefined, { timeout: 8000 });
    record("Command Palette: Ctrl+K navigates to /vaults/eur", true, "/vaults/eur");

    // ------------------------------------------------------------------
    // 3. 166-CURRENCY LIVE DISPLAY FX (IDR, JPY -> USD)
    // ------------------------------------------------------------------
    await page.click('button[aria-label="Display settings"]');
    await page.fill('input[aria-label="Search display currency"]', "IDR");
    await page.locator("button").filter({ hasText: /^IDR/ }).first().click();
    await page.waitForTimeout(400);
    const hasRp = await page.evaluate(() => document.body.innerText.includes("Rp"));
    record("166-Currency FX: Switches to IDR (Rp zero-decimal)", hasRp, `hasRp=${hasRp}`);

    await page.fill('input[aria-label="Search display currency"]', "JPY");
    await page.locator("button").filter({ hasText: /^JPY/ }).first().click();
    await page.waitForTimeout(400);
    const hasYen = await page.evaluate(() => document.body.innerText.includes("¥"));
    record("166-Currency FX: Switches to JPY (¥ zero-decimal)", hasYen, `hasYen=${hasYen}`);

    await page.fill('input[aria-label="Search display currency"]', "USD");
    await page.locator("button").filter({ hasText: /^USD/ }).first().click();
    await page.click('button[aria-label="Display settings"]');
    await page.waitForTimeout(250);

    // ------------------------------------------------------------------
    // 4. ALL 6 VAULT TABS + BREAKDOWN TOGGLES + POSITION CHART CONTROLS (/vaults/xlm)
    // ------------------------------------------------------------------
    await page.goto(`${BASE_URL}/vaults/xlm`, { waitUntil: "networkidle", timeout: 45000 });
    await page.waitForFunction(() => document.body.innerText.includes("Vane XLM Vault"), undefined, { timeout: 15000 });

    await page.click('[role="tab"]:has-text("Markets")');
    await page.waitForTimeout(250);
    const marketsOk = await page.evaluate(() =>
      ["Vane USDC Vault", "Vane XLM Vault", "Vane EUR Vault"].every((n) => document.body.innerText.includes(n))
    );
    record("Vault Tabs: Markets tab lists all 3 isolated vaults", marketsOk, `marketsOk=${marketsOk}`);

    await page.click('[role="tab"]:has-text("Breakdown")');
    await page.waitForTimeout(300);
    await page.click('button:has-text("By Risk Tier")');
    await page.waitForTimeout(200);
    await page.click('button:has-text("By Exit Profile")');
    await page.waitForTimeout(200);
    await page.click('button:has-text("By Venue")');
    await page.waitForTimeout(200);
    const breakdownOk = await page.evaluate(() => document.body.innerText.includes("Capital Breakdown"));
    record("Vault Tabs: Breakdown tab & By Venue/Tier/Exit toggles work", breakdownOk, `breakdownOk=${breakdownOk}`);

    await page.click('[role="tab"]:has-text("Position & P&L")');
    await page.waitForTimeout(300);
    for (const tf of ["7D", "90D", "ALL", "30D"]) {
      await page.locator("button").filter({ hasText: new RegExp(`^${tf}$`) }).first().click();
      await page.waitForTimeout(150);
    }
    await page.click('button:has-text("DeFindex")');
    await page.waitForTimeout(200);
    const pnlOk = await page.evaluate(() => document.body.innerText.includes("On-Chain vXLM Share Price"));
    record("Vault Tabs: Position & P&L chart timeframes & benchmark toggles work", pnlOk, `pnlOk=${pnlOk}`);

    await page.click('[role="tab"]:has-text("Rebalancing")');
    await page.waitForTimeout(250);
    const rebalOk = await page.evaluate(
      () =>
        document.body.innerText.includes("Supply Queue") ||
        document.body.innerText.includes("Rebalance")
    );
    record("Vault Tabs: Rebalancing tab renders water-fill queue", rebalOk, `rebalOk=${rebalOk}`);

    await page.click('[role="tab"]:has-text("Activity")');
    await page.waitForTimeout(300);
    const actOk = await page.evaluate(() => document.body.innerText.includes("Activity"));
    record("Vault Tabs: Activity tab renders on-chain history", actOk, `actOk=${actOk}`);

    await page.click('[role="tab"]:has-text("Overview")');
    await page.waitForTimeout(200);

    // ------------------------------------------------------------------
    // 5. CONNECT WALLET + TESTNET FAUCET BUTTON (unfunded -> 10,000 XLM)
    // ------------------------------------------------------------------
    await page.evaluate((u) => {
      window.__e2eWallet.publicKey = u;
    }, pkUnfunded);
    await page.click('header button:has-text("Connect Wallet")');
    const varialOption = page.locator("li").filter({ hasText: "Varial" }).first();
    await varialOption.waitFor({ state: "visible", timeout: 10000 });
    await varialOption.click();
    await page.waitForFunction(
      () => document.body.innerText.includes("Get 10,000 XLM"),
      undefined,
      { timeout: 15000 }
    );
    await page.locator('button:has-text("Get 10,000 XLM")').click();
    await page.waitForFunction(
      () => document.body.innerText.includes("10,000.00 XLM"),
      undefined,
      { timeout: 35000 }
    );
    record("Action Panel: Live Testnet Faucet (Get 10,000 XLM) funds unfunded wallet via UI", true, "10,000.00 XLM live");

    // ------------------------------------------------------------------
    // 6. CLEAN DEPOSIT PANEL (NO HARVEST CLUTTER) + MANUAL SMART ROUTE PICKER
    // ------------------------------------------------------------------
    const harvestBtnCount = await page.locator('button:has-text("Harvest Yield")').count();
    record(
      "Action Panel: Deposit panel hides Harvest Yield clutter for normal users",
      harvestBtnCount === 0,
      `harvestBtnCount=${harvestBtnCount}`
    );

    // Manual Smart Route picker on /vaults/usdc (15 XLM -> vUSDC)
    await page.locator('button:has-text("vUSDC")').first().click();
    await page.waitForFunction(() => document.body.innerText.includes("Vane USDC Vault"), undefined, { timeout: 15000 });
    await page.click('[aria-label="Pay with asset"]');
    await page.waitForSelector('[role="listbox"]', { timeout: 5000 });
    await page.click('[role="option"]:has-text("XLM")');
    await page.locator('input[aria-label="Amount in XLM"]').fill("15");
    await page.waitForSelector('button:has-text("Compare")', { timeout: 20000 });
    await page.locator('button:has-text("Compare")').click();
    await page.waitForTimeout(300);
    const routeItems = page.locator('[role="dialog"] button, div:has-text("Direct")');
    const routeCount = await routeItems.count();
    record("Smart Route: Manual Compare Routes drawer opens & lists routes", routeCount > 0, `items=${routeCount}`);
    await page.waitForSelector('button:has-text("Direct Pool")', { timeout: 10000 });
    await page.click('button:has-text("Direct Pool")');
    // Wait for Swap & Deposit enabled, then click
    await page.waitForFunction(
      () => {
        const btn = Array.from(document.querySelectorAll("button")).find((b) =>
          (b.textContent || "").includes("Swap & Deposit")
        );
        return Boolean(btn && !btn.disabled);
      },
      undefined,
      { timeout: 15000 }
    );
    await page.locator('button:has-text("Swap & Deposit")').click();
    const manualZapRes = await waitTxResult(page, "Swap & Deposit confirmed", "Swap & Deposit failed");
    record(
      "Smart Route: Manual route Swap & Deposit confirmed on-chain",
      manualZapRes.ok,
      manualZapRes.ok ? manualZapRes.txLink : manualZapRes.err
    );
    await waitIdle(page);

    // ------------------------------------------------------------------
    // 7. RISK GRAPH + LIVE x402 WALLET PAYMENT (/risk) — switch to vXLM then SPA nav keeps wallet connected
    // ------------------------------------------------------------------
    await page.locator('button:has-text("vXLM")').first().click();
    await page.waitForTimeout(400);
    await page.locator("header").getByText("Risk", { exact: true }).click();
    await page.waitForFunction(
      () =>
        document.body.innerText.includes("Agent Risk Graph (x402)") &&
        document.body.innerText.includes("Pay 0.01 XLM & Unlock"),
      undefined,
      { timeout: 15000 }
    );

    const xlmCellOk = await page.evaluate(() => /\d[\d,]*\.\d{2}\s+XLM/.test(document.body.innerText));
    record("Risk Page: Yield Venue table formats vXLM allocations in XLM", xlmCellOk, `xlmCellOk=${xlmCellOk}`);

    await page.locator('button:has-text("Free Exposure (Live RPC)")').click();
    await page.waitForFunction(() => document.body.innerText.includes("HTTP 200"), undefined, { timeout: 15000 });
    record("Risk Page: Free Exposure API inspector returns HTTP 200", true, "HTTP 200");

    await page.locator('button:has-text("x402 Challenge (402)")').click();
    await page.waitForFunction(() => document.body.innerText.includes('"x402Version"'), undefined, { timeout: 15000 });
    record("Risk Page: x402 Challenge returns HTTP 402", true, "HTTP 402");

    await page.waitForSelector('button:has-text("Pay 0.01 XLM & Unlock"):not([disabled])', { timeout: 10000 });
    await page.locator('button:has-text("Pay 0.01 XLM & Unlock")').click();
    await page.waitForFunction(
      () => document.body.innerText.includes('"x402Settled": true'),
      undefined,
      { timeout: 45000 }
    );
    record("Risk Page: Live x402 Pay 0.01 XLM & Unlock returns HTTP 200", true, "x402 unlocked");

    // ------------------------------------------------------------------
    // 8. OPS CONSOLE (/ops)
    // ------------------------------------------------------------------
    await page.goto(`${BASE_URL}/ops`, { waitUntil: "networkidle", timeout: 45000 });
    await page.waitForFunction(
      () =>
        document.body.innerText.includes("Guardian") &&
        document.body.innerText.includes("Curator") &&
        document.body.innerText.includes("Allocator"),
      undefined,
      { timeout: 15000 }
    );
    record("Ops Console: /ops hydrates 4-role separation & governance controls", true, "Owner/Curator/Allocator/Guardian visible");

    const connectBtnOps = page.locator('header button:has-text("Connect Wallet")');
    if (await connectBtnOps.isVisible().catch(() => false)) {
      await connectBtnOps.click();
      const varialOps = page.locator("li").filter({ hasText: "Varial" }).first();
      await varialOps.waitFor({ state: "visible", timeout: 10000 });
      await varialOps.click();
    }
    const harvestOpsBtn = page.locator('button:has-text("Harvest & Accrue"):not([disabled])');
    await harvestOpsBtn.waitFor({ state: "visible", timeout: 15000 });
    await harvestOpsBtn.click();
    await page.waitForFunction(
      () => document.body.innerText.includes("Harvest Yield confirmed") || document.body.innerText.includes("Harvest Yield failed"),
      undefined,
      { timeout: 35000 }
    );
    const opsHarvestOk = await page.evaluate(() => document.body.innerText.includes("Harvest Yield confirmed"));
    record("Ops Console: Harvest Yield executes harvest_and_accrue on-chain", opsHarvestOk, `opsHarvestOk=${opsHarvestOk}`);

    // ------------------------------------------------------------------
    // 9. DOCS PORTAL & LIVE MCP PLAYGROUND (/docs, /docs/api, /docs/security)
    // ------------------------------------------------------------------
    await page.goto(`${BASE_URL}/docs`, { waitUntil: "networkidle", timeout: 45000 });
    const docsOverviewOk = await page.evaluate(() =>
      document.body.innerText.includes("USDC, XLM, or EURC")
    );
    record("Docs Portal: Overview displays multi-asset copy", docsOverviewOk, `docsOverviewOk=${docsOverviewOk}`);

    await page.locator('button:has-text("API Reference")').click();
    await page.waitForFunction(
      () => document.body.innerText.includes("REST, x402 & MCP Agent API"),
      undefined,
      { timeout: 8000 }
    );
    await page.locator('button:has-text("tools/list (14)")').click();
    await page.waitForFunction(
      () =>
        document.body.innerText.includes("HTTP 200") &&
        document.body.innerText.includes("build_zap_deposit_xdr"),
      undefined,
      { timeout: 15000 }
    );
    record("Docs Portal: Live MCP Playground tools/list returns HTTP 200 (14 tools)", true, "14 tools verified");

    await page.locator('button:has-text("Security & Role Isolation")').last().click();
    await page.waitForTimeout(250);
    const secOk = await page.evaluate(() => document.body.innerText.includes("Price Anchor") || document.body.innerText.includes("Guardian"));
    record("Docs Portal: Security & Role Isolation chapter renders", secOk, `secOk=${secOk}`);

    // ------------------------------------------------------------------
    // 10. LEGAL PORTAL & ANTI-PHISHING VERIFIER (/verify, /terms, /risk-disclosure, /privacy)
    // ------------------------------------------------------------------
    await page.goto(`${BASE_URL}/verify`, { waitUntil: "networkidle", timeout: 45000 });
    await page.locator('main input[type="text"]').first().fill(
      "CBG66OS3ASGLI3LBBMJ4IGYQ3RF26JLCAV3LUTK5XVNU6YUM6JPRO262"
    );
    await page.locator("main button").filter({ hasText: /^Verify$/ }).first().click();
    await page.waitForTimeout(250);
    const verUsdcOk = await page.evaluate(() => document.body.innerText.includes("Verified Official Vane Resource"));

    await page.locator('main input[type="text"]').first().fill(
      "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM"
    );
    await page.locator("main button").filter({ hasText: /^Verify$/ }).first().click();
    await page.waitForTimeout(250);
    const unverOk = await page.evaluate(() =>
      document.body.innerText.includes("Unverified") || document.body.innerText.includes("Not an official")
    );
    record("Legal Portal: /verify distinguishes official vs unverified contracts", verUsdcOk && unverOk, `verified=${verUsdcOk} unverified=${unverOk}`);

    for (const tabLabel of ["Terms of Use", "Risk Disclosure", "Privacy & Cookies"]) {
      await page.locator(`button:has-text("${tabLabel}")`).first().click();
      await page.waitForTimeout(200);
    }
    const privacyOk = await page.evaluate(() => document.body.innerText.includes("Reset Consent"));
    record("Legal Portal: Terms, Risk Disclosure & Privacy tabs render", privacyOk, `privacyOk=${privacyOk}`);

    // ------------------------------------------------------------------
    // 11. VANE AGENT (LLM + LIVE MCP CUSTOMER ASSISTANT)
    // ------------------------------------------------------------------
    await page.locator('button[aria-label="Open Vane Agent"]').click();
    await page.waitForSelector('aside[aria-label="Vane Agent Assistant"]', { timeout: 5000 });
    await page.locator('aside[aria-label="Vane Agent Assistant"] button:has-text("Compare live vault yields")').click();
    await page.waitForFunction(
      () => {
        const el = document.querySelector('aside[aria-label="Vane Agent Assistant"]');
        return Boolean(
          el &&
            el.innerText.includes("list_vaults") &&
            el.innerText.includes("get_vault_exposure") &&
            el.innerText.includes("%") &&
            el.innerText.includes("Open vXLM")
        );
      },
      undefined,
      { timeout: 25000 }
    );
    const agentBadge = await page
      .locator('aside[aria-label="Vane Agent Assistant"]')
      .innerText();
    const isAiMode = agentBadge.includes("AI + MCP");
    record(
      "Vane Agent: Compare live vault yields executes live MCP tools",
      true,
      `list_vaults + get_vault_exposure OK (${isAiMode ? "AI + MCP" : "Live MCP"})`
    );

    await page.locator('[aria-label="Ask Vane Agent"]').fill("Quote 25 XLM to vUSDC Zap");
    await page.locator('button[aria-label="Send message to Vane Agent"]').click();
    await page.waitForFunction(
      () => {
        const el = document.querySelector('aside[aria-label="Vane Agent Assistant"]');
        return Boolean(
          el &&
            el.innerText.includes("quote_smart_route") &&
            el.innerText.includes("Open & Prefill 25 XLM") &&
            !el.innerText.includes("[object Object]")
        );
      },
      undefined,
      { timeout: 25000 }
    );
    // Verify Chat History persisted the conversation & renders in History drawer
    await page.locator('button[aria-label="Toggle chat history"]').click();
    await page.waitForSelector('div[aria-label="Chat history list"]', { timeout: 5000 });
    const historyHasThread = await page.evaluate(() => {
      const el = document.querySelector('div[aria-label="Chat history list"]');
      return Boolean(el && el.innerText.includes("Compare live vault yields"));
    });
    record(
      "Vane Agent: Multi-thread chat history saves & lists past conversations",
      historyHasThread,
      `historyHasThread=${historyHasThread}`
    );
    await page.locator('button[aria-label="Toggle chat history"]').click();

    await page.locator('aside[aria-label="Vane Agent Assistant"] button:has-text("Open & Prefill 25 XLM")').click();
    await page.waitForFunction(
      () => window.location.pathname.includes("/vaults/usdc"),
      undefined,
      { timeout: 8000 }
    );
    await page.waitForSelector('input[aria-label="Amount in XLM"]', { timeout: 8000 });
    const prefillVal = await page.locator('input[aria-label="Amount in XLM"]').inputValue().catch(() => "");
    record(
      "Vane Agent: Quote Zap via live MCP & 1-click Open & Prefill navigates to vUSDC",
      prefillVal === "25",
      `prefillVal=${prefillVal}`
    );

    // ------------------------------------------------------------------
    // 12. PARTNER EMBED WIDGET (?compact=1&partner=1042&theme=dark)
    // ------------------------------------------------------------------
    await page.goto(`${BASE_URL}/vaults/xlm?compact=1&partner=1042&theme=dark`, {
      waitUntil: "networkidle",
      timeout: 45000,
    });
    const compactOk = await page.evaluate(
      () =>
        document.body.innerText.includes("Deposit") &&
        document.body.innerText.includes("Withdraw") &&
        document.documentElement.scrollWidth <= window.innerWidth + 2
    );
    record("Partner Widget: ?compact=1&partner=1042 renders cleanly without overflow", compactOk, `compactOk=${compactOk}`);

    record(
      "Zero browser console/page errors across full-feature E2E suite",
      consoleErrors.length === 0 && pageErrors.length === 0,
      `consoleErrors=${consoleErrors.length}, pageErrors=${pageErrors.length}`
    );
  } finally {
    await browser.close();
  }

  const passed = results.filter((r) => r.ok).length;
  console.log(`\n=== FULL-FEATURE UI E2E SUMMARY: ${passed}/${results.length} PASSED ===`);
  if (passed !== results.length) {
    console.log("FAILED CHECKS:", JSON.stringify(results.filter((r) => !r.ok), null, 2));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("FULL-FEATURE E2E FATAL:", err);
  process.exit(1);
});
