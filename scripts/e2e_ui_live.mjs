import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const { chromium } = require(
  "C:/Users/rezar/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright"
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

async function main() {
  // 1. Create and fund a real ephemeral Testnet account via Friendbot
  const kp = StellarSdk.Keypair.random();
  const publicKey = kp.publicKey();
  const kp2 = StellarSdk.Keypair.random();
  const publicKey2 = kp2.publicKey();
  console.log(`E2E Ephemeral Testnet Wallet: ${publicKey} (alt: ${publicKey2})`);
  const fbRes = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(publicKey)}`);
  if (!fbRes.ok) {
    throw new Error(`Friendbot failed (${fbRes.status})`);
  }
  console.log("Friendbot funded 10,000 XLM.");

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu"],
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 840 },
  });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  // Expose real Stellar SDK signing bridge to the browser
  await page.exposeFunction("__e2eSignXdr", (xdrStr, passphrase) => {
    const tx = StellarSdk.TransactionBuilder.fromXDR(
      xdrStr,
      passphrase || TESTNET_PASSPHRASE
    );
    tx.sign(kp);
    return tx.toXDR();
  });

  // Inject Freighter / Varial extension message protocol before app scripts run
  await page.addInitScript(
    ({ addr, passphrase }) => {
      window.freighter = true;
      window.__e2eWallet = {
        publicKey: addr,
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
                data.networkPassphrase || w.networkPassphrase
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
          reply({
            apiError: { code: -1, message: String(err?.message || err) },
          });
        }
      });
    },
    { addr: publicKey, passphrase: TESTNET_PASSPHRASE }
  );

  try {
    // ------------------------------------------------------------------
    // 1. Navigate to /vaults/xlm and verify shadcn controls + 0px shift
    // ------------------------------------------------------------------
    await page.goto(`${BASE_URL}/vaults/xlm`, { waitUntil: "networkidle", timeout: 45000 });
    await page.waitForSelector('button:has-text("Connect Wallet")', { timeout: 20000 });
    // Wait for live TVL to finish loading
    await page.waitForFunction(
      () => !document.body.innerText.includes("0.00 XLM\nShare Price"),
      { timeout: 20000 }
    ).catch(() => {});

    const rawCounts = await page.evaluate(() => ({
      nativeSelects: document.querySelectorAll("select").length,
      numberInputs: document.querySelectorAll('input[type="number"]').length,
    }));
    record(
      "UI uses shadcn controls (0 native <select>, 0 input[type=number])",
      rawCounts.nativeSelects === 0 && rawCounts.numberInputs === 0,
      JSON.stringify(rawCounts)
    );

    const beforeShift = await page.evaluate(() => {
      const h = document.querySelector("header")?.getBoundingClientRect();
      const m = document.querySelector("main")?.getBoundingClientRect();
      return { headerLeft: h?.left ?? 0, mainLeft: m?.left ?? 0 };
    });

    await page.click('[aria-label="Pay with asset"]');
    await page.waitForSelector('[role="listbox"]', { timeout: 5000 });
    await page.waitForTimeout(150);

    const duringShift = await page.evaluate(() => {
      const h = document.querySelector("header")?.getBoundingClientRect();
      const m = document.querySelector("main")?.getBoundingClientRect();
      return { headerLeft: h?.left ?? 0, mainLeft: m?.left ?? 0 };
    });
    const shiftDelta = Math.max(
      Math.abs(duringShift.headerLeft - beforeShift.headerLeft),
      Math.abs(duringShift.mainLeft - beforeShift.mainLeft)
    );
    record(
      "Radix Select open produces 0px horizontal layout shift",
      shiftDelta < 0.5,
      `delta=${shiftDelta}px (before=${JSON.stringify(beforeShift)}, open=${JSON.stringify(duringShift)})`
    );
    // Close dropdown via Escape
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);

    // ------------------------------------------------------------------
    // 2. Connect Wallet via UI modal (Connect Wallet -> Varial)
    // ------------------------------------------------------------------
    await page.click('header button:has-text("Connect Wallet")');
    // Match Varial <li> item inside Stellar Wallets Kit modal (never the <a> helper link)
    const varialOption = page.locator("li").filter({ hasText: "Varial" }).first();
    await varialOption.waitFor({ state: "visible", timeout: 10000 });
    await varialOption.click();

    await page.waitForFunction(
      () => document.body.innerText.includes("10,000.00 XLM"),
      { timeout: 25000 }
    );
    record(
      "UI Wallet Connect (Varial) displays real 10,000.00 XLM balance",
      true,
      `connected=${publicKey.slice(0, 6)}...${publicKey.slice(-4)}`
    );

    // Verify ZERO "Switch" / "Sync Extension" buttons on page or inside WalletMenu
    const short1 = `${publicKey.slice(0, 6)}...${publicKey.slice(-6)}`;
    await page.click(`header button:has-text("${short1}")`);
    await page.waitForSelector('button:has-text("Disconnect")', { timeout: 5000 });
    const switchMatches = await page.evaluate(() => {
      return Array.from(document.querySelectorAll("button, [role='menuitem']"))
        .map((el) => (el.textContent || "").trim())
        .filter((txt) => /switch wallet|sync extension|^switch$/i.test(txt));
    });
    await page.keyboard.press("Escape");
    record(
      "Zero Switch Wallet / Sync Extension buttons in UI",
      switchMatches.length === 0,
      `matches=${JSON.stringify(switchMatches)}`
    );

    // ------------------------------------------------------------------
    // 3. Real UI Deposit (10 XLM -> vXLM)
    // ------------------------------------------------------------------
    const depositInput = page.locator('input[aria-label="Amount in XLM"]');
    await depositInput.fill("10");
    await page.click('button:has-text("Deposit XLM")');

    await page.waitForFunction(
      () =>
        document.body.innerText.includes("Deposit confirmed") ||
        document.body.innerText.includes("Transaction failed"),
      undefined,
      { timeout: 60000 }
    );

    const depositResult = await page.evaluate(() => {
      const txt = document.body.innerText;
      const confirmed = txt.includes("Deposit confirmed");
      const errMatch = txt.match(/Transaction failed[\s\S]{0,200}/);
      const txLink = Array.from(document.querySelectorAll('a[href*="/tx/"]')).pop()?.getAttribute("href") || "";
      return { confirmed, err: errMatch?.[0] || "", txLink };
    });
    record(
      "Real UI Deposit (10 XLM -> vXLM) confirmed on-chain",
      depositResult.confirmed,
      depositResult.confirmed ? `tx=${depositResult.txLink}` : depositResult.err
    );

    const stickyConfirmedInPanel = await page.evaluate(() => {
      const main = document.querySelector("main");
      if (!main) return false;
      const cards = Array.from(main.querySelectorAll("div"));
      return cards.some((d) => {
        const txt = (d.textContent || "").trim();
        return txt.startsWith("Confirmed") && Boolean(d.querySelector('a[href*="/tx/"]'));
      });
    });
    record(
      "No sticky Confirmed TX box left inside action panel after Deposit -> stickyConfirmedInPanel=false",
      !stickyConfirmedInPanel,
      `stickyConfirmedInPanel=${stickyConfirmedInPanel}`
    );

    // ------------------------------------------------------------------
    // 3b. Cross-vault switch zero-bleed check (vXLM -> vEUR -> vXLM)
    // ------------------------------------------------------------------
    await page.click('button:has-text("vEUR")');
    await page.waitForFunction(
      () => window.location.pathname.includes("/vaults/eur"),
      undefined,
      { timeout: 10000 }
    );
    const eurBleedCheck = await page.evaluate(() => {
      const txt = document.body.innerText;
      const hasXlmBalBleed = txt.includes("Balance: €9,9") || txt.includes("€9,989") || txt.includes("€9,990");
      const hasXlmPosBleed = txt.includes("Your Position\n€10.00") || txt.includes("Your Position\n€9.99");
      return { hasXlmBalBleed, hasXlmPosBleed };
    });
    record(
      "Switching vXLM -> vEUR has zero cross-vault balance/position bleed",
      !eurBleedCheck.hasXlmBalBleed && !eurBleedCheck.hasXlmPosBleed,
      JSON.stringify(eurBleedCheck)
    );
    await page.click('button:has-text("vXLM")');
    await page.waitForFunction(
      () => window.location.pathname.includes("/vaults/xlm"),
      undefined,
      { timeout: 10000 }
    );

    // ------------------------------------------------------------------
    // 4. Real UI Withdraw (50% vXLM -> XLM)
    // ------------------------------------------------------------------
    // Wait for loadSnapshot() + setSubmitting(false) to complete after Deposit
    await page.waitForFunction(
      () =>
        !document.body.innerText.includes("Confirming...") &&
        !/Your Position\s+0\.00 XLM/.test(document.body.innerText),
      undefined,
      { timeout: 25000 }
    );
    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(500);
    await page.locator('input[aria-label="Amount in XLM"]').fill("5");
    await page.waitForTimeout(300);
    const withdrawBtn = page
      .locator('button:has-text("Withdraw Exact XLM"), button:has-text("Withdraw XLM")')
      .first();
    await withdrawBtn.waitFor({ state: "visible", timeout: 10000 });
    const withdrawInputVal = await page.locator('input[aria-label="Amount in XLM"]').inputValue();
    const withdrawBtnLabel = (await withdrawBtn.innerText()).trim();
    console.log(`Withdraw action: input=${withdrawInputVal}, btn="${withdrawBtnLabel}"`);
    await withdrawBtn.click();

    try {
      await page.waitForFunction(
        () =>
          document.body.innerText.includes("Withdrawal confirmed") ||
          document.body.innerText.includes("Redemption queued") ||
          document.body.innerText.includes("Transaction failed"),
        undefined,
        { timeout: 60000 }
      );
    } catch (err) {
      const snap = await page.evaluate(() => document.body.innerText.slice(-800));
      console.error("Withdraw timeout page tail:", snap);
      throw err;
    }

    const withdrawResult = await page.evaluate(() => {
      const txt = document.body.innerText;
      const confirmed = txt.includes("Withdrawal confirmed");
      const errMatch = txt.match(/Transaction failed[\s\S]{0,200}/);
      const txLink = Array.from(document.querySelectorAll('a[href*="/tx/"]')).pop()?.getAttribute("href") || "";
      return { confirmed, err: errMatch?.[0] || "", txLink };
    });
    record(
      "Real UI Withdraw (50% vXLM -> XLM) confirmed on-chain",
      withdrawResult.confirmed,
      withdrawResult.confirmed ? `tx=${withdrawResult.txLink}` : withdrawResult.err
    );

    // ------------------------------------------------------------------
    // 4b. Transfer Tab Invalid Address Validation (no wallet prompt/crash)
    // ------------------------------------------------------------------
    await page.waitForFunction(
      () => !document.body.innerText.includes("Confirming..."),
      undefined,
      { timeout: 25000 }
    );
    await page.click('[role="tab"]:has-text("Transfer")');
    await page.waitForTimeout(300);
    await page.locator('input[aria-label="Shares amount in vXLM"]').fill("0.1");
    await page.locator("#vusdc-transfer-to").fill("G123");
    await page.click('button:has-text("Transfer vXLM")');
    await page.waitForFunction(
      () =>
        document.body.innerText.includes("Enter a valid 56-character Stellar address"),
      undefined,
      { timeout: 5000 }
    );
    record(
      "Transfer tab blocks invalid Stellar address cleanly",
      true,
      "inline validation shown for G123"
    );

    // ------------------------------------------------------------------
    // 4c. Real UI Max Withdraw (remaining vXLM -> XLM)
    // ------------------------------------------------------------------
    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(300);
    await page.click('button:has-text("Max")');
    await page.waitForTimeout(300);
    const maxVal = Number(await page.locator('input[aria-label="Amount in XLM"]').inputValue());
    const exceedsMax = await page.evaluate(() =>
      document.body.innerText.includes("Exceeds your connected wallet balance")
    );
    if (maxVal > 0 && !exceedsMax) {
      await page
        .locator('button:has-text("Withdraw Exact XLM"), button:has-text("Withdraw XLM")')
        .first()
        .click();
      await page.waitForFunction(
        () =>
          document.body.innerText.includes("Withdrawal confirmed") ||
          document.body.innerText.includes("Transaction failed"),
        undefined,
        { timeout: 60000 }
      );
    }
    const maxWithdrawResult = await page.evaluate(() => {
      const txt = document.body.innerText;
      const confirmed = txt.includes("Withdrawal confirmed");
      const txLink =
        Array.from(document.querySelectorAll('a[href*="/tx/"]'))
          .pop()
          ?.getAttribute("href") || "";
      return { confirmed, txLink };
    });
    record(
      "Real UI Max Withdraw (remaining vXLM -> XLM) confirmed on-chain",
      maxVal > 0 && !exceedsMax && maxWithdrawResult.confirmed,
      `maxVal=${maxVal}, exceeds=${exceedsMax}, tx=${maxWithdrawResult.txLink}`
    );

    // ------------------------------------------------------------------
    // 5. Real UI Cross-Asset Zap-In (2 XLM -> vUSDC via Direct Pool 1-TX)
    // ------------------------------------------------------------------
    await page.waitForFunction(
      () => !document.body.innerText.includes("Confirming..."),
      undefined,
      { timeout: 25000 }
    );
    await page.click('button:has-text("vUSDC")');
    await page.waitForFunction(
      () => window.location.pathname.includes("/vaults/usdc"),
      undefined,
      { timeout: 15000 }
    );
    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(800);

    await page.click('[aria-label="Pay with asset"]');
    await page.waitForSelector('[role="listbox"]', { timeout: 5000 });
    await page.click('[role="option"]:has-text("XLM")');

    const zapInput = page.locator('input[aria-label="Amount in XLM"]');
    await zapInput.fill("2");

    // Open route comparison and select Direct Pool (low impact 1-TX atomic)
    await page.waitForSelector('button:has-text("Compare")', { timeout: 20000 });
    await page.click('button:has-text("Compare")');
    await page.waitForSelector('button:has-text("Direct Pool")', { timeout: 10000 });
    await page.click('button:has-text("Direct Pool")');
    await page.waitForTimeout(300);

    // Select 1.0% slippage via Show more and wait for re-quote debounce
    await page.click('button:has-text("Show more")');
    await page.waitForSelector('button:has-text("1.0%")', { timeout: 5000 });
    await page.click('button:has-text("1.0%")');
    await page.waitForTimeout(1500);
    await page.waitForSelector('button:has-text("Direct Pool")', { timeout: 10000 });
    await page.click('button:has-text("Direct Pool")');
    await page.waitForTimeout(300);

    await page.click('button:has-text("Swap & Deposit")');
    await page.waitForFunction(
      () =>
        document.body.innerText.includes("Swap & Deposit confirmed") ||
        document.body.innerText.includes("Swap & Deposit failed"),
      undefined,
      { timeout: 60000 }
    );

    const zapResult = await page.evaluate(() => {
      const txt = document.body.innerText;
      const confirmed = txt.includes("Swap & Deposit confirmed");
      const errMatch = txt.match(/Swap & Deposit failed[\s\S]{0,200}/);
      const txLink = Array.from(document.querySelectorAll('a[href*="/tx/"]')).pop()?.getAttribute("href") || "";
      return { confirmed, err: errMatch?.[0] || "", txLink };
    });
    record(
      "Real UI Cross-Asset Zap-In (2 XLM -> vUSDC 1-TX) confirmed on-chain",
      zapResult.confirmed,
      zapResult.confirmed ? `tx=${zapResult.txLink}` : zapResult.err
    );

    // ------------------------------------------------------------------
    // 5a-2. Real UI Withdraw from vUSDC on XLM-only wallet (auto changeTrust)
    // ------------------------------------------------------------------
    await page.waitForFunction(
      () =>
        !document.body.innerText.includes("Confirming...") &&
        !/Your Position\s+\$0\.00/.test(document.body.innerText),
      undefined,
      { timeout: 25000 }
    );
    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(300);
    await page.click('button:has-text("Max")');
    await page.waitForTimeout(300);
    await page
      .locator('button:has-text("Withdraw Exact USDC"), button:has-text("Withdraw USDC")')
      .first()
      .click();
    await page.waitForFunction(
      () =>
        document.body.innerText.includes("Withdrawal confirmed") ||
        document.body.innerText.includes("Transaction failed"),
      undefined,
      { timeout: 60000 }
    );
    const usdcWithdrawResult = await page.evaluate(() => {
      const txt = document.body.innerText;
      const confirmed = txt.includes("Withdrawal confirmed");
      const errMatch = txt.match(/Transaction failed[\s\S]{0,200}/);
      const txLink =
        Array.from(document.querySelectorAll('a[href*="/tx/"]'))
          .pop()
          ?.getAttribute("href") || "";
      return { confirmed, err: errMatch?.[0] || "", txLink };
    });
    record(
      "Real UI vUSDC Max Withdraw on XLM-only wallet (auto trustline) confirmed",
      usdcWithdrawResult.confirmed,
      usdcWithdrawResult.confirmed ? `tx=${usdcWithdrawResult.txLink}` : usdcWithdrawResult.err
    );

    // ------------------------------------------------------------------
    // 5b. Real UI Cross-Asset Zap-In (100 XLM -> vEUR 1-TX multi-hop)
    // ------------------------------------------------------------------
    await page.waitForFunction(
      () => !document.body.innerText.includes("Confirming..."),
      undefined,
      { timeout: 25000 }
    );
    await page.click('button:has-text("vEUR")');
    await page.waitForFunction(
      () => window.location.pathname.includes("/vaults/eur"),
      undefined,
      { timeout: 15000 }
    );
    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(800);

    await page.click('[aria-label="Pay with asset"]');
    await page.waitForSelector('[role="listbox"]', { timeout: 5000 });
    await page.click('[role="option"]:has-text("XLM")');

    await page.locator('input[aria-label="Amount in XLM"]').fill("100");
    await page.waitForSelector('button:has-text("Swap & Deposit"):not([disabled])', {
      timeout: 20000,
    });
    await page.click('button:has-text("Swap & Deposit")');

    await page.waitForFunction(
      () =>
        document.body.innerText.includes("Swap & Deposit confirmed") ||
        document.body.innerText.includes("Swap & Deposit failed"),
      undefined,
      { timeout: 60000 }
    );
    const eurZapResult = await page.evaluate(() => {
      const txt = document.body.innerText;
      const confirmed = txt.includes("Swap & Deposit confirmed");
      const errMatch = txt.match(/Swap & Deposit failed[\s\S]{0,200}/);
      const txLink =
        Array.from(document.querySelectorAll('a[href*="/tx/"]'))
          .pop()
          ?.getAttribute("href") || "";
      return { confirmed, err: errMatch?.[0] || "", txLink };
    });
    record(
      "Real UI Cross-Asset Zap-In (100 XLM -> vEUR 1-TX) confirmed on-chain",
      eurZapResult.confirmed,
      eurZapResult.confirmed ? `tx=${eurZapResult.txLink}` : eurZapResult.err
    );

    // ------------------------------------------------------------------
    // 6. Auto-detect Wallet Address Change (without clicking Switch)
    // ------------------------------------------------------------------
    await page.waitForFunction(
      () => !document.body.innerText.includes("Confirming..."),
      undefined,
      { timeout: 25000 }
    );
    const short2 = `${publicKey2.slice(0, 6)}...${publicKey2.slice(-6)}`;
    await page.evaluate((nextAddr) => {
      window.__e2eWallet.publicKey = nextAddr;
      window.dispatchEvent(new Event("focus"));
    }, publicKey2);

    await page.waitForFunction(
      (expectedShort) =>
        (document.querySelector("header")?.innerText || "").includes(expectedShort),
      short2,
      { timeout: 12000 }
    );
    const addrDetected = await page.evaluate((expectedShort) => {
      const headerTxt = document.querySelector("header")?.innerText || "";
      return headerTxt.includes(expectedShort);
    }, short2);
    record(
      "Auto-detects wallet address change from extension",
      addrDetected,
      `updatedHeaderTo=${short2}`
    );

    // ------------------------------------------------------------------
    // 7. Auto-detect Wallet Network Change (Main Net -> mismatch, Test Net -> synced)
    // ------------------------------------------------------------------
    await page.evaluate(() => {
      window.__e2eWallet.network = "PUBLIC";
      window.__e2eWallet.networkPassphrase = "Public Global Stellar Network ; September 2015";
      window.dispatchEvent(new Event("focus"));
    });

    await page.waitForFunction(
      () =>
        (document.body.textContent || "").includes("Wrong Wallet Network") &&
        Boolean(document.querySelector('[role="alert"]')),
      undefined,
      { timeout: 10000 }
    );
    const mismatchText = await page.evaluate(
      () => document.querySelector('[role="alert"]')?.textContent?.trim() || ""
    );
    record(
      "Auto-detects Main Net mismatch and disables signing",
      mismatchText.includes("Select Stellar Test Net"),
      mismatchText
    );

    await page.evaluate((testnetPass) => {
      window.__e2eWallet.network = "TESTNET";
      window.__e2eWallet.networkPassphrase = testnetPass;
      window.dispatchEvent(new Event("focus"));
    }, TESTNET_PASSPHRASE);

    await page.waitForFunction(
      () =>
        !(document.body.textContent || "").includes("Wrong Wallet Network") &&
        !document.querySelector('[role="alert"]'),
      undefined,
      { timeout: 10000 }
    );
    record(
      "Auto-clears network mismatch when wallet returns to Test Net",
      true,
      "alert cleared & signing re-enabled"
    );

    record(
      "Zero browser console/page errors across full E2E session",
      consoleErrors.length === 0 && pageErrors.length === 0,
      `consoleErrors=${consoleErrors.length}, pageErrors=${pageErrors.length}${
        consoleErrors.length ? ` (${consoleErrors[0]})` : ""
      }`
    );
  } finally {
    await browser.close();
  }

  const passed = results.filter((r) => r.ok).length;
  console.log(`\n=== E2E UI LIVE SUMMARY: ${passed}/${results.length} PASSED ===`);
  if (passed !== results.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("E2E FATAL:", err);
  process.exit(1);
});
