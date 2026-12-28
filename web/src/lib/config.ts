export type NetworkMode = "testnet" | "mainnet";

export const NETWORK_CONFIG = {
  testnet: {
    name: "Stellar",
    rpcUrl: "https://soroban-testnet.stellar.org",
    horizonUrl: "https://horizon-testnet.stellar.org",
    networkPassphrase: "Test SDF Network ; September 2015",
    explorerTxBase: "https://stellar.expert/explorer/testnet/tx/",
    explorerContractBase: "https://stellar.expert/explorer/testnet/contract/",
    usdcContract: import.meta.env.VITE_ASSET_CONTRACT_ID || "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    blendPool: "CB3447A446DY3USGWPIDXTNQHF5EX24XDQA2EN6TAZP62JTPBTNOA52Q",
    blendBackstop: "CBGSFY6NR5TSCQJH5EGVMCFTHLZBCAO7YPIW426WSD46V3TESPA3U6DI",
    defindexVault: "CCLV4H7WTLJQ7ATLHBBQV2WW3OINF3FOY5XZ7VPHZO7NH3D2ZS4GFSF6",
  },
  mainnet: {
    name: "Stellar",
    rpcUrl: "https://mainnet.sorobanrpc.com",
    horizonUrl: "https://horizon.stellar.org",
    networkPassphrase: "Public Global Stellar Network ; September 2015",
    explorerTxBase: "https://stellar.expert/explorer/public/tx/",
    explorerContractBase: "https://stellar.expert/explorer/public/contract/",
    usdcContract: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
    blendPool: "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO",
    blendFactory: "CACUXRNBUFV7BFPKUDLVJFQI6H7EHHNSJPOFJSCWJCYUUYMORM6C63AL",
    blendBackstop: "CCS4AZ5ORM6VLLPJTJUFRNXWBMHOO3L5WHHRPL2ZMILE35ZDMQFHOQMJ",
    defindexVault: "CDKFHFJIET3A73A2YN4KV7NSV32S6YGQMUFH3DNJXLBWL4SKEGVRNFKI",
  },
} as const;

export const VANE_CONTRACTS = {
  routerId:
    import.meta.env.VITE_VANE_ROUTER_ID ||
    "CCGE6SKW3CDJJVLDC4L4LMVGS63SUXL7TVURSZKRIBOPBJIJOELNDZTT",
  assetId:
    import.meta.env.VITE_VANE_ASSET_ID ||
    "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  adapters: {
    blend:
      import.meta.env.VITE_ADAPTER_BLEND_ID ||
      "CBCE7P5EBRO4KUQ3O3EJQG5B73SJUVVD7VCKQR24HYIZD37UW4LR5MZQ",
    defindex:
      import.meta.env.VITE_ADAPTER_DEFINDEX_ID ||
      "CCIMAOYTM4GVJK36CZLGOHGSNEAFTWKS6GAC62RXKZX6G6SAIYMBSBVO",
    soroswap:
      import.meta.env.VITE_ADAPTER_SOROSWAP_ID ||
      "CD522NYPNL4B5UNRDXHQPMDZNFTOYPTV7UX5VIZGN2AFK52DFGKSETJX",
    soroswap_b:
      import.meta.env.VITE_ADAPTER_SOROSWAP_B_ID ||
      "CBAVW372WOXLSF4MIGD6ZEFFUOJIO2BYSRLWP6YRFGHRB2LLE7SIT76U",
    aquarius:
      import.meta.env.VITE_ADAPTER_AQUARIUS_ID ||
      "CDWYN6HSUUTVTS6JA3DC27QXCQQT5QSGEJZ7DUCWC55QJCMQJE7JUYBA",
  },
};

export const SCALE = 10_000_000;
export const INDEXER_URL = import.meta.env.VITE_INDEXER_URL || "";

export const VANE_ZAPPER_ID =
  import.meta.env.VITE_VANE_ZAPPER_ID ||
  "CBNNCQSF47VCBXU672TW6TZOBQQWM5I55JU33IY7NDMOZSAJDPXQBO2U";

export const SOROSWAP_ZAP_PAIRS: Record<string, string> = {
  "usdc-xlm": "CCBX3NZTCQLQFSPG7HBOKL4P2RVPOPVFHDNRTOSCCJWBTPL2GHEH7RQS",
  "xlm-usdc": "CCBX3NZTCQLQFSPG7HBOKL4P2RVPOPVFHDNRTOSCCJWBTPL2GHEH7RQS",
  "usdc-eur": "CDA3ZNR4KV2PDF7L7H2XBEOSFGUXUAAAJ2IKLNUSSOGOF33Z4YWMJPXI",
  "eur-usdc": "CDA3ZNR4KV2PDF7L7H2XBEOSFGUXUAAAJ2IKLNUSSOGOF33Z4YWMJPXI",
  "eur-xlm": "CBN4KOPLJLU5BV76APSVSY62ASNDJDYYXJU64URZDD2UZROLLON32FLY",
  "xlm-eur": "CBN4KOPLJLU5BV76APSVSY62ASNDJDYYXJU64URZDD2UZROLLON32FLY",
};

export function getZapPairId(fromVaultId: VaultId, toVaultId: VaultId): string | null {
  if (fromVaultId === toVaultId) return null;
  return SOROSWAP_ZAP_PAIRS[`${fromVaultId}-${toVaultId}`] || null;
}

export const NATIVE_XLM_TESTNET_SAC =
  "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

export type VaultId = "usdc" | "xlm" | "eur";

export interface VaultRegistryEntry {
  id: VaultId;
  routerId: string;
  assetId: string;
  assetSymbol: string;
  shareSymbol: string;
  vaultName: string;
  shareName: string;
  logoKey: "usdc" | "stellar" | "eur";
  unitPrefix: string;
}

export const VAULTS: Record<VaultId, VaultRegistryEntry> = {
  usdc: {
    id: "usdc",
    routerId:
      import.meta.env.VITE_VANE_USDC_ROUTER_ID ||
      "CD73FXRTJKUT6GWJXKETWBN4AVW7ONDFNLH7ASAXQDAYJHH22OJLDXHD",
    assetId:
      import.meta.env.VITE_VANE_USDC_ASSET_ID ||
      "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    assetSymbol: "USDC",
    shareSymbol: "vUSDC",
    vaultName: "Vane USDC Vault",
    shareName: "Vane Yield USDC",
    logoKey: "usdc",
    unitPrefix: "$",
  },
  xlm: {
    id: "xlm",
    routerId:
      import.meta.env.VITE_VANE_XLM_ROUTER_ID ||
      import.meta.env.VITE_VANE_ROUTER_ID ||
      "CCGE6SKW3CDJJVLDC4L4LMVGS63SUXL7TVURSZKRIBOPBJIJOELNDZTT",
    assetId:
      import.meta.env.VITE_VANE_XLM_ASSET_ID ||
      import.meta.env.VITE_VANE_ASSET_ID ||
      NATIVE_XLM_TESTNET_SAC,
    assetSymbol: "XLM",
    shareSymbol: "vXLM",
    vaultName: "Vane XLM Vault",
    shareName: "Vane Yield XLM",
    logoKey: "stellar",
    unitPrefix: "",
  },
  eur: {
    id: "eur",
    routerId:
      import.meta.env.VITE_VANE_EUR_ROUTER_ID ||
      "CCG5YFBVMQSB2LZWLF5VVIJWC5KQ2PZB7UB6BBN3ITNYMCPYT6VWFJWN",
    assetId:
      import.meta.env.VITE_VANE_EUR_ASSET_ID ||
      "CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ",
    assetSymbol: "EUR",
    shareSymbol: "vEUR",
    vaultName: "Vane EUR Vault",
    shareName: "Vane Yield EUR",
    logoKey: "eur",
    unitPrefix: "€",
  },
};

export const VAULT_LIST: VaultRegistryEntry[] = [VAULTS.usdc, VAULTS.xlm, VAULTS.eur];

export const VAULT_META =
  VANE_CONTRACTS.assetId === NATIVE_XLM_TESTNET_SAC
    ? {
        assetSymbol: "XLM",
        shareSymbol: "vXLM",
        vaultName: "Vane XLM Vault",
        shareName: "Vane Yield XLM",
      }
    : {
        assetSymbol: "USDC",
        shareSymbol: "vUSDC",
        vaultName: "Vane USDC Vault",
        shareName: "Vane Yield USDC",
      };
