import { addToken } from "@stellar/freighter-api";
import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";
import { VarialModule, VARIAL_ID } from "@creit.tech/stellar-wallets-kit/modules/varial";
import { MetaMaskModule, METAMASK_ID } from "@creit.tech/stellar-wallets-kit/modules/metamask";
import {
  KitEventType,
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

export interface LiveWalletState {
  address: string | null;
  network: string | null;
  networkPassphrase: string | null;
}

export async function fetchLiveWalletState(): Promise<LiveWalletState> {
  if (typeof window === "undefined") {
    return { address: null, network: null, networkPassphrase: null };
  }
  ensureWalletKitInitialized();
  let mod: (typeof StellarWalletsKit)["selectedModule"];
  try {
    mod = StellarWalletsKit.selectedModule;
  } catch {
    return { address: null, network: null, networkPassphrase: null };
  }

  const [addrRes, netRes] = await Promise.allSettled([
    mod.getAddress({ skipRequestAccess: true }),
    mod.getNetwork(),
  ]);

  const rawAddr =
    addrRes.status === "fulfilled" && typeof addrRes.value?.address === "string"
      ? addrRes.value.address.trim()
      : "";
  const address = rawAddr.startsWith("G") && rawAddr.length >= 56 ? rawAddr : null;
  const rawNetwork =
    netRes.status === "fulfilled" && typeof netRes.value?.network === "string"
      ? netRes.value.network
      : null;
  // Wallets show this network to the user as Main Net.
  const network = rawNetwork === "PUBLIC" ? "Main Net" : rawNetwork;
  const networkPassphrase =
    netRes.status === "fulfilled" && typeof netRes.value?.networkPassphrase === "string"
      ? netRes.value.networkPassphrase
      : null;

  return { address, network, networkPassphrase };
}

export function subscribeWalletChanges(
  onUpdate: (state: LiveWalletState) => void,
  onDisconnect?: () => void,
  pollIntervalMs = 2000,
): () => void {
  if (typeof window === "undefined") return () => {};
  ensureWalletKitInitialized();

  let disposed = false;
  let inFlight = false;
  let rerunRequested = false;
  let lastAddr: string | null = null;
  let lastPassphrase: string | null = null;

  const emitIfChanged = (next: LiveWalletState) => {
    if (disposed) return;
    const addrChanged = Boolean(next.address && next.address !== lastAddr);
    const netChanged = Boolean(next.networkPassphrase && next.networkPassphrase !== lastPassphrase);
    if (next.address) lastAddr = next.address;
    if (next.networkPassphrase) lastPassphrase = next.networkPassphrase;
    if (addrChanged || netChanged) {
      onUpdate(next);
    }
  };

  const pollNow = async () => {
    if (disposed) return;
    if (typeof document !== "undefined" && document.hidden) return;
    if (inFlight) {
      rerunRequested = true;
      return;
    }
    inFlight = true;
    try {
      const live = await fetchLiveWalletState();
      emitIfChanged(live);
    } catch {
      // ignore transient extension messaging errors
    } finally {
      inFlight = false;
      if (rerunRequested && !disposed) {
        rerunRequested = false;
        void pollNow();
      }
    }
  };

  const unsubDisconnect = StellarWalletsKit.on(KitEventType.DISCONNECT, () => {
    if (!disposed) {
      onDisconnect?.();
    }
  });

  try {
    const mod = StellarWalletsKit.selectedModule;
    if (typeof mod.onChange === "function") {
      mod.onChange((ev) => {
        const addr = ev.address && ev.address.startsWith("G") ? ev.address : null;
        emitIfChanged({
          address: addr,
          network: ev.network || null,
          networkPassphrase: ev.networkPassphrase || null,
        });
      });
    }
  } catch {
    // no module selected yet
  }

  const onFocus = () => {
    void pollNow();
  };
  const onVisibility = () => {
    if (!document.hidden) {
      void pollNow();
    }
  };

  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisibility);
  const timer = window.setInterval(() => {
    void pollNow();
  }, pollIntervalMs);

  void pollNow();

  return () => {
    disposed = true;
    unsubDisconnect();
    window.removeEventListener("focus", onFocus);
    document.removeEventListener("visibilitychange", onVisibility);
    window.clearInterval(timer);
  };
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

/**
 * Varial grants access per network. A user who connected on Main Net and then switched to Test Net has no
 * access there, and Varial disables Confirm. Asking again is silent when access is already granted.
 */
export async function ensureWalletAccess(address: string): Promise<void> {
  ensureWalletKitInitialized();
  const wallet = StellarWalletsKit.selectedModule;
  if (wallet.productId !== VARIAL_ID) return;
  const granted = await wallet.getAddress();
  if (granted.address !== address) {
    throw new Error("Your wallet is on another account now. Check the account shown here and try again.");
  }
}

/**
 * Asks the connected wallet to list a vault share token. Stellar has no shared call for this and only Varial
 * offers one, so every other wallet answers "manual" and the user adds the token by its address.
 */
export async function addTokenToWallet(contractId: string): Promise<"added" | "manual" | "declined"> {
  ensureWalletKitInitialized();
  if (StellarWalletsKit.selectedModule.productId === VARIAL_ID) {
    const { error } = await addToken({ contractId, networkPassphrase: Networks.TESTNET });
    if (!error) return "added";
    if (error.code === -4) return "declined";
  }
  return "manual";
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
