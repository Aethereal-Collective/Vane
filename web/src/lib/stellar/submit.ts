import { Contract, rpc as SorobanRpc, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { NETWORK_CONFIG, VAULT_LIST } from "../config.js";
import { withRehearsalHeadroom, withVaultHeadroom } from "../headroom.js";
import { withRpcRetry } from "../rpcRetry.js";
import { ensureWalletAccess, signTransactionXdr } from "../wallet.js";
import { getActiveVault } from "./active-vault.js";
import { getServer } from "./rpc.js";

const ROUTER_ERROR_MESSAGES: Record<number, string> = {
  3: "Vault deposits are currently paused by the Guardian safety circuit breaker.",
  4: "Enter an amount greater than zero.",
  5: "Swap output moved past your slippage limit or authorization check failed. Increase slippage tolerance and retry.",
  8: "Maximum adapter limit reached on this vault.",
  9: "Pool slippage limit exceeded for this trade size. Try a smaller amount or higher slippage.",
  10: "Adapter allocation cap exceeded.",
  11: "Pool utilization is above safety threshold. Try a smaller amount.",
  12: "Insufficient vault shares for this withdrawal.",
  13: "Instant liquidity is currently insufficient for this withdrawal amount. Try a smaller amount or use the async withdrawal queue.",
  16: "Vault Price Anchor safety guard triggered due to rapid underlying pool movement. Try again shortly.",
  23: "Output fell below your slippage limit. Increase slippage tolerance or lower the trade size.",
  30: "Vault deposit limit reached.",
  31: "Protocol group allocation cap reached.",
  114: "Pool liquidity shifted during swap calculation. Retry or try a slightly different amount.",
};

function formatContractError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err);
  const contractMatch = raw.match(/Error\(Contract,\s*#(\d+)\)/i);
  if (contractMatch) {
    const code = Number(contractMatch[1]);
    if (ROUTER_ERROR_MESSAGES[code]) {
      return new Error(ROUTER_ERROR_MESSAGES[code]);
    }
  }
  if (/Error\(Budget,\s*ExceededLimit\)/i.test(raw)) {
    return new Error(
      "This is too much work for one Stellar transaction. Split a large withdrawal into smaller parts. For a deposit from another token, pick Direct Pool or Stellar SDEX.",
    );
  }
  if (/tx_insufficient_balance|op_underfunded/i.test(raw)) {
    return new Error(
      "Insufficient XLM balance to cover amount plus Stellar network reserve (keep at least 2 XLM).",
    );
  }
  if (/op_no_destination_trust/i.test(raw)) {
    return new Error("Destination asset trustline is missing in your wallet.");
  }
  if (/Error\(Auth,\s*InvalidAction\)/i.test(raw)) {
    return new Error(
      "Wallet authorization failed. Confirm the connected account and network (Test Net) in your wallet.",
    );
  }
  return err instanceof Error ? err : new Error(raw);
}

// Long enough to unlock a wallet, grant access and read the request.
export const TX_VALID_SECONDS = 180;
export const UNCONFIRMED = "The result is not confirmed yet";

export async function submitContractCall(
  userAddress: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
): Promise<string> {
  const server = getServer("testnet");
  await ensureWalletAccess(userAddress);
  const account = await withRpcRetry(() => server.getAccount(userAddress));
  const contract = new Contract(contractId);

  const tx = new TransactionBuilder(account, {
    fee: "500000",
    networkPassphrase: NETWORK_CONFIG.testnet.networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(TX_VALID_SECONDS)
    .build();

  let prepared: ReturnType<TransactionBuilder["build"]>;
  try {
    const simulated = await withRpcRetry(() => server.simulateTransaction(tx));
    const router =
      VAULT_LIST.find((v) => v.routerId === contractId) ??
      (method.startsWith("zap_") ? getActiveVault() : null);
    const sim =
      router && /^(deposit|withdraw|zap_)/.test(method)
        ? await withVaultHeadroom(
            server,
            NETWORK_CONFIG.testnet.networkPassphrase,
            userAddress,
            router.routerId,
            simulated,
          )
        : withRehearsalHeadroom(simulated);
    prepared = SorobanRpc.assembleTransaction(tx, sim).build();
  } catch (err) {
    throw formatContractError(err);
  }

  const signedXdr = await signTransactionXdr(
    prepared.toXDR(),
    userAddress,
    NETWORK_CONFIG.testnet.networkPassphrase,
  );
  const signedTx = TransactionBuilder.fromXDR(signedXdr, NETWORK_CONFIG.testnet.networkPassphrase);

  const hash = Array.from(signedTx.hash(), (b) => b.toString(16).padStart(2, "0")).join("");
  for (let attempt = 0; ; attempt++) {
    // A dropped answer does not mean the network missed the transaction, so its status decides.
    const sent = await server.sendTransaction(signedTx).catch(() => null);
    if (sent?.status === "ERROR") {
      const code = JSON.stringify(sent.errorResult ?? "unknown");
      if (code.includes("tx_too_late")) {
        throw new Error(
          "The approval window ran out before the transaction was sent. No funds moved. Try again.",
        );
      }
      throw formatContractError(new Error(`Transaction rejected: ${code}`));
    }
    if (sent?.status !== "TRY_AGAIN_LATER") break;
    if (attempt === 4) {
      throw new Error(
        "Stellar is busy and did not accept the transaction. No funds moved. Try again in a minute.",
      );
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  await waitForLanding(server, hash);
  return hash;
}

/** Resolves only when the transaction succeeded. Every other ending throws with what is known. */
async function waitForLanding(server: SorobanRpc.Server, hash: string): Promise<void> {
  const deadline = Date.now() + (TX_VALID_SECONDS + 30) * 1000;
  const expiresAt = Math.floor(Date.now() / 1000) + TX_VALID_SECONDS;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1500));
    const status = await server.getTransaction(hash).catch(() => null);
    if (status?.status === "SUCCESS") return;
    if (status?.status === "FAILED") {
      throw new Error(
        `Stellar rolled the transaction back, so only the network fee was spent. The vault may have changed while you were signing. Try again. Transaction: ${hash}`,
      );
    }
    if (status?.status === "NOT_FOUND" && Number(status.latestLedgerCloseTime) > expiresAt) {
      throw new Error(
        "The transaction expired before Stellar included it. No funds moved. Try again.",
      );
    }
  }
  throw new Error(
    `${UNCONFIRMED} because the network is not answering. Check your balance before you try again. Transaction: ${hash}`,
  );
}
