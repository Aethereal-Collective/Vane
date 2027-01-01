import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("../wallet", () => ({
  ensureWalletAccess: async () => undefined,
  signTransactionXdr: async (xdr: string) => xdr,
}));

import { UNCONFIRMED, executeSdexSwapAndDeposit } from "../stellar";

afterEach(() => vi.unstubAllGlobals());

const swap = () =>
  executeSdexSwapAndDeposit({
    userAddress: Keypair.random().publicKey(),
    fromVaultId: "usdc",
    toVaultId: "xlm",
    amountStroops: 10_000_000,
    minSwappedOut: 5_000_000,
    pathAssets: [],
  });

const answerSubmitWith = (submit: () => Promise<Response>) =>
  vi.stubGlobal("fetch", async (url: string) =>
    url.endsWith("/transactions") ? submit() : Response.json({ sequence: "1", balances: [] })
  );

// Stellar may have taken a swap whose answer got lost, so the app must not call it failed.
it("reports a swap without an answer as not confirmed", async () => {
  answerSubmitWith(async () => {
    throw new TypeError("Failed to fetch");
  });
  await expect(swap()).rejects.toThrow(UNCONFIRMED);
  answerSubmitWith(async () => new Response("", { status: 504 }));
  await expect(swap()).rejects.toThrow(UNCONFIRMED);
});

it("reports a refused swap as failed", async () => {
  answerSubmitWith(async () => new Response("tx_bad_seq", { status: 400 }));
  await expect(swap()).rejects.toThrow("SDEX swap failed (400)");
});
