export type NetworkMode = "testnet" | "mainnet";

export const NETWORK_CONFIG = {
  testnet: {
    name: "Stellar Testnet",
    rpcUrl: "https://soroban-testnet.stellar.org",
    horizonUrl: "https://horizon-testnet.stellar.org",
    networkPassphrase: "Test SDF Network ; September 2015",
    explorerTxBase: "https://stellar.expert/explorer/testnet/tx/",
    explorerContractBase: "https://stellar.expert/explorer/testnet/contract/",
    usdcContract: import.meta.env.VITE_ASSET_CONTRACT_ID || "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    blendPool: "CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF",
    defindexVault: "CBMVK2JK6NTOT2O4HNQAIQFJY232BHKGLIMXDVQVHIIZKDACXDFZDWHN",
  },
  mainnet: {
    name: "Stellar Mainnet",
    rpcUrl: "https://mainnet.sorobanrpc.com",
    horizonUrl: "https://horizon.stellar.org",
    networkPassphrase: "Public Global Stellar Network ; September 2015",
    explorerTxBase: "https://stellar.expert/explorer/public/tx/",
    explorerContractBase: "https://stellar.expert/explorer/public/contract/",
    usdcContract: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
    blendPool: "CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD",
    defindexVault: "CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS",
  },
} as const;

export const VANE_CONTRACTS = {
  routerId: import.meta.env.VITE_VANE_ROUTER_ID || "",
  assetId: import.meta.env.VITE_VANE_ASSET_ID || "",
  adapters: {
    blend: import.meta.env.VITE_ADAPTER_BLEND_ID || "",
    defindex: import.meta.env.VITE_ADAPTER_DEFINDEX_ID || "",
    spectra: import.meta.env.VITE_ADAPTER_SPECTRA_ID || "",
    curve: import.meta.env.VITE_ADAPTER_CURVE_ID || "",
    templar: import.meta.env.VITE_ADAPTER_TEMPLAR_ID || "",
    xoxno: import.meta.env.VITE_ADAPTER_XOXNO_ID || "",
    aquarius: import.meta.env.VITE_ADAPTER_AQUARIUS_ID || "",
    soroswap: import.meta.env.VITE_ADAPTER_SOROSWAP_ID || "",
    zenex: import.meta.env.VITE_ADAPTER_ZENEX_ID || "",
    axis: import.meta.env.VITE_ADAPTER_AXIS_ID || "",
  },
};

export const SCALE = 10_000_000;
export const INDEXER_URL = import.meta.env.VITE_INDEXER_URL || "";
