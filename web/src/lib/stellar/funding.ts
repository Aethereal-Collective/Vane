import { Account, Asset, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { NETWORK_CONFIG } from "../config.js";
import { ensureWalletAccess, signTransactionXdr } from "../wallet.js";
import { TX_VALID_SECONDS, UNCONFIRMED } from "./submit.js";

export async function fundTestnetAccount(
  userAddress: string,
): Promise<{ ok: boolean; message: string }> {
  if (!userAddress) return { ok: false, message: "Connect a wallet first." };
  try {
    const res = await fetch(
      `https://friendbot.stellar.org/?addr=${encodeURIComponent(userAddress)}`,
    );
    if (res.ok) {
      return { ok: true, message: "Account funded successfully." };
    }
    if (res.status === 400) {
      return {
        ok: true,
        message: "Account is already initialized.",
      };
    }
    return { ok: false, message: `Account funding returned HTTP ${res.status}.` };
  } catch {
    return { ok: false, message: "Network error reaching funding service." };
  }
}

export async function executeX402Payment(walletAddr: string, payTo: string): Promise<string> {
  const horizonUrl = NETWORK_CONFIG.testnet.horizonUrl;
  await ensureWalletAccess(walletAddr);
  const accRes = await fetch(`${horizonUrl}/accounts/${walletAddr}`, { cache: "no-store" });
  if (!accRes.ok) {
    throw new Error("Account not funded yet. Fund your account first.");
  }
  const accJson = (await accRes.json()) as { sequence: string };
  const sourceAcc = new Account(walletAddr, accJson.sequence);
  const tx = new TransactionBuilder(sourceAcc, {
    fee: "500000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.payment({
        destination: payTo,
        asset: Asset.native(),
        amount: "0.0100000",
      }),
    )
    .setTimeout(TX_VALID_SECONDS)
    .build();

  const signedXdr = await signTransactionXdr(tx.toXDR(), walletAddr);
  const submitRes = await fetch(`${horizonUrl}/transactions`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ tx: signedXdr }),
  });
  if (submitRes.status === 504) {
    throw new Error(
      `${UNCONFIRMED} because the network is slow. The payment may still go through. Check your balance before you pay again.`,
    );
  }
  const submitJson = (await submitRes.json()) as {
    hash?: string;
    successful?: boolean;
    title?: string;
  };
  if (!submitRes.ok || !submitJson.hash) {
    throw new Error(submitJson.title || `Horizon x402 payment failed (${submitRes.status})`);
  }
  return submitJson.hash;
}
