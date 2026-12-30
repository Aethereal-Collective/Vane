import { patientServer } from "./rpcFetch.mjs";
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
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const RPC_URL = "https://soroban-testnet.stellar.org";

const VAULT_ROUTERS = {
  xlm: "CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3",
  usdc: "CAXIWTB5HO66ECSXEYCJX4VM7ELJEWTIULR23I7MMDDR3FCWQMEOFFY2",
  eur: "CC4ESP5TO3GQG2TGBZ7NKYKU7UBXC3ZYZIRE3ZQJVPRSJBNFBQURC2PT",
};
const VAULT_ASSETS = {
  xlm: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  usdc: "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU",
  eur: "CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ",
};

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name} -> ${detail}`);
}

const rpcServer = patientServer(new StellarSdk.rpc.Server(RPC_URL));

async function readContractBalance(contractId, addr) {
  const src = new StellarSdk.Account(addr, "0");
  const c = new StellarSdk.Contract(contractId);
  const tx = new StellarSdk.TransactionBuilder(src, {
    fee: "100",
    networkPassphrase: TESTNET_PASSPHRASE,
  })
    .addOperation(c.call("balance", new StellarSdk.Address(addr).toScVal()))
    .setTimeout(30)
    .build();
  const sim = await rpcServer.simulateTransaction(tx);
  if (!sim.result) return 0n;
  return BigInt(StellarSdk.scValToNative(sim.result.retval));
}

async function fundKp2FromKp1(kp1, kp2) {
  const acctRes = await fetch(`${HORIZON_URL}/accounts/${kp1.publicKey()}`);
  const acctJson = await acctRes.json();
  const src = new StellarSdk.Account(kp1.publicKey(), acctJson.sequence);
  const tx = new StellarSdk.TransactionBuilder(src, {
    fee: "100",
    networkPassphrase: TESTNET_PASSPHRASE,
  })
    .addOperation(
      StellarSdk.Operation.createAccount({
        destination: kp2.publicKey(),
        startingBalance: "15.0000000",
      })
    )
    .setTimeout(60)
    .build();
  tx.sign(kp1);
  const res = await fetch(`${HORIZON_URL}/transactions`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `tx=${encodeURIComponent(tx.toXDR())}`,
  });
  if (!res.ok) {
    throw new Error(`createAccount kp2 failed: ${await res.text()}`);
  }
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
  await page.waitForTimeout(350);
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
  const res = await page.evaluate(({ s, f }) => {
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
  }, { s: successTitle, f: failTitle });
  return res;
}

async function main() {
  const kp = StellarSdk.Keypair.random();
  const publicKey = kp.publicKey();
  const kp2 = StellarSdk.Keypair.random();
  const publicKey2 = kp2.publicKey();
  console.log(`E2E Ephemeral Testnet Wallet: ${publicKey} (alt: ${publicKey2})`);

  const fbRes = await fetch(
    `https://friendbot.stellar.org/?addr=${encodeURIComponent(publicKey)}`
  );
  if (!fbRes.ok) {
    throw new Error(`Friendbot failed (${fbRes.status})`);
  }
  console.log("Friendbot funded 10,000 XLM.");
  await fundKp2FromKp1(kp, kp2);
  console.log("Funded kp2 with 15 XLM for Deposit Max + Transfer checks.");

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

  const keypairs = new Map([
    [publicKey, kp],
    [publicKey2, kp2],
  ]);

  await page.exposeFunction("__e2eSignXdr", (xdrStr, passphrase, signerAddr) => {
    const signer = keypairs.get(signerAddr) || kp;
    const tx = StellarSdk.TransactionBuilder.fromXDR(
      xdrStr,
      passphrase || TESTNET_PASSPHRASE
    );
    tx.sign(signer);
    return tx.toXDR();
  });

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
    // 1. UI controls, 0px Radix Select shift, Wallet Connect, 0 Switch btns
    // ------------------------------------------------------------------
    await page.goto(`${BASE_URL}/vaults/xlm`, {
      waitUntil: "networkidle",
      timeout: 45000,
    });
    await page.waitForSelector('button:has-text("Connect Wallet")', {
      timeout: 20000,
    });
    await page
      .waitForFunction(
        () => !document.body.innerText.includes("0.00 XLM\nShare Price"),
        { timeout: 20000 }
      )
      .catch(() => {});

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
      `delta=${shiftDelta}px`
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);

    await page.click('header button:has-text("Connect Wallet")');
    const varialOption = page.locator("li").filter({ hasText: "Varial" }).first();
    await varialOption.waitFor({ state: "visible", timeout: 10000 });
    await varialOption.click();
    await page.waitForFunction(
      () => document.body.innerText.includes("XLM"),
      { timeout: 25000 }
    );
    await page.waitForFunction(
      () => /Balance:\s*9,98[45]\./.test(document.body.innerText),
      { timeout: 25000 }
    );
    record(
      "UI Wallet Connect (Varial) displays real live XLM balance",
      true,
      `connected=${publicKey.slice(0, 6)}...${publicKey.slice(-4)}`
    );

    const short1 = `${publicKey.slice(0, 6)}...${publicKey.slice(-6)}`;
    await page.click(`header button:has-text("${short1}")`);
    await page.waitForSelector('button:has-text("Disconnect")', { timeout: 5000 });
    const switchMatches = await page.evaluate(() =>
      Array.from(document.querySelectorAll("button, [role='menuitem']"))
        .map((el) => (el.textContent || "").trim())
        .filter((txt) => /switch wallet|sync extension|^switch$/i.test(txt))
    );
    await page.keyboard.press("Escape");
    record(
      "Zero Switch Wallet / Sync Extension buttons in UI",
      switchMatches.length === 0,
      `matches=${JSON.stringify(switchMatches)}`
    );

    // ------------------------------------------------------------------
    // 2. vXLM SMALL ("dikit") flows: Depo 0.5, WD 0.1, Transfer 0.05
    // ------------------------------------------------------------------
    await page.locator('input[aria-label="Amount in XLM"]').fill("0.5");
    await page.click('button:has-text("Deposit XLM")');
    const xlmSmallDepo = await waitTxResult(page, "Deposit confirmed", "Transaction failed");
    record(
      "vXLM Depo dikit (0.5 XLM -> vXLM) confirmed on-chain",
      xlmSmallDepo.ok,
      xlmSmallDepo.ok ? `tx=${xlmSmallDepo.txLink}` : xlmSmallDepo.err
    );
    await waitIdle(page);

    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(300);
    await page.locator('input[aria-label="Amount in XLM"]').fill("0.1");
    await page.waitForTimeout(300);
    await page.locator('button:has-text("Withdraw Exact XLM")').click();
    const xlmSmallWd = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    record(
      "vXLM WD dikit (0.1 XLM) confirmed on-chain",
      xlmSmallWd.ok,
      xlmSmallWd.ok ? `tx=${xlmSmallWd.txLink}` : xlmSmallWd.err
    );
    await waitIdle(page);

    await page.click('[role="tab"]:has-text("Transfer")');
    await page.waitForTimeout(300);
    await page.locator('input[aria-label="Shares amount in vXLM"]').fill("0.05");
    await page.locator("#vusdc-transfer-to").fill(publicKey2);
    await page.waitForSelector('button:has-text("Transfer vXLM"):not([disabled])', { timeout: 10000 });
    await page.click('button:has-text("Transfer vXLM")');
    const xlmSmallTrf = await waitTxResult(page, "Transfer confirmed", "Transfer failed");
    const kp2VxlmAfterSmall = await readContractBalance(VAULT_ROUTERS.xlm, publicKey2);
    record(
      "vXLM Transfer dikit (0.05 vXLM -> kp2) confirmed on-chain",
      xlmSmallTrf.ok && kp2VxlmAfterSmall > 0n,
      `kp2_vXLM=${kp2VxlmAfterSmall.toString()}, tx=${xlmSmallTrf.txLink}`
    );
    await waitIdle(page);

    // ------------------------------------------------------------------
    // 3. vXLM Back-to-Back WD #1 & #2 + Transfer ALL (Max) + WD ALL (assets & shares)
    // ------------------------------------------------------------------
    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(300);
    await page.locator('input[aria-label="Amount in XLM"]').fill("20");
    await page.click('button:has-text("Deposit XLM")');
    const xlmDepo20 = await waitTxResult(page, "Deposit confirmed", "Transaction failed");
    record(
      "vXLM Deposit (20 XLM -> vXLM) confirmed on-chain",
      xlmDepo20.ok,
      xlmDepo20.ok ? `tx=${xlmDepo20.txLink}` : xlmDepo20.err
    );
    await waitIdle(page);

    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(300);
    await page.locator('input[aria-label="Amount in XLM"]').fill("5");
    await page.waitForTimeout(300);
    await page.locator('button:has-text("Withdraw Exact XLM")').click();
    const xlmWd1 = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    record(
      "vXLM Withdraw #1 (5 XLM) confirmed on-chain",
      xlmWd1.ok,
      xlmWd1.ok ? `tx=${xlmWd1.txLink}` : xlmWd1.err
    );
    await waitIdle(page);

    await page.locator('input[aria-label="Amount in XLM"]').fill("5");
    await page.waitForTimeout(300);
    await page.locator('button:has-text("Withdraw Exact XLM")').click();
    const xlmWd2 = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    record(
      "vXLM Withdraw #2 back-to-back (5 XLM) confirmed on-chain",
      xlmWd2.ok,
      xlmWd2.ok ? `tx=${xlmWd2.txLink}` : xlmWd2.err
    );
    await waitIdle(page);

    // Transfer invalid address check
    await page.click('[role="tab"]:has-text("Transfer")');
    await page.waitForTimeout(300);
    await page.locator('input[aria-label="Shares amount in vXLM"]').fill("0.1");
    await page.locator("#vusdc-transfer-to").fill("G123");
    await page.click('button:has-text("Transfer vXLM")');
    await page.waitForFunction(
      () => document.body.innerText.includes("Enter a valid 56-character Stellar address"),
      undefined,
      { timeout: 5000 }
    );
    record(
      "Transfer tab blocks invalid Stellar address cleanly",
      true,
      "inline validation shown for G123"
    );

    // Transfer ALL (Max vXLM -> kp2)
    await page.locator("#vusdc-transfer-to").fill(publicKey2);
    await page.click('button:has-text("Max")');
    await page.waitForTimeout(200);
    await page.click('button:has-text("Transfer vXLM")');
    const xlmTrfAll = await waitTxResult(page, "Transfer confirmed", "Transfer failed");
    const kp1VxlmAfterTrfAll = await readContractBalance(VAULT_ROUTERS.xlm, publicKey);
    record(
      "vXLM Transfer ALL (Max -> kp2) leaves 0 dust shares",
      xlmTrfAll.ok && kp1VxlmAfterTrfAll === 0n,
      `kp1_vXLM=${kp1VxlmAfterTrfAll.toString()}, tx=${xlmTrfAll.txLink}`
    );
    await waitIdle(page);

    // Depo 5 XLM -> WD ALL (Max in assets mode)
    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(300);
    await page.locator('input[aria-label="Amount in XLM"]').fill("5");
    await page.click('button:has-text("Deposit XLM")');
    await waitTxResult(page, "Deposit confirmed", "Transaction failed");
    await waitIdle(page);

    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(300);
    await page.click('button:has-text("Max")');
    await page.waitForTimeout(300);
    await page.locator('button:has-text("Withdraw Exact XLM"), button:has-text("Withdraw XLM")').first().click();
    const xlmWdAllAssets = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    const kp1VxlmAfterWdAssets = await readContractBalance(VAULT_ROUTERS.xlm, publicKey);
    record(
      "vXLM Withdraw ALL (Max assets mode) leaves 0 dust shares",
      xlmWdAllAssets.ok && kp1VxlmAfterWdAssets === 0n,
      `kp1_vXLM=${kp1VxlmAfterWdAssets.toString()}, tx=${xlmWdAllAssets.txLink}`
    );
    await waitIdle(page);

    // Depo 3 XLM -> WD ALL (Max in shares mode)
    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(300);
    await page.locator('input[aria-label="Amount in XLM"]').fill("3");
    await page.click('button:has-text("Deposit XLM")');
    await waitTxResult(page, "Deposit confirmed", "Transaction failed");
    await waitIdle(page);

    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(300);
    await page.locator('button:has-text("vXLM")').last().click();
    await page.waitForTimeout(200);
    await page.click('button:has-text("Max")');
    await page.waitForTimeout(300);
    await page.locator('button:has-text("Withdraw XLM")').first().click();
    const xlmWdAllShares = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    const kp1VxlmAfterWdShares = await readContractBalance(VAULT_ROUTERS.xlm, publicKey);
    record(
      "vXLM Withdraw ALL (Max shares mode) leaves 0 dust shares",
      xlmWdAllShares.ok && kp1VxlmAfterWdShares === 0n,
      `kp1_vXLM=${kp1VxlmAfterWdShares.toString()}, tx=${xlmWdAllShares.txLink}`
    );
    await waitIdle(page);

    // ------------------------------------------------------------------
    // 4. Switch wallet -> kp2 (15 XLM): Auto-detect + Deposit ALL (Max) + WD ALL (Max)
    // ------------------------------------------------------------------
    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(300);
    const short2 = `${publicKey2.slice(0, 6)}...${publicKey2.slice(-6)}`;
    await page.evaluate((nextAddr) => {
      window.__e2eWallet.publicKey = nextAddr;
      window.dispatchEvent(new Event("focus"));
    }, publicKey2);
    await page.waitForFunction(
      (expectedShort) =>
        (document.querySelector("header")?.innerText || "").includes(expectedShort) &&
        document.body.innerText.includes("15.00 XLM"),
      short2,
      { timeout: 15000 }
    );
    record(
      "Auto-detects wallet address change from extension",
      true,
      `updatedHeaderTo=${short2}`
    );

    await page.click('button:has-text("Max")');
    await page.waitForTimeout(200);
    const kp2MaxInput = await page.locator('input[aria-label="Amount in XLM"]').inputValue();
    await page.click('button:has-text("Deposit XLM")');
    const kp2DepoAll = await waitTxResult(page, "Deposit confirmed", "Transaction failed");
    record(
      "kp2 vXLM Deposit ALL (Max with 2 XLM gas reserve) confirmed",
      kp2DepoAll.ok && Number(kp2MaxInput) === 13,
      kp2DepoAll.ok ? `maxInput=${kp2MaxInput}, tx=${kp2DepoAll.txLink}` : `maxInput=${kp2MaxInput}, err=${kp2DepoAll.err}`
    );
    await waitIdle(page);

    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(300);
    await page.click('button:has-text("Max")');
    await page.waitForTimeout(300);
    await page.locator('button:has-text("Withdraw Exact XLM"), button:has-text("Withdraw XLM")').first().click();
    const kp2WdAll = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    const kp2VxlmAfterAll = await readContractBalance(VAULT_ROUTERS.xlm, publicKey2);
    record(
      "kp2 vXLM Withdraw ALL (Max) leaves 0 dust shares",
      kp2WdAll.ok && kp2VxlmAfterAll === 0n,
      kp2WdAll.ok ? `kp2_vXLM=${kp2VxlmAfterAll.toString()}, tx=${kp2WdAll.txLink}` : `kp2_vXLM=${kp2VxlmAfterAll.toString()}, err=${kp2WdAll.err}`
    );
    await waitIdle(page);

    // Switch back to kp1
    await page.evaluate((nextAddr) => {
      window.__e2eWallet.publicKey = nextAddr;
      window.dispatchEvent(new Event("focus"));
    }, publicKey);
    await page.waitForFunction(
      (expectedShort) =>
        (document.querySelector("header")?.innerText || "").includes(expectedShort),
      short1,
      { timeout: 15000 }
    );

    // ------------------------------------------------------------------
    // 5. Cross-Vault Zero-Bleed + vUSDC Full Lifecycle (Zap, Transfer, WD#1/#2, Direct Depo ALL, WD ALL, Zap USDC->vXLM)
    // ------------------------------------------------------------------
    await page.click('button:has-text("vEUR")');
    await page.waitForFunction(() => window.location.pathname.includes("/vaults/eur"), undefined, { timeout: 10000 });
    const eurBleed = await page.evaluate(() => {
      const txt = document.body.innerText;
      return txt.includes("Balance: €9,") || txt.includes("Your Position\n€10.");
    });
    record("Cross-vault switch vXLM -> vEUR has zero balance/position bleed", !eurBleed, `bleed=${eurBleed}`);

    await page.click('button:has-text("vUSDC")');
    await page.waitForFunction(() => window.location.pathname.includes("/vaults/usdc"), undefined, { timeout: 15000 });
    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(600);

    // Zap-In 230 XLM -> vUSDC (Direct Pool 1-TX) -> gives ~101 USDC
    await page.click('[aria-label="Pay with asset"]');
    await page.waitForSelector('[role="listbox"]', { timeout: 5000 });
    await page.click('[role="option"]:has-text("XLM")');
    await page.locator('input[aria-label="Amount in XLM"]').fill("230");
    await page.waitForSelector('button:has-text("Compare")', { timeout: 20000 });
    await page.click('button:has-text("Compare")');
    await page.waitForSelector('button:has-text("Direct Pool")', { timeout: 10000 });
    await page.click('button:has-text("Direct Pool")');
    await page.waitForSelector('button:has-text("Swap & Deposit"):not([disabled])', { timeout: 15000 });
    await page.click('button:has-text("Swap & Deposit")');
    const usdcZap = await waitTxResult(page, "Swap & Deposit confirmed", "Swap & Deposit failed");
    record(
      "Cross-Asset Zap-In (300 XLM -> vUSDC 1-TX) confirmed",
      usdcZap.ok,
      usdcZap.ok ? `tx=${usdcZap.txLink}` : usdcZap.err
    );
    await waitIdle(page);

    // Transfer dikit (0.5 vUSDC -> kp2)
    await page.click('[role="tab"]:has-text("Transfer")');
    await page.waitForTimeout(300);
    await page.locator('input[aria-label="Shares amount in vUSDC"]').fill("0.5");
    await page.locator("#vusdc-transfer-to").fill(publicKey2);
    await page.click('button:has-text("Transfer vUSDC")');
    const usdcTrf = await waitTxResult(page, "Transfer confirmed", "Transfer failed");
    record(
      "vUSDC Transfer dikit (0.5 vUSDC -> kp2) confirmed",
      usdcTrf.ok,
      usdcTrf.ok ? `tx=${usdcTrf.txLink}` : usdcTrf.err
    );
    await waitIdle(page);

    // WD dikit #1 (0.5 USDC, auto-trustline)
    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(300);
    await page.locator("button").filter({ hasText: /^USDC$/ }).first().click();
    await page.waitForTimeout(200);
    await page.locator('input[aria-label="Amount in USDC"]').fill("0.5");
    await page.waitForTimeout(300);
    await page.locator('button:has-text("Withdraw Exact USDC"), button:has-text("Withdraw USDC")').first().click();
    const usdcWd1 = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    record(
      "vUSDC WD dikit #1 (0.5 USDC, auto-trustline) confirmed",
      usdcWd1.ok,
      usdcWd1.ok ? `tx=${usdcWd1.txLink}` : usdcWd1.err
    );
    await waitIdle(page);

    // Direct Depo dikit (0.1 USDC -> vUSDC)
    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(300);
    await page.click('[aria-label="Pay with asset"]');
    await page.waitForSelector('[role="listbox"]', { timeout: 5000 });
    await page.click('[role="option"]:has-text("USDC")');
    await page.locator('input[aria-label="Amount in USDC"]').fill("0.1");
    await page.click('button:has-text("Deposit USDC")');
    const usdcDepoSmall = await waitTxResult(page, "Deposit confirmed", "Transaction failed");
    record(
      "vUSDC Direct Depo dikit (0.1 USDC -> vUSDC) confirmed",
      usdcDepoSmall.ok,
      usdcDepoSmall.ok ? `tx=${usdcDepoSmall.txLink}` : usdcDepoSmall.err
    );
    await waitIdle(page);

    // Direct Depo ALL (Max USDC -> vUSDC)
    await page.click('button:has-text("Max")');
    await page.waitForTimeout(200);
    await page.click('button:has-text("Deposit USDC")');
    const usdcDepoAll = await waitTxResult(page, "Deposit confirmed", "Transaction failed");
    const kp1UsdcAfterDepoAll = await readContractBalance(VAULT_ASSETS.usdc, publicKey);
    record(
      "vUSDC Direct Depo ALL (Max USDC -> vUSDC) leaves 0 USDC in wallet",
      usdcDepoAll.ok && kp1UsdcAfterDepoAll === 0n,
      `wallet_USDC=${kp1UsdcAfterDepoAll.toString()}, tx=${usdcDepoAll.txLink}`
    );
    await waitIdle(page);

    // WD #2 (1 USDC) + WD ALL (Max vUSDC -> USDC)
    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(300);
    await page.locator('input[aria-label="Amount in USDC"]').fill("1");
    await page.waitForTimeout(300);
    await page.locator('button:has-text("Withdraw Exact USDC"), button:has-text("Withdraw USDC")').first().click();
    const usdcWd2 = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    record(
      "vUSDC WD #2 (1 USDC) confirmed",
      usdcWd2.ok,
      usdcWd2.ok ? `tx=${usdcWd2.txLink}` : usdcWd2.err
    );
    await waitIdle(page);

    await page.click('button:has-text("Max")');
    await page.waitForTimeout(300);
    await page.locator('button:has-text("Withdraw Exact USDC"), button:has-text("Withdraw USDC")').first().click();
    const usdcWdAll = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    const kp1VusdcAfterAll = await readContractBalance(VAULT_ROUTERS.usdc, publicKey);
    record(
      "vUSDC WD ALL (Max) leaves 0 dust shares",
      usdcWdAll.ok && kp1VusdcAfterAll === 0n,
      `kp1_vUSDC=${kp1VusdcAfterAll.toString()}, tx=${usdcWdAll.txLink}`
    );
    await waitIdle(page);

    // Cross-asset Zap-In: ~100 USDC (Max ALL, auto-selected Best Route via preflight) -> vXLM!
    await page.click('button:has-text("vXLM")');
    await page.waitForFunction(() => window.location.pathname.includes("/vaults/xlm"), undefined, { timeout: 15000 });
    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(600);
    await page.click('[aria-label="Pay with asset"]');
    await page.waitForSelector('[role="listbox"]', { timeout: 5000 });
    await page.click('[role="option"]:has-text("USDC")');
    await page.waitForSelector('button:has-text("Max"):not([disabled])', { timeout: 10000 });
    await page.click('button:has-text("Max")');
    await page.waitForTimeout(450);
    await page.waitForSelector("text=/1-TX atomic|2-TX/", { timeout: 25000 });
    await page.waitForTimeout(300);
    const impactCheckboxUsdc = page.locator('text="I accept the price impact on this route"');
    if (await impactCheckboxUsdc.isVisible().catch(() => false)) {
      await impactCheckboxUsdc.click();
    }
    await page.waitForSelector('button:has-text("Swap & Deposit"):not([disabled])', { timeout: 25000 });
    await page.click('button:has-text("Swap & Deposit")');
    const usdcToXlmZap = await waitTxResult(page, "Swap & Deposit confirmed", "Swap & Deposit failed");
    const kp1UsdcAfterZapAll = await readContractBalance(VAULT_ASSETS.usdc, publicKey);
    record(
      "Cross-Asset Zap-In (~100 USDC Max ALL -> vXLM auto Best Route) confirmed",
      usdcToXlmZap.ok && kp1UsdcAfterZapAll === 0n,
      usdcToXlmZap.ok ? `wallet_USDC=${kp1UsdcAfterZapAll.toString()}, tx=${usdcToXlmZap.txLink}` : `wallet_USDC=${kp1UsdcAfterZapAll.toString()}, err=${usdcToXlmZap.err}`
    );
    await waitIdle(page);

    // ------------------------------------------------------------------
    // 6. vEUR Full Lifecycle (Zap 25 XLM -> vEUR, Transfer 0.0005, WD 0.0005, Depo Max, WD Max, Zap Max EUR -> vUSDC)
    // ------------------------------------------------------------------
    await page.click('button:has-text("vEUR")');
    await page.waitForFunction(() => window.location.pathname.includes("/vaults/eur"), undefined, { timeout: 15000 });
    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(600);

    await page.click('[aria-label="Pay with asset"]');
    await page.waitForSelector('[role="listbox"]', { timeout: 5000 });
    await page.click('[role="option"]:has-text("XLM")');
    await page.locator('input[aria-label="Amount in XLM"]').fill("25");
    await page.waitForTimeout(450);
    await page.waitForSelector("text=/1-TX atomic|2-TX/", { timeout: 25000 });
    await page.waitForTimeout(300);
    const impactCheckboxEur = page.locator('text="I accept the price impact on this route"');
    if (await impactCheckboxEur.isVisible().catch(() => false)) {
      await impactCheckboxEur.click();
    }
    await page.waitForSelector('button:has-text("Swap & Deposit"):not([disabled])', { timeout: 20000 });
    await page.click('button:has-text("Swap & Deposit")');
    const eurZap = await waitTxResult(page, "Swap & Deposit confirmed", "Swap & Deposit failed");
    record(
      "Cross-Asset Zap-In (25 XLM -> vEUR 1-TX) confirmed",
      eurZap.ok,
      eurZap.ok ? `tx=${eurZap.txLink}` : eurZap.err
    );
    await waitIdle(page);

    // Transfer dikit (0.0005 vEUR -> kp2)
    await page.click('[role="tab"]:has-text("Transfer")');
    await page.waitForTimeout(300);
    await page.locator('input[aria-label="Shares amount in vEUR"]').fill("0.0005");
    await page.locator("#vusdc-transfer-to").fill(publicKey2);
    await page.click('button:has-text("Transfer vEUR")');
    const eurTrf = await waitTxResult(page, "Transfer confirmed", "Transfer failed");
    record(
      "vEUR Transfer dikit (0.0005 vEUR -> kp2) confirmed",
      eurTrf.ok,
      eurTrf.ok ? `tx=${eurTrf.txLink}` : eurTrf.err
    );
    await waitIdle(page);

    // WD dikit #1 (0.0005 EUR, auto-trustline)
    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(300);
    await page.locator('input[aria-label="Amount in EUR"]').fill("0.0005");
    await page.waitForTimeout(300);
    await page.locator('button:has-text("Withdraw Exact EUR"), button:has-text("Withdraw EUR")').first().click();
    const eurWd1 = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    record(
      "vEUR WD dikit #1 (0.0005 EUR, auto-trustline) confirmed",
      eurWd1.ok,
      eurWd1.ok ? `tx=${eurWd1.txLink}` : eurWd1.err
    );
    await waitIdle(page);

    // Direct Depo ALL (Max EUR -> vEUR)
    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(300);
    await page.click('[aria-label="Pay with asset"]');
    await page.waitForSelector('[role="listbox"]', { timeout: 5000 });
    await page.click('[role="option"]:has-text("EUR")');
    await page.waitForFunction(() => /Balance:\s*€0\.0005/.test(document.body.innerText), { timeout: 10000 }).catch(() => {});
    await page.click('button:has-text("Max")');
    await page.waitForTimeout(250);
    await page.click('button:has-text("Deposit EUR")');
    const eurDepoAll = await waitTxResult(page, "Deposit confirmed", "Transaction failed");
    const kp1EurAfterDepoAll = await readContractBalance(VAULT_ASSETS.eur, publicKey);
    record(
      "vEUR Direct Depo ALL (Max EUR -> vEUR) leaves 0 EURC in wallet",
      eurDepoAll.ok && kp1EurAfterDepoAll === 0n,
      eurDepoAll.ok ? `wallet_EUR=${kp1EurAfterDepoAll.toString()}, tx=${eurDepoAll.txLink}` : `wallet_EUR=${kp1EurAfterDepoAll.toString()}, err=${eurDepoAll.err}`
    );
    await waitIdle(page);

    // WD ALL (Max vEUR -> EUR)
    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(300);
    await page.click('button:has-text("Max")');
    await page.waitForTimeout(300);
    await page.locator('button:has-text("Withdraw Exact EUR"), button:has-text("Withdraw EUR")').first().click();
    const eurWdAll = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    const kp1VeurAfterAll = await readContractBalance(VAULT_ROUTERS.eur, publicKey);
    record(
      "vEUR WD ALL (Max) leaves 0 dust shares",
      eurWdAll.ok && kp1VeurAfterAll === 0n,
      `kp1_vEUR=${kp1VeurAfterAll.toString()}, tx=${eurWdAll.txLink}`
    );
    await waitIdle(page);

    // Cross-asset Zap-In: EUR (Max ALL) -> vUSDC!
    await page.click('button:has-text("vUSDC")');
    await page.waitForFunction(() => window.location.pathname.includes("/vaults/usdc"), undefined, { timeout: 15000 });
    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(600);
    await page.click('[aria-label="Pay with asset"]');
    await page.waitForSelector('[role="listbox"]', { timeout: 5000 });
    await page.click('[role="option"]:has-text("EUR")');
    await page.waitForTimeout(400);
    await page.click('button:has-text("Max")');
    await page.waitForSelector("text=/1-TX atomic|2-TX/", { timeout: 25000 });
    await page.waitForTimeout(300);
    const impactCheckbox = page.locator('text="I accept the price impact on this route"');
    if (await impactCheckbox.isVisible().catch(() => false)) {
      await impactCheckbox.click();
    }
    await page.waitForSelector('button:has-text("Swap & Deposit"):not([disabled])', { timeout: 20000 });
    await page.click('button:has-text("Swap & Deposit")');
    const eurToUsdcZap = await waitTxResult(page, "Swap & Deposit confirmed", "Swap & Deposit failed");
    const kp1EurAfterZapAll = await readContractBalance(VAULT_ASSETS.eur, publicKey);
    record(
      "Cross-Asset Zap-In (Max ALL EUR -> vUSDC) confirmed",
      eurToUsdcZap.ok && kp1EurAfterZapAll === 0n,
      `wallet_EUR=${kp1EurAfterZapAll.toString()}, tx=${eurToUsdcZap.txLink}`
    );
    await waitIdle(page);

    // ------------------------------------------------------------------
    // 7. Network Mismatch & Recovery + Zero Console/Page Errors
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
    record("Auto-detects Main Net mismatch and disables signing", true, "alert active");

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
    record("Auto-clears network mismatch when wallet returns to Test Net", true, "alert cleared");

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
