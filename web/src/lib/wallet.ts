import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";
import { VarialModule, VARIAL_ID } from "@creit.tech/stellar-wallets-kit/modules/varial";
import { MetaMaskModule, METAMASK_ID } from "@creit.tech/stellar-wallets-kit/modules/metamask";
import { Networks } from "@creit.tech/stellar-wallets-kit/types";

let initialized = false;

export function ensureWalletKitInitialized(): void {
  if (initialized || typeof window === "undefined") return;
  const prioritized = [
    new VarialModule(),
    new MetaMaskModule(),
    ...defaultModules({
      filterBy: (m) => m.productId !== VARIAL_ID && m.productId !== METAMASK_ID,
    }),
  ];
  StellarWalletsKit.init({
    network: Networks.TESTNET,
    modules: prioritized,
  });
  initialized = true;
}

export async function connectStellarWallet(): Promise<string> {
  ensureWalletKitInitialized();
  const { address } = await StellarWalletsKit.authModal();
  if (!address) {
    throw new Error("Wallet modal closed");
  }
  return address;
}

export async function getActiveWalletAddress(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  try {
    ensureWalletKitInitialized();
    const { address } = await StellarWalletsKit.getAddress();
    return address || null;
  } catch {
    return null;
  }
}

export function disconnectStellarWallet(): void {
  if (typeof window === "undefined") return;
  try {
    if (initialized) {
      void StellarWalletsKit.disconnect();
    }
  } catch {
    // ignore disconnect errors
  }
}

export async function signTransactionXdr(
  xdr: string,
  address: string,
  networkPassphrase: string = Networks.TESTNET,
): Promise<string> {
  ensureWalletKitInitialized();
  const { signedTxXdr } = await StellarWalletsKit.signTransaction(xdr, {
    address,
    networkPassphrase,
  });
  return signedTxXdr;
}
