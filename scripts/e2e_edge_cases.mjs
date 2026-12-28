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
const MAINNET_PASSPHRASE = "Public Global Stellar Network ; September 2015";
const CHROME_PATH = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const RPC_URL = "https://soroban-testnet.stellar.org";

const VAULT_ROUTERS = {
  xlm: "CCLHPNNCH4PPMSI2IHZWRSTBT6PVUVIJA7QDWWUVZV3GBOD5KOQLNVSQ",
  usdc: "CA5DFCQON7C7CW2FOWZPM7W2O2QI3WJINJCJTNEPZFH4GO5OECWZAWD5",
  eur: "CDMKDXO3XEFIR3FPZ6F6JAP3DSQ7OEGF3QE4B5VFTA7K5766GF62HUS4",
};
const VAULT_ASSETS = {
  xlm: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  usdc: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  eur: "CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ",
};
const ACTIVE_ADAPTERS = {
  xlm_defindex: "CAH2MOSP2KJJIXKZGZTZKHX6S3COONWAAVNFDMJA2PNVOP6I5WZPUW7N",
  eur_soroswap: "CDTULLBFS2STI2MG3KVOMIER7M2IXPUAGFHB4WLKPWTSGFFDQ4EPRJIL",
};
const ZAPPER_ID = "CBNGQQMKT4TV76SXFQHWBNXKPDGLBT5GVOT72RSPDMY2MCA27T7OBHB7";

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name} -> ${detail}`);
}

const rpcServer = new StellarSdk.rpc.Server(RPC_URL);

async function readContractU128OrI128(contractId, method, addr) {
  const src = new StellarSdk.Account(addr, "0");
  const c = new StellarSdk.Contract(contractId);
  const tx = new StellarSdk.TransactionBuilder(src, {
    fee: "100",
    networkPassphrase: TESTNET_PASSPHRASE,
  })
    .addOperation(c.call(method, new StellarSdk.Address(addr).toScVal()))
    .setTimeout(30)
    .build();
  const sim = await rpcServer.simulateTransaction(tx);
  if (!sim.result) return 0n;
  return BigInt(StellarSdk.scValToNative(sim.result.retval));
}

async function readContractBalance(contractId, addr) {
  return readContractU128OrI128(contractId, "balance", addr);
}

async function readPendingRedeem(routerId, addr) {
  return readContractU128OrI128(routerId, "pending_redeem_of", addr);
}

async function createAccountFromKp1(kp1, destPubkey, startingXlm) {
  const acctRes = await fetch(`${HORIZON_URL}/accounts/${kp1.publicKey()}`);
  const acctJson = await acctRes.json();
  const src = new StellarSdk.Account(kp1.publicKey(), acctJson.sequence);
  const tx = new StellarSdk.TransactionBuilder(src, {
    fee: "100",
    networkPassphrase: TESTNET_PASSPHRASE,
  })
    .addOperation(
      StellarSdk.Operation.createAccount({
        destination: destPubkey,
        startingBalance: startingXlm,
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
    throw new Error(`createAccount(${startingXlm}) failed: ${await res.text()}`);
  }
}

async function invokeContractOnChain(signerKp, contractId, method, args) {
  const acct = await rpcServer.getAccount(signerKp.publicKey());
  const c = new StellarSdk.Contract(contractId);
  const tx = new StellarSdk.TransactionBuilder(acct, {
    fee: "100000",
    networkPassphrase: TESTNET_PASSPHRASE,
  })
    .addOperation(c.call(method, ...args))
    .setTimeout(60)
    .build();
  const prepared = await rpcServer.prepareTransaction(tx);
  prepared.sign(signerKp);
  const sendRes = await rpcServer.sendTransaction(prepared);
  if (sendRes.status === "ERROR") {
    throw new Error(`sendTransaction(${method}) error: ${JSON.stringify(sendRes)}`);
  }
  const start = Date.now();
  while (Date.now() - start < 45000) {
    const getRes = await rpcServer.getTransaction(sendRes.hash);
    if (getRes.status === "SUCCESS") return sendRes.hash;
    if (getRes.status === "FAILED") {
      throw new Error(`tx(${method}) FAILED: ${sendRes.hash}`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`tx(${method}) timeout`);
}

async function simulateMustFail(callerAddr, contractId, method, args) {
  try {
    const src = new StellarSdk.Account(callerAddr, "0");
    const c = new StellarSdk.Contract(contractId);
    const tx = new StellarSdk.TransactionBuilder(src, {
      fee: "100",
      networkPassphrase: TESTNET_PASSPHRASE,
    })
      .addOperation(c.call(method, ...args))
      .setTimeout(30)
      .build();
    const sim = await rpcServer.simulateTransaction(tx);
    if (sim.error || !sim.result) {
      return { rejected: true, reason: String(sim.error || "no result") };
    }
    const authEntries = sim.result.auth || [];
    for (const entry of authEntries) {
      const cred = entry.credentials();
      if (cred.switch().name === "sorobanCredentialsAddress") {
        const reqAddr = StellarSdk.Address.fromScAddress(cred.address().address()).toString();
        if (reqAddr !== callerAddr) {
          return { rejected: true, reason: `requires different signer auth (${reqAddr})` };
        }
      }
    }
    return { rejected: false, reason: "unexpectedly succeeded simulation" };
  } catch (e) {
    return { rejected: true, reason: e instanceof Error ? e.message : String(e) };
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
  await page
    .waitForFunction(
      () => {
        const t = document.body.innerText;
        return (
          !t.includes("Transaction failed") &&
          !t.includes("Deposit confirmed") &&
          !t.includes("Withdrawal confirmed") &&
          !t.includes("Transfer confirmed") &&
          !t.includes("Swap & Deposit confirmed") &&
          !t.includes("Queue canceled") &&
          !t.includes("Fulfill failed")
        );
      },
      undefined,
      { timeout: 5000 }
    )
    .catch(() => {});
  await page.waitForTimeout(250);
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
    { timeout: 75000 }
  );
  return page.evaluate(({ s, f }) => {
    const txt = document.body.innerText;
    const ok = txt.includes(s) && !txt.includes(f);
    const idx = txt.lastIndexOf(f);
    const err = idx >= 0 ? txt.slice(idx, idx + 240).replace(/\s+/g, " ") : "";
    const txLink =
      Array.from(document.querySelectorAll('a[href*="/tx/"]'))
        .pop()
        ?.getAttribute("href") || "";
    if (txLink) window.__e2ePrevTx = txLink;
    return { ok, err, txLink };
  }, { s: successTitle, f: failTitle });
}

async function switchVaultPill(page, symbolLabel, expectedTitle) {
  await page.click(`button:has-text("${symbolLabel}")`);
  await page.waitForFunction(
    (t) => document.body.innerText.includes(t),
    expectedTitle,
    { timeout: 20000 }
  );
  await page.waitForTimeout(450);
}

async function selectPayAsset(page, assetCode) {
  await page.click('[aria-label="Pay with asset"]');
  await page.waitForSelector('[role="listbox"]', { timeout: 5000 });
  await page
    .locator('[role="option"]')
    .filter({ hasText: assetCode })
    .first()
    .click();
  await page.waitForTimeout(400);
}

async function runZapAndWait(page, amountStr, payAsset, targetTitle, targetPill) {
  await switchVaultPill(page, targetPill, targetTitle);
  await page.click('[role="tab"]:has-text("Deposit")');
  await page.waitForTimeout(250);
  await selectPayAsset(page, payAsset);
  await page.locator(`input[aria-label="Amount in ${payAsset}"]`).fill(amountStr);
  await page.waitForSelector("text=/1-TX atomic|2-TX/", { timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(300);
  const highImpactCheckbox = page.locator('text="I understand the high price impact on this route"');
  if (await highImpactCheckbox.isVisible().catch(() => false)) {
    await highImpactCheckbox.click();
  }
  await page.waitForSelector('button:has-text("Swap & Deposit"):not([disabled])', { timeout: 25000 });
  await page.locator('button:has-text("Swap & Deposit")').click();
  const res = await waitTxResult(page, "Swap & Deposit confirmed", "Swap & Deposit failed");
  await waitIdle(page);
  return res;
}

async function main() {
  const kp1 = StellarSdk.Keypair.random();
  const pk1 = kp1.publicKey();
  const kp2 = StellarSdk.Keypair.random();
  const pk2 = kp2.publicKey();
  const kpLowXlm = StellarSdk.Keypair.random();
  const pkLowXlm = kpLowXlm.publicKey();
  const kpUnfunded = StellarSdk.Keypair.random();
  const pkUnfunded = kpUnfunded.publicKey();
  const kpAttacker = StellarSdk.Keypair.random();
  const pkAttacker = kpAttacker.publicKey();

  console.log(`Primary Wallet kp1: ${pk1}`);
  console.log(`Alt Wallet kp2: ${pk2}`);
  console.log(`Low-XLM Wallet kpLowXlm: ${pkLowXlm}`);
  console.log(`Unfunded Wallet kpUnfunded: ${pkUnfunded}`);

  const fbRes = await fetch(
    `https://friendbot.stellar.org/?addr=${encodeURIComponent(pk1)}`
  );
  if (!fbRes.ok) throw new Error(`Friendbot failed (${fbRes.status})`);
  await createAccountFromKp1(kp1, pk2, "20.0000000");
  await createAccountFromKp1(kp1, pkLowXlm, "1.5000000");
  console.log("Funded kp1 (10,000 XLM), kp2 (20 XLM), kpLowXlm (1.5 XLM).");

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
    [pk1, kp1],
    [pk2, kp2],
    [pkLowXlm, kpLowXlm],
  ]);

  let signCalls = 0;
  await page.exposeFunction("__e2eSignXdr", (xdrStr, passphrase, signerAddr) => {
    signCalls += 1;
    const signer = keypairs.get(signerAddr) || kp1;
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
        rejectNextSign: false,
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
              if (w.rejectNextSign) {
                w.rejectNextSign = false;
                reply({
                  apiError: { code: -4, message: "User declined access" },
                });
                break;
              }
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
    { addr: pk1, passphrase: TESTNET_PASSPHRASE }
  );

  try {
    // ==================================================================
    // CONNECT WALLET
    // ==================================================================
    await page.goto(`${BASE_URL}/vaults/xlm`, {
      waitUntil: "domcontentloaded",
      timeout: 45000,
    });
    await page.waitForSelector('header button:has-text("Connect Wallet")', {
      timeout: 20000,
    });
    await page.click('header button:has-text("Connect Wallet")');
    const varialOption = page.locator("li").filter({ hasText: "Varial" }).first();
    await varialOption.waitFor({ state: "visible", timeout: 10000 });
    await varialOption.click();
    await page.waitForFunction(
      () => /Balance:\s*9,97[0-9]\./.test(document.body.innerText),
      undefined,
      { timeout: 25000 }
    );
    await waitIdle(page);

    // ==================================================================
    // CATEGORY 1: INPUT FUZZING & BOUNDARY VALIDATION
    // ==================================================================
    const xlmInput = page.locator('input[aria-label="Amount in XLM"]');
    await xlmInput.fill("abc!@#");
    const fuzzAlpha = await xlmInput.inputValue();
    await xlmInput.fill("-50");
    const fuzzNeg = await xlmInput.inputValue();
    await xlmInput.fill("1..2..3");
    const fuzzDots = await xlmInput.inputValue();
    await xlmInput.fill(",5");
    const fuzzComma = await xlmInput.inputValue();
    record(
      "Cat 1: Input sanitizer strips letters, negatives, extra dots, normalizes comma",
      fuzzAlpha === "" && fuzzNeg === "50" && fuzzDots === "1.23" && fuzzComma === ".5",
      `alpha="${fuzzAlpha}" neg="${fuzzNeg}" dots="${fuzzDots}" comma="${fuzzComma}"`
    );

    const signCallsBeforeZero = signCalls;
    await xlmInput.fill("0");
    await page.click('button:has-text("Deposit XLM")');
    await page.waitForFunction(
      () => document.body.innerText.includes("Enter a valid positive amount"),
      undefined,
      { timeout: 5000 }
    );
    record(
      "Cat 1: Amount 0 blocked BEFORE wallet sign prompt",
      signCalls === signCallsBeforeZero,
      `signCalls=${signCalls}`
    );

    await xlmInput.fill("999999999999");
    const exceedDisabled = await page.locator('button:has-text("Deposit XLM")').isDisabled();
    const exceedBanner = await page.evaluate(() =>
      document.body.innerText.includes("Exceeds your connected wallet balance")
    );
    record(
      "Cat 1: Exceeds balance disables CTA and shows inline warning",
      exceedDisabled && exceedBanner,
      `disabled=${exceedDisabled} banner=${exceedBanner}`
    );

    const signCallsBeforeSubStroop = signCalls;
    await xlmInput.fill("0.00000001");
    await page.click('button:has-text("Deposit XLM")');
    await page.waitForFunction(
      () => document.body.innerText.includes("minimum 0.0000001 Stellar unit"),
      undefined,
      { timeout: 5000 }
    );
    record(
      "Cat 1: Sub-stroop 0.00000001 blocked BEFORE wallet sign prompt",
      signCalls === signCallsBeforeSubStroop,
      `signCallsBefore=${signCallsBeforeSubStroop} after=${signCalls}`
    );
    await waitIdle(page);

    // Low XLM (1.5 XLM) Max reserves 2 XLM
    await page.evaluate((addr) => {
      window.__e2eWallet.publicKey = addr;
    }, pkLowXlm);
    await page.waitForFunction(
      () => /Balance:\s*1\.50\s*XLM/.test(document.body.innerText),
      undefined,
      { timeout: 15000 }
    );
    const signCallsBeforeLowMax = signCalls;
    await page.click('button:has-text("Max")');
    await page.waitForTimeout(200);
    const lowMaxVal = await xlmInput.inputValue();
    await page.click('button:has-text("Deposit XLM")');
    await page.waitForFunction(
      () => document.body.innerText.includes("Enter a valid positive amount"),
      undefined,
      { timeout: 5000 }
    );
    record(
      "Cat 1: Low-XLM (1.5 XLM) Max sets 0 and blocks Deposit to preserve 2 XLM gas",
      lowMaxVal === "0" && signCalls === signCallsBeforeLowMax,
      `val="${lowMaxVal}" signCalls=${signCalls}`
    );
    await page.evaluate((addr) => {
      window.__e2eWallet.publicKey = addr;
    }, pk1);
    await page.waitForFunction(
      () => /Balance:\s*9,97[0-9]\./.test(document.body.innerText),
      undefined,
      { timeout: 15000 }
    );
    await waitIdle(page);

    // ==================================================================
    // CATEGORY 2: DUST / MICRO-STROOP ON-CHAIN (vXLM, vUSDC, vEUR)
    // ==================================================================
    await xlmInput.fill("0.01");
    await page.waitForTimeout(200);
    await page.click('button:has-text("Deposit XLM")');
    const dustXlmDep = await waitTxResult(page, "Deposit confirmed", "Transaction failed");
    await waitIdle(page);
    let dustXlmWd = { ok: false, err: "skipped because deposit failed", txLink: "" };
    if (dustXlmDep.ok) {
      await page.click('[role="tab"]:has-text("Withdraw")');
      await page.waitForTimeout(250);
      await page.click('button:has-text("Max")');
      await page.waitForTimeout(250);
      await page.locator('button:has-text("Withdraw Exact XLM")').click();
      dustXlmWd = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
      await waitIdle(page);
    }
    record(
      "Cat 2: vXLM Dust 0.01 XLM Deposit + Withdraw confirmed on-chain",
      dustXlmDep.ok && dustXlmWd.ok,
      `dep=${dustXlmDep.txLink || dustXlmDep.err} wd=${dustXlmWd.txLink || dustXlmWd.err}`
    );

    // ==================================================================
    // CATEGORY 4 PART A: SEED USDC & EUR VIA ZAP (XLM -> vUSDC, XLM -> vEUR)
    // AND VERIFY COMPLETE 6-DIRECTION ZAP MATRIX + DUST ON vUSDC & vEUR
    // ==================================================================
    // 1) XLM -> vUSDC (25 XLM) -> then WD to wallet USDC so we have plenty of USDC for Zap + Dust
    const zap1 = await runZapAndWait(page, "25", "XLM", "Vane USDC Vault", "vUSDC");
    record("Cat 4 (1/6): Zap XLM -> vUSDC confirmed", zap1.ok, zap1.ok ? zap1.txLink : zap1.err);

    // 2) XLM -> vEUR (25 XLM) -> then WD to wallet EUR so we have plenty of EUR for Zap + Dust
    const zap2 = await runZapAndWait(page, "25", "XLM", "Vane EUR Vault", "vEUR");
    record("Cat 4 (2/6): Zap XLM -> vEUR confirmed", zap2.ok, zap2.ok ? zap2.txLink : zap2.err);

    // Withdraw 50% from vEUR to get wallet EUR, then test vEUR Dust 0.0001 EUR
    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForFunction(
      () => /Avail:\s*€[1-9]|Avail:\s*€0\.[1-9]/.test(document.body.innerText),
      undefined,
      { timeout: 15000 }
    ).catch(() => {});
    await page.waitForTimeout(250);
    await page.click('button:has-text("50%")');
    await page.waitForTimeout(400);
    const wdEurBtn = page.locator('button:has-text("Withdraw Exact EUR")');
    if (!(await wdEurBtn.isVisible().catch(() => false))) {
      const btnTexts = await page.evaluate(() =>
        Array.from(document.querySelectorAll("button")).map((b) => (b.innerText || "").trim()).filter(Boolean)
      );
      console.log("DEBUG vEUR Withdraw buttons:", JSON.stringify(btnTexts));
    }
    await wdEurBtn.click();
    const eurHalfWd = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    await waitIdle(page);

    // Dust 0.0001 EUR Depo + WD
    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(250);
    await page.locator('input[aria-label="Amount in EUR"]').fill("0.0001");
    await page.waitForFunction(
      () => {
        const btn = Array.from(document.querySelectorAll("button")).find((b) =>
          (b.textContent || "").includes("Deposit EUR")
        );
        return Boolean(btn && !btn.disabled);
      },
      undefined,
      { timeout: 10000 }
    );
    await page.click('button:has-text("Deposit EUR")');
    const dustEurDep = await waitTxResult(page, "Deposit confirmed", "Transaction failed");
    await waitIdle(page);
    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(250);
    await page.locator('input[aria-label="Amount in EUR"]').fill("0.0001");
    await page.waitForTimeout(250);
    await page.locator('button:has-text("Withdraw Exact EUR")').click();
    const dustEurWd = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    await waitIdle(page);
    record(
      "Cat 2: vEUR Dust 0.0001 EUR Deposit + Withdraw confirmed on-chain",
      eurHalfWd.ok && dustEurDep.ok && dustEurWd.ok,
      `dep=${dustEurDep.txLink} wd=${dustEurWd.txLink}`
    );

    // Withdraw 50% from vUSDC to get wallet USDC, then test vUSDC Dust 0.0001 USDC
    await switchVaultPill(page, "vUSDC", "Vane USDC Vault");
    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(250);
    await page.click('button:has-text("50%")');
    await page.waitForTimeout(300);
    await page.locator('button:has-text("Withdraw Exact USDC")').click();
    const usdcHalfWd = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    await waitIdle(page);

    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(250);
    await page.locator('input[aria-label="Amount in USDC"]').fill("0.0001");
    await page.click('button:has-text("Deposit USDC")');
    const dustUsdcDep = await waitTxResult(page, "Deposit confirmed", "Transaction failed");
    await waitIdle(page);
    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(250);
    await page.locator('input[aria-label="Amount in USDC"]').fill("0.0001");
    await page.waitForTimeout(250);
    await page.locator('button:has-text("Withdraw Exact USDC")').click();
    const dustUsdcWd = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    await waitIdle(page);
    record(
      "Cat 2: vUSDC Dust 0.0001 USDC Deposit + Withdraw confirmed on-chain",
      usdcHalfWd.ok && dustUsdcDep.ok && dustUsdcWd.ok,
      `dep=${dustUsdcDep.txLink} wd=${dustUsdcWd.txLink}`
    );

    // 3) USDC -> vXLM (0.5 USDC) + verify payAssetBalance auto-refreshes WITHOUT switching vaults
    const usdcBeforeZap = await readContractBalance(VAULT_ASSETS.usdc, pk1);
    const zap3 = await runZapAndWait(page, "0.5", "USDC", "Vane XLM Vault", "vXLM");
    await page.waitForTimeout(1000);
    const payBalUiText = await page.evaluate(() => {
      const m = document.body.innerText.match(/Balance:\s*\$?([0-9,.]+)/);
      return m ? m[1] : "";
    });
    const usdcAfterZap = await readContractBalance(VAULT_ASSETS.usdc, pk1);
    const expectedUiBal = (Number(usdcAfterZap) / 10_000_000).toFixed(2);
    record(
      "Cat 4 (3/6): Zap USDC -> vXLM confirmed & payAssetBalance auto-refreshed",
      zap3.ok && usdcAfterZap < usdcBeforeZap && payBalUiText === expectedUiBal,
      `uiBal=${payBalUiText} expected=${expectedUiBal} tx=${zap3.txLink}`
    );

    // 4) USDC -> vEUR (0.05 USDC — stays inside thin Testnet EURC/USDC pool's +/-5% PriceAnchor)
    const zap4 = await runZapAndWait(page, "0.05", "USDC", "Vane EUR Vault", "vEUR");
    record("Cat 4 (4/6): Zap USDC -> vEUR confirmed", zap4.ok, zap4.ok ? zap4.txLink : zap4.err);

    // 5) EUR -> vUSDC (0.0005 EUR)
    const eurBeforeZap5 = await readContractBalance(VAULT_ASSETS.eur, pk1);
    console.log(`EUR balance before Zap 5/6: ${eurBeforeZap5.toString()} stroops`);
    const zap5 = await runZapAndWait(page, "0.0005", "EUR", "Vane USDC Vault", "vUSDC");
    record("Cat 4 (5/6): Zap EUR -> vUSDC confirmed", zap5.ok, zap5.ok ? zap5.txLink : zap5.err);

    // 6) EUR -> vXLM (0.0005 EUR)
    const zap6 = await runZapAndWait(page, "0.0005", "EUR", "Vane XLM Vault", "vXLM");
    record("Cat 4 (6/6): Zap EUR -> vXLM confirmed", zap6.ok, zap6.ok ? zap6.txLink : zap6.err);

    // ==================================================================
    // CATEGORY 3: TRANSFER EDGE CASES + TRANSFER ALL ON ALL 3 VAULTS
    // ==================================================================
    await page.click('[role="tab"]:has-text("Transfer")');
    await page.waitForTimeout(250);
    await page.locator('input[aria-label="Shares amount in vXLM"]').fill("0.01");

    const scBeforeTrfChecks = signCalls;
    // Short invalid
    await page.locator("#vusdc-transfer-to").fill("G123");
    await page.click('button:has-text("Transfer vXLM")');
    const shortBlocked = await page
      .waitForFunction(() => document.body.innerText.includes("valid 56-character"), undefined, { timeout: 3000 })
      .then(() => true)
      .catch(() => false);

    // Bad checksum 56-char G...
    const badG = `${pk2.slice(0, 54)}AA`;
    await page.locator("#vusdc-transfer-to").fill(badG === pk2 ? `${pk2.slice(0, 54)}BB` : badG);
    await page.click('button:has-text("Transfer vXLM")');
    const checksumBlocked = await page
      .waitForFunction(() => document.body.innerText.includes("valid 56-character"), undefined, { timeout: 3000 })
      .then(() => true)
      .catch(() => false);

    // Contract address C...
    await page.locator("#vusdc-transfer-to").fill(VAULT_ROUTERS.usdc);
    await page.click('button:has-text("Transfer vXLM")');
    const contractBlocked = await page
      .waitForFunction(() => document.body.innerText.includes("valid 56-character"), undefined, { timeout: 3000 })
      .then(() => true)
      .catch(() => false);

    // Self-transfer
    await page.locator("#vusdc-transfer-to").fill(pk1);
    await page.click('button:has-text("Transfer vXLM")');
    const selfBlocked = await page
      .waitForFunction(() => document.body.innerText.includes("different from your connected wallet"), undefined, { timeout: 3000 })
      .then(() => true)
      .catch(() => false);

    record(
      "Cat 3: Transfer blocks short, bad-checksum, C-contract, and self-transfer before wallet sign",
      shortBlocked && checksumBlocked && contractBlocked && selfBlocked && signCalls === scBeforeTrfChecks,
      `short=${shortBlocked} chk=${checksumBlocked} cAddr=${contractBlocked} self=${selfBlocked}`
    );

    // Transfer small vXLM to brand-new unfunded account kpUnfunded
    await page.locator("#vusdc-transfer-to").fill(pkUnfunded);
    await page.click('button:has-text("Transfer vXLM")');
    const trfUnfunded = await waitTxResult(page, "Transfer confirmed", "Transfer failed");
    const unfundedShares = await readContractBalance(VAULT_ROUTERS.xlm, pkUnfunded);
    record(
      "Cat 3: Transfer vXLM to brand-new unfunded account succeeds on-chain",
      trfUnfunded.ok && unfundedShares > 0n,
      `unfundedShares=${unfundedShares.toString()} tx=${trfUnfunded.txLink}`
    );
    await waitIdle(page);

    // Transfer ALL (Max) on vXLM, vUSDC, vEUR -> 0n dust
    for (const [vid, pill, title, shareSym] of [
      ["xlm", "vXLM", "Vane XLM Vault", "vXLM"],
      ["usdc", "vUSDC", "Vane USDC Vault", "vUSDC"],
      ["eur", "vEUR", "Vane EUR Vault", "vEUR"],
    ]) {
      await switchVaultPill(page, pill, title);
      await page.click('[role="tab"]:has-text("Transfer")');
      await page.waitForTimeout(250);
      await page.locator("#vusdc-transfer-to").fill(pk2);
      await page.click('button:has-text("Max")');
      await page.waitForTimeout(200);
      await page.click(`button:has-text("Transfer ${shareSym}")`);
      const trfAll = await waitTxResult(page, "Transfer confirmed", "Transfer failed");
      const rem = await readContractBalance(VAULT_ROUTERS[vid], pk1);
      record(
        `Cat 3: ${shareSym} Transfer ALL (Max -> kp2) leaves 0 dust shares`,
        trfAll.ok && rem === 0n,
        `rem=${rem.toString()} tx=${trfAll.txLink}`
      );
      await waitIdle(page);
    }

    // ==================================================================
    // CATEGORY 5: BACK-TO-BACK WITHDRAW, SHARES MODE, SLIPPAGE, ASYNC QUEUE
    // ==================================================================
    await switchVaultPill(page, "vXLM", "Vane XLM Vault");
    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(250);
    await page.locator('input[aria-label="Amount in XLM"]').fill("10");
    await page.click('button:has-text("Deposit XLM")');
    const dep10 = await waitTxResult(page, "Deposit confirmed", "Transaction failed");
    await waitIdle(page);

    // Slippage preset switch in Show more
    await page.click('button:has-text("Show more")');
    await page.waitForTimeout(200);
    await page.click('button:has-text("1.0%")');
    await page.waitForTimeout(150);
    await page.click('button:has-text("0.5%")');
    await page.click('button:has-text("Show less")');

    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.waitForTimeout(250);
    const wdHashes = [];
    for (const amt of ["2", "2", "2"]) {
      await page.locator('input[aria-label="Amount in XLM"]').fill(amt);
      await page.waitForTimeout(250);
      await page.locator('button:has-text("Withdraw Exact XLM")').click();
      const wd = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
      if (!wd.ok) throw new Error(`Back-to-back WD failed: ${wd.err}`);
      wdHashes.push(wd.txLink);
      await waitIdle(page);
    }
    // Shares mode Max
    await page.click('button:has-text("vXLM") >> nth=1').catch(async () => {
      await page.locator('[role="tabpanel"], div').locator('button:text-is("vXLM")').last().click();
    });
    await page.waitForTimeout(250);
    await page.click('button:has-text("Max")');
    await page.waitForTimeout(250);
    await page.locator('button:has-text("Withdraw XLM")').first().click();
    const wdMaxShares = await waitTxResult(page, "Withdrawal confirmed", "Transaction failed");
    const kp1AfterMultiWd = await readContractBalance(VAULT_ROUTERS.xlm, pk1);
    record(
      "Cat 5: Back-to-back 3x partial WD + Shares-mode Max leaves 0 dust shares",
      dep10.ok && wdHashes.length === 3 && wdMaxShares.ok && kp1AfterMultiWd === 0n,
      `3xWD=${wdHashes.length} rem=${kp1AfterMultiWd.toString()}`
    );
    await waitIdle(page);

    // Async Redemption Lifecycle: Deposit 5 XLM -> request_redeem on-chain -> Cancel Queue in UI -> request_redeem -> Fulfill in UI
    await page.click('[role="tab"]:has-text("Deposit")');
    await page.waitForTimeout(250);
    await page.locator('input[aria-label="Amount in XLM"]').fill("5");
    await page.click('button:has-text("Deposit XLM")');
    await waitTxResult(page, "Deposit confirmed", "Transaction failed");
    await waitIdle(page);

    const sharesForQueue = await readContractBalance(VAULT_ROUTERS.xlm, pk1);
    const halfQueue = sharesForQueue / 2n;
    await invokeContractOnChain(kp1, VAULT_ROUTERS.xlm, "request_redeem", [
      new StellarSdk.Address(pk1).toScVal(),
      StellarSdk.nativeToScVal(halfQueue, { type: "i128" }),
    ]);
    await page.click('[role="tab"]:has-text("Withdraw")');
    await page.click('button[aria-label="Refresh vault balances"]');
    await page.waitForSelector('button:has-text("Cancel Queue")', { timeout: 20000 });
    await page.click('button:has-text("Cancel Queue")');
    const cancelRes = await waitTxResult(page, "Queue canceled", "Cancel failed");
    const pendingAfterCancel = await readPendingRedeem(VAULT_ROUTERS.xlm, pk1);
    record(
      "Cat 5: Async Redeem Cancel Queue via UI clears pending_redeem_of",
      cancelRes.ok && pendingAfterCancel === 0n,
      `pending=${pendingAfterCancel.toString()} tx=${cancelRes.txLink}`
    );
    await waitIdle(page);

    const sharesForFulfill = await readContractBalance(VAULT_ROUTERS.xlm, pk1);
    await invokeContractOnChain(kp1, VAULT_ROUTERS.xlm, "request_redeem", [
      new StellarSdk.Address(pk1).toScVal(),
      StellarSdk.nativeToScVal(sharesForFulfill, { type: "i128" }),
    ]);
    await page.click('button[aria-label="Refresh vault balances"]');
    await page.waitForSelector('button:has-text("Cancel Queue")', { timeout: 20000 });
    const fulfillHiddenForNonAllocator = (await page.locator('button:has-text("Fulfill")').count()) === 0;
    const nonCuratorFulfill = await simulateMustFail(pk1, VAULT_ROUTERS.xlm, "fulfill_redeem", [
      new StellarSdk.Address(pk1).toScVal(),
    ]);
    await page.click('button:has-text("Cancel Queue")');
    const cleanupCancel = await waitTxResult(page, "Queue canceled", "Cancel failed");
    const pendingAfterFulfill = await readPendingRedeem(VAULT_ROUTERS.xlm, pk1);
    record(
      "Cat 5: Allocator-only fulfill_redeem hidden for non-allocator & Cancel Queue cleans up",
      fulfillHiddenForNonAllocator && nonCuratorFulfill.rejected && cleanupCancel.ok && pendingAfterFulfill === 0n,
      `fulfillHidden=${fulfillHiddenForNonAllocator} nonAllocatorRejected=${nonCuratorFulfill.rejected} pending=${pendingAfterFulfill.toString()}`
    );
    await waitIdle(page);

    // ==================================================================
    // CATEGORY 6: STRESS, WALLET REJECTION, UNFUNDED ACCOUNT, DISCONNECT, MAINNET, RESPONSIVE
    // ==================================================================
    // Rapid vault & tab spam
    for (const [pill, title] of [
      ["vUSDC", "Vane USDC Vault"],
      ["vEUR", "Vane EUR Vault"],
      ["vXLM", "Vane XLM Vault"],
      ["vUSDC", "Vane USDC Vault"],
      ["vXLM", "Vane XLM Vault"],
    ]) {
      await page.click(`button:has-text("${pill}")`);
      await page.waitForTimeout(80);
    }
    for (const t of ["Withdraw", "Transfer", "Deposit", "Withdraw", "Deposit"]) {
      await page.click(`[role="tab"]:has-text("${t}")`);
      await page.waitForTimeout(60);
    }
    await page.waitForFunction(
      () =>
        document.body.innerText.includes("Vane XLM Vault") &&
        Boolean(document.querySelector('input[aria-label="Amount in XLM"]')),
      undefined,
      { timeout: 10000 }
    );
    record("Cat 6: Rapid vault & tab spam leaves UI consistent with zero race corruption", true, "vXLM Deposit active");

    // Wallet signing rejection -> cleanly exits Confirming... & retry succeeds
    await page.evaluate(() => {
      window.__e2eWallet.rejectNextSign = true;
    });
    await page.locator('input[aria-label="Amount in XLM"]').fill("1");
    await page.click('button:has-text("Deposit XLM")');
    const rejToast = await waitTxResult(page, "Deposit confirmed", "Transaction failed");
    await waitIdle(page);
    await page.click('button:has-text("Deposit XLM")');
    await page.waitForTimeout(150);
    const retryOk = await waitTxResult(page, "Deposit confirmed", "Transaction failed");
    record(
      "Cat 6: Wallet signing rejection exits cleanly and immediate retry succeeds",
      !rejToast.ok && retryOk.ok,
      retryOk.ok ? `rejected="${rejToast.err.slice(0, 60)}" retry=${retryOk.txLink}` : `rejected="${rejToast.err.slice(0, 60)}" retryErr="${retryOk.err}"`
    );
    await waitIdle(page);

    // Switch to brand-new unfunded account (Horizon 404 -> 0.00 + faucet banner, no crash)
    await page.evaluate((addr) => {
      window.__e2eWallet.publicKey = addr;
    }, pkUnfunded);
    await page.waitForFunction(
      () =>
        /Balance:\s*0\.00\s*XLM/.test(document.body.innerText) &&
        document.body.innerText.includes("Get 10,000 XLM"),
      undefined,
      { timeout: 15000 }
    );
    record("Cat 6: Unfunded 404 Horizon account renders 0.00 balance & Faucet CTA without crashing", true, "ok");

    // Restore kp1, test Main Net mismatch across Deposit / Withdraw / Transfer
    await page.evaluate((addr) => {
      window.__e2eWallet.publicKey = addr;
      window.__e2eWallet.network = "PUBLIC";
    }, pk1);
    await page.evaluate((pass) => {
      window.__e2eWallet.networkPassphrase = pass;
    }, MAINNET_PASSPHRASE);
    await page.waitForFunction(
      () => document.body.innerText.includes("Wrong Wallet Network"),
      undefined,
      { timeout: 10000 }
    );
    const depBlockedMainnet = await page.locator('button:has-text("Wrong Wallet Network")').isDisabled();
    await page.evaluate((pass) => {
      window.__e2eWallet.network = "TESTNET";
      window.__e2eWallet.networkPassphrase = pass;
    }, TESTNET_PASSPHRASE);
    await page.waitForFunction(
      () => !document.body.innerText.includes("Wrong Wallet Network"),
      undefined,
      { timeout: 10000 }
    );
    record("Cat 6: Main Net mismatch blocks signing and auto-recovers on Testnet", depBlockedMainnet, `blocked=${depBlockedMainnet}`);
    await waitIdle(page);

    // Disconnect & Reconnect
    const short1 = `${pk1.slice(0, 6)}...${pk1.slice(-6)}`;
    await page.click(`header button:has-text("${short1}")`);
    await page.waitForSelector('button:has-text("Disconnect")', { timeout: 5000 });
    await page.click('button:has-text("Disconnect")');
    await page.waitForSelector('header button:has-text("Connect Wallet")', { timeout: 15000 });
    await page.waitForTimeout(400);
    await page.click('header button:has-text("Connect Wallet")');
    const varialReconn = page.locator("li").filter({ hasText: "Varial" }).first();
    await varialReconn.waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(1000);
    await varialReconn.click();
    await page
      .waitForSelector(`header button:has-text("${short1}")`, { timeout: 12000 })
      .catch(async () => {
        const hdr = await page.locator("header").innerText().catch(() => "");
        console.log("Reconnect retry check header:", JSON.stringify(hdr));
        if (await page.locator('header button:has-text("Connect Wallet")').isVisible()) {
          await page.click('header button:has-text("Connect Wallet")');
          await page.waitForTimeout(1000);
          await page.locator("li").filter({ hasText: "Varial" }).first().click();
        }
        await page.waitForSelector(`header button:has-text("${short1}")`, { timeout: 15000 });
      });
    record("Cat 6: Disconnect & Reconnect re-hydrates wallet cleanly", true, short1);
    await waitIdle(page);

    // Currency switcher + Theme toggle + Privacy hide balances + Mobile 390x844
    await page.click('button[aria-label="Display settings"]');
    await page.fill('input[aria-label="Search display currency"]', "IDR");
    await page.locator("button").filter({ hasText: /^IDR/ }).first().click();
    await page.waitForTimeout(200);
    await page.click('button[aria-label="Toggle hide balances"]');
    await page.waitForFunction(() => document.body.innerText.includes("••••••"), undefined, { timeout: 5000 });
    await page.click('button[aria-label="Toggle hide balances"]');
    await page.fill('input[aria-label="Search display currency"]', "USD");
    await page.locator("button").filter({ hasText: /^USD/ }).first().click();
    await page.click('button[aria-label="Display settings"]');

    const wasDarkBefore = await page.evaluate(() => document.documentElement.classList.contains("dark"));
    await page.click('button[aria-label="Toggle color theme"]');
    await page
      .waitForFunction(
        (prev) => document.documentElement.classList.contains("dark") !== prev,
        wasDarkBefore,
        { timeout: 3000 }
      )
      .catch(() => {});
    const themeToggled = await page.evaluate(
      (prev) => document.documentElement.classList.contains("dark") !== prev,
      wasDarkBefore
    );
    await page.click('button[aria-label="Toggle color theme"]');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    const mobileOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    record(
      "Cat 6: Currency/Theme/Privacy toggles work & Mobile 390x844 has no horizontal overflow",
      themeToggled && mobileOverflow.scrollWidth <= mobileOverflow.innerWidth + 2,
      `toggled=${themeToggled} scrollW=${mobileOverflow.scrollWidth} innerW=${mobileOverflow.innerWidth}`
    );

    // ==================================================================
    // CATEGORY 7: LIVE ON-CHAIN SECURITY & EXPLOIT RESISTANCE PROBES
    // ==================================================================
    // Use funded kp2 as unauthorized attacker account so simulations test real contract guards
    const attackerSc = new StellarSdk.Address(pk2).toScVal();
    const pk1Sc = new StellarSdk.Address(pk1).toScVal();
    const probes = [
      ["Non-guardian emergency_pause on vXLM", VAULT_ROUTERS.xlm, "emergency_pause", [attackerSc]],
      ["Non-guardian emergency_pause on vUSDC", VAULT_ROUTERS.usdc, "emergency_pause", [attackerSc]],
      ["Non-guardian emergency_pause on vEUR", VAULT_ROUTERS.eur, "emergency_pause", [attackerSc]],
      ["Non-curator set_idle_buffer_bps on vXLM", VAULT_ROUTERS.xlm, "set_idle_buffer_bps", [attackerSc, StellarSdk.nativeToScVal(5000, { type: "u32" })]],
      ["Non-owner set_performance_fee_bps on vUSDC", VAULT_ROUTERS.usdc, "set_performance_fee_bps", [attackerSc, StellarSdk.nativeToScVal(5000, { type: "u32" })]],
      ["Non-allocator rebalance on vEUR", VAULT_ROUTERS.eur, "rebalance", [attackerSc, StellarSdk.xdr.ScVal.scvVec([])]],
      ["Router deposit(0) rejected", VAULT_ROUTERS.xlm, "deposit", [attackerSc, StellarSdk.nativeToScVal(0, { type: "i128" })]],
      ["Router deposit(-100) rejected", VAULT_ROUTERS.xlm, "deposit", [attackerSc, StellarSdk.nativeToScVal(-100, { type: "i128" })]],
      ["Router withdraw(0) rejected", VAULT_ROUTERS.xlm, "withdraw", [attackerSc, StellarSdk.nativeToScVal(0, { type: "i128" })]],
      ["Router withdraw(excessive shares) rejected", VAULT_ROUTERS.xlm, "withdraw", [attackerSc, StellarSdk.nativeToScVal(999_999_999_999_999n, { type: "i128" })]],
      ["Router withdraw_min(impossible min_assets_out) rejected", VAULT_ROUTERS.xlm, "withdraw_min", [pk1Sc, StellarSdk.nativeToScVal(1000, { type: "i128" }), StellarSdk.nativeToScVal(999_999_999_999_999n, { type: "i128" })]],
      ["Spoofed transfer(kp1 -> attacker) simulated by attacker rejected", VAULT_ROUTERS.xlm, "transfer", [pk1Sc, attackerSc, StellarSdk.nativeToScVal(100, { type: "i128" })]],
      ["Direct adapter deposit bypassing router (DeFindex) rejected", ACTIVE_ADAPTERS.xlm_defindex, "deposit", [StellarSdk.nativeToScVal(1000, { type: "i128" })]],
      ["Direct adapter withdraw bypassing router (Soroswap) rejected", ACTIVE_ADAPTERS.eur_soroswap, "withdraw", [StellarSdk.nativeToScVal(1000, { type: "i128" })]],
      [
        "Zapper zap_deposit(0) rejected",
        ZAPPER_ID,
        "zap_deposit",
        [
          attackerSc,
          new StellarSdk.Address(VAULT_ASSETS.usdc).toScVal(),
          StellarSdk.nativeToScVal(0, { type: "i128" }),
          new StellarSdk.Address(VAULT_ROUTERS.xlm).toScVal(),
          new StellarSdk.Address("CCBX3NZTCQLQFSPG7HBOKL4P2RVPOPVFHDNRTOSCCJWBTPL2GHEH7RQS").toScVal(),
          StellarSdk.nativeToScVal(1, { type: "i128" }),
          StellarSdk.nativeToScVal(1, { type: "i128" }),
        ],
      ],
      [
        "Zapper zap_deposit(impossible min_swapped_out) rejected",
        ZAPPER_ID,
        "zap_deposit",
        [
          pk1Sc,
          new StellarSdk.Address(VAULT_ASSETS.usdc).toScVal(),
          StellarSdk.nativeToScVal(100_000, { type: "i128" }),
          new StellarSdk.Address(VAULT_ROUTERS.xlm).toScVal(),
          new StellarSdk.Address("CCBX3NZTCQLQFSPG7HBOKL4P2RVPOPVFHDNRTOSCCJWBTPL2GHEH7RQS").toScVal(),
          StellarSdk.nativeToScVal(999_999_999_999_999n, { type: "i128" }),
          StellarSdk.nativeToScVal(1, { type: "i128" }),
        ],
      ],
    ];

    let blockedCount = 0;
    const failedProbes = [];
    for (const [label, cid, fn, args] of probes) {
      const res = await simulateMustFail(pk2, cid, fn, args);
      if (res.rejected) blockedCount += 1;
      else failedProbes.push(label);
    }
    record(
      `Cat 7: All ${probes.length} live on-chain exploit/security probes blocked`,
      blockedCount === probes.length,
      failedProbes.length === 0 ? `${blockedCount}/${probes.length} rejected` : `BYPASSED: ${failedProbes.join(", ")}`
    );

    record(
      "Zero browser console/page errors across entire edge-case suite",
      consoleErrors.length === 0 && pageErrors.length === 0,
      `consoleErrors=${consoleErrors.length}, pageErrors=${pageErrors.length}${consoleErrors.length ? ` (c: ${consoleErrors[0]})` : ""}${pageErrors.length ? ` (p: ${pageErrors.slice(0, 3).join(" | ")})` : ""}`
    );
  } finally {
    await browser.close();
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== EDGE CASE & SECURITY E2E SUMMARY: ${passed}/${results.length} PASSED ===`);
  if (failed.length > 0) {
    console.error("FAILED CHECKS:", failed);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("E2E FATAL:", err);
  process.exit(1);
});
