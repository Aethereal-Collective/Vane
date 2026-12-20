import {
  StellarWalletsKit,
  WalletNetwork,
  allowAllModules,
  FREIGHTER_ID,
} from "@creit.tech/stellar-wallets-kit";

const WALLET_ID_STORAGE_KEY = "vane-wallet-id";
let kitInstance: StellarWalletsKit | null = null;

export function getWalletKit(): StellarWalletsKit {
  if (!kitInstance) {
    const savedId =
      typeof window !== "undefined"
        ? localStorage.getItem(WALLET_ID_STORAGE_KEY) || FREIGHTER_ID
        : FREIGHTER_ID;
    kitInstance = new StellarWalletsKit({
      network: WalletNetwork.TESTNET,
      selectedWalletId: savedId,
      modules: allowAllModules(),
    });
  }
  return kitInstance;
}

export async function connectStellarWallet(): Promise<string> {
  const kit = getWalletKit();
  return new Promise((resolve, reject) => {
    kit.openModal({
      onWalletSelected: async (option) => {
        try {
          kit.setWallet(option.id);
          if (typeof window !== "undefined") {
            localStorage.setItem(WALLET_ID_STORAGE_KEY, option.id);
          }
          const { address } = await kit.getAddress();
          resolve(address);
        } catch (err) {
          reject(err);
        }
      },
      onClosed: () => {
        reject(new Error("Wallet modal closed"));
      },
    });
  });
}

export async function getActiveWalletAddress(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const savedId = localStorage.getItem(WALLET_ID_STORAGE_KEY);
  if (!savedId) return null;
  try {
    const kit = getWalletKit();
    kit.setWallet(savedId);
    const { address } = await kit.getAddress();
    return address || null;
  } catch {
    return null;
  }
}

export function disconnectStellarWallet(): void {
  if (typeof window !== "undefined") {
    localStorage.removeItem(WALLET_ID_STORAGE_KEY);
  }
  kitInstance = null;
}

export async function signTransactionXdr(
  xdr: string,
  address: string,
  networkPassphrase = "Test SDF Network ; September 2015",
): Promise<string> {
  const kit = getWalletKit();
  const { signedTxXdr } = await kit.signTransaction(xdr, {
    address,
    networkPassphrase,
  });
  return signedTxXdr;
}
