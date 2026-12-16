export type VaneNetwork = "testnet" | "mainnet";

export interface VaneSdkConfig {
  network: VaneNetwork;
  routerId: string;
  rpcUrl?: string;
  partnerId?: number;
}

export interface VaultState {
  asset: string;
  paused: boolean;
  totalAssets: bigint;
  idleAssets: bigint;
  totalShares: bigint;
  sharePrice: bigint;
  highWaterMark: bigint;
  performanceFeeBps: number;
  idleBufferBps: number;
  adapterCount: number;
  totalFeesMinted: bigint;
  lastRebalanceTs: number;
}

export interface AdapterConfig {
  adapter: string;
  status: string;
  maxAllocationBps: number;
  maxAbsoluteCap: bigint;
  riskTier: number;
  maxUtilBps: number;
}

export interface UserPosition {
  shares: bigint;
  pendingRedeemShares: bigint;
  costBasisAssets: bigint;
  currentValueAssets: bigint;
  unrealizedPnlAssets: bigint;
}

export interface WidgetOptions {
  baseUrl?: string;
  partnerId: number;
  theme?: "dark" | "light";
  defaultAmount?: number;
  compact?: boolean;
}
