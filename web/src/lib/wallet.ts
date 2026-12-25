import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";
import { VarialModule, VARIAL_ID } from "@creit.tech/stellar-wallets-kit/modules/varial";
import { MetaMaskModule, METAMASK_ID } from "@creit.tech/stellar-wallets-kit/modules/metamask";
import {
  Networks,
  SwkAppDarkTheme,
  SwkAppLightTheme,
  type SwkAppTheme,
} from "@creit.tech/stellar-wallets-kit/types";

const VANE_WALLET_DARK_THEME: SwkAppTheme = {
  ...SwkAppDarkTheme,
  background: "#121316",
  "background-secondary": "#1A1C20",
  "foreground-strong": "#F2F2EF",
  foreground: "#E5E2DC",
  "foreground-secondary": "#8E939E",
  primary: "#D6FF3E",
  "primary-foreground": "#0B0D0F",
  border: "rgba(255, 255, 255, 0.12)",
};

let initialized = false;

function isDocumentDark(): boolean {
  return typeof document !== "undefined" && document.documentElement.classList.contains("dark");
}

export function syncWalletModalTheme(dark?: boolean): void {
  if (!initialized || typeof window === "undefined") return;
  const useDark = dark ?? isDocumentDark();
  StellarWalletsKit.setTheme(useDark ? VANE_WALLET_DARK_THEME : SwkAppLightTheme);
}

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
    theme: isDocumentDark() ? VANE_WALLET_DARK_THEME : SwkAppLightTheme,
  });
  initialized = true;
}

export async function connectStellarWallet(): Promise<string> {
  ensureWalletKitInitialized();
  syncWalletModalTheme();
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

export async function getWalletNetworkPassphrase(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  try {
    ensureWalletKitInitialized();
    const { networkPassphrase } = await StellarWalletsKit.getNetwork();
    return networkPassphrase || null;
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
