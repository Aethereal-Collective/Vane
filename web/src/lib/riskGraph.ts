export type LetterGrade = "A+" | "A" | "A-" | "B+" | "B" | "C+" | "C";

export interface DependencyNode {
  layer: "Asset" | "Protocol" | "Collateral" | "Oracle" | "Exit";
  entity: string;
  grade: LetterGrade;
  detail: string;
}

export interface ProtocolRiskProfile {
  protocolTag: string;
  name: string;
  executionMode: "live-cpi" | "testnet-sandbox";
  grade: LetterGrade;
  lossProbBps: number;
  dependsOn: string[];
  stack: DependencyNode[];
  closedLoop: {
    receiverVaultOnly: boolean;
    zeroApprovalReset: boolean;
    noArbitraryCalls: boolean;
    rollingPriceAnchor: boolean;
  };
}

export interface LiveVenueTelemetry {
  protocolTag: string;
  name?: string;
  riskTier?: number;
  utilizationBps?: number;
  maxUtilBps?: number;
  backstopBps?: number;
  maxAllocationBps?: number;
  status?: string;
  poolTvlUsd?: number | null;
}

interface VenueTopology {
  protocolTag: string;
  name: string;
  executionMode: "live-cpi" | "testnet-sandbox";
  baseTier: 1 | 2 | 3;
  dependsOn: string[];
  assetEntity: string;
  assetDetail: string;
  protocolEntity: string;
  protocolDetail: string;
  collateralEntity: string;
  oracleEntity: string;
  oracleDetail: string;
  exitEntity: string;
}

const VENUE_TOPOLOGY: Record<string, VenueTopology> = {
  blend: {
    protocolTag: "blend",
    name: "Blend FixedV2 Pool",
    executionMode: "live-cpi",
    baseTier: 1,
    dependsOn: ["Circle USDC", "Reflector Oracle", "BLND Backstop"],
    assetEntity: "USDC (Circle)",
    assetDetail: "1:1 reserve-backed issuer",
    protocolEntity: "Blend V2 Core",
    protocolDetail: "Live Soroban CPI lending pool",
    collateralEntity: "Isolated Reserve Pool",
    oracleEntity: "Reflector Network",
    oracleDetail: "Multi-source median feed",
    exitEntity: "Instant Buffer",
  },
  templar: {
    protocolTag: "templar",
    name: "Templar Precept Lending",
    executionMode: "testnet-sandbox",
    baseTier: 1,
    dependsOn: ["Circle USDC", "Pyth / Reflector", "Institutional Vault"],
    assetEntity: "USDC (Circle)",
    assetDetail: "1:1 reserve-backed issuer",
    protocolEntity: "Templar Precept",
    protocolDetail: "Testnet sandbox reserve adapter",
    collateralEntity: "Treasuries + Majors",
    oracleEntity: "Pyth + Reflector",
    oracleDetail: "Dual-oracle median guard",
    exitEntity: "Instant Liquidity",
  },
  curve: {
    protocolTag: "curve",
    name: "Curve Stable Pool",
    executionMode: "testnet-sandbox",
    baseTier: 1,
    dependsOn: ["Circle USDC", "EURC", "USDT0"],
    assetEntity: "USDC / EURC / USDT0",
    assetDetail: "Regulated fiat stablecoins",
    protocolEntity: "Curve StableSwap",
    protocolDetail: "Testnet sandbox reserve adapter",
    collateralEntity: "3-Pool Pegged Basket",
    oracleEntity: "Internal EMA",
    oracleDetail: "Manipulation-resistant peg EMA",
    exitEntity: "Instant Swap/LP",
  },
  xoxno: {
    protocolTag: "xoxno",
    name: "XOXNO Lending Hub",
    executionMode: "testnet-sandbox",
    baseTier: 1,
    dependsOn: ["Circle USDC", "Curve Stellar", "Position NFTs"],
    assetEntity: "USDC (Circle)",
    assetDetail: "1:1 reserve-backed issuer",
    protocolEntity: "XOXNO Hub-Spoke",
    protocolDetail: "Testnet sandbox reserve adapter",
    collateralEntity: "Multi-Asset Basket",
    oracleEntity: "Reflector + RedStone",
    oracleDetail: "Freshness-checked feeds",
    exitEntity: "Instant Hub Exit",
  },
  defindex: {
    protocolTag: "defindex",
    name: "DeFindex Autocompound Vault",
    executionMode: "testnet-sandbox",
    baseTier: 1,
    dependsOn: ["Blend V2", "Soroswap", "Circle USDC"],
    assetEntity: "USDC (Circle)",
    assetDetail: "1:1 reserve-backed issuer",
    protocolEntity: "DeFindex Strategy",
    protocolDetail: "Testnet sandbox reserve adapter",
    collateralEntity: "Underlying Blend LP",
    oracleEntity: "On-Chain Share NAV",
    oracleDetail: "Verified adapter accounting",
    exitEntity: "Instant Withdraw",
  },
  spectra: {
    protocolTag: "spectra",
    name: "Spectra Fixed-Rate RWA",
    executionMode: "testnet-sandbox",
    baseTier: 2,
    dependsOn: ["deJTRSY T-Bills", "Circle USDC", "Maturity Pool"],
    assetEntity: "USDC / deJTRSY",
    assetDetail: "Tokenized T-Bill principal",
    protocolEntity: "Spectra PT/YT",
    protocolDetail: "Testnet sandbox reserve adapter",
    collateralEntity: "US Treasury RWA",
    oracleEntity: "Curve + NAV Feed",
    oracleDetail: "Term-decay pricing",
    exitEntity: "Fixed-Term AMM",
  },
  soroswap: {
    protocolTag: "soroswap",
    name: "Soroswap Stable LP",
    executionMode: "testnet-sandbox",
    baseTier: 2,
    dependsOn: ["Circle USDC", "EURC", "AMM Router"],
    assetEntity: "USDC / EURC",
    assetDetail: "Dual fiat stablecoins",
    protocolEntity: "Soroswap AMM",
    protocolDetail: "Testnet sandbox reserve adapter",
    collateralEntity: "50/50 Stable LP",
    oracleEntity: "TWAP Reserves",
    oracleDetail: "Pool reserve ratio",
    exitEntity: "Instant LP Burn",
  },
  aquarius: {
    protocolTag: "aquarius",
    name: "Aquarius Stable LP",
    executionMode: "testnet-sandbox",
    baseTier: 2,
    dependsOn: ["Circle USDC", "AQUA Rewards", "Stellar AMM"],
    assetEntity: "USDC Stable Pool",
    assetDetail: "Native Stellar liquidity",
    protocolEntity: "Aquarius AMM",
    protocolDetail: "Testnet sandbox reserve adapter",
    collateralEntity: "Stablecoin Pair",
    oracleEntity: "SDEX + AMM Feed",
    oracleDetail: "Cross-venue price check",
    exitEntity: "Instant LP Exit",
  },
  zenex: {
    protocolTag: "zenex",
    name: "Zenex Perps Vault",
    executionMode: "testnet-sandbox",
    baseTier: 3,
    dependsOn: ["Circle USDC", "Trader PnL", "Pyth Perps"],
    assetEntity: "USDC Margin",
    assetDetail: "1:1 reserve-backed issuer",
    protocolEntity: "Zenex Perpetuals",
    protocolDetail: "Testnet sandbox reserve adapter",
    collateralEntity: "Trader Counterparty",
    oracleEntity: "Pyth Low-Latency",
    oracleDetail: "Sub-second perp marks",
    exitEntity: "Queued Epoch",
  },
  axis: {
    protocolTag: "axis",
    name: "AXIS Orderbook Vault",
    executionMode: "testnet-sandbox",
    baseTier: 3,
    dependsOn: ["Circle USDC", "CLOB Makers", "Reflector"],
    assetEntity: "USDC Quote",
    assetDetail: "1:1 reserve-backed issuer",
    protocolEntity: "AXIS Orderbook",
    protocolDetail: "Testnet sandbox reserve adapter",
    collateralEntity: "Market-Maker Inventory",
    oracleEntity: "Reflector Mid",
    oracleDetail: "Orderbook mid-price",
    exitEntity: "Queued Epoch",
  },
};

function computeDynamicGrade(
  tier: number,
  utilBps?: number,
  backstopBps?: number,
  status?: string
): { grade: LetterGrade; lossProbBps: number } {
  if (status === "Impaired" || status === "Removed") {
    return { grade: "C", lossProbBps: 250 };
  }
  let score = tier === 1 ? 90 : tier === 2 ? 75 : 55;
  if (typeof utilBps === "number") {
    if (utilBps > 9000) score -= 18;
    else if (utilBps > 8000) score -= 8;
  }
  if (typeof backstopBps === "number") {
    if (backstopBps >= 1800) score += 5;
    else if (backstopBps < 500) score -= 10;
  }
  if (score >= 92) return { grade: "A+", lossProbBps: 14 };
  if (score >= 85) return { grade: "A", lossProbBps: 19 };
  if (score >= 78) return { grade: "A-", lossProbBps: 26 };
  if (score >= 70) return { grade: "B+", lossProbBps: 42 };
  if (score >= 60) return { grade: "B", lossProbBps: 65 };
  if (score >= 48) return { grade: "C+", lossProbBps: 105 };
  return { grade: "C", lossProbBps: 150 };
}

function formatLiveUsdCompact(tvl: number | null | undefined): string {
  if (tvl === null || tvl === undefined || !Number.isFinite(tvl) || tvl <= 0) {
    return "Live on-chain state";
  }
  if (tvl >= 1_000_000) return `$${(tvl / 1_000_000).toFixed(2)}M DeFiLlama TVL`;
  if (tvl >= 1_000) return `$${(tvl / 1_000).toFixed(1)}K DeFiLlama TVL`;
  return `$${tvl.toFixed(0)} DeFiLlama TVL`;
}

export function buildLiveRiskProfile(venue: LiveVenueTelemetry): ProtocolRiskProfile {
  const key = venue.protocolTag.toLowerCase();
  const topo = VENUE_TOPOLOGY[key] ?? VENUE_TOPOLOGY.blend;
  const tier = venue.riskTier ?? topo.baseTier;
  const { grade, lossProbBps } = computeDynamicGrade(
    tier,
    venue.utilizationBps,
    venue.backstopBps,
    venue.status
  );
  const backstopDetail =
    typeof venue.backstopBps === "number"
      ? `${(venue.backstopBps / 100).toFixed(2)}% live backstop coverage`
      : "Live on-chain backstop";
  const exitDetail =
    typeof venue.utilizationBps === "number"
      ? `${(venue.utilizationBps / 100).toFixed(1)}% live util (${formatLiveUsdCompact(venue.poolTvlUsd)})`
      : formatLiveUsdCompact(venue.poolTvlUsd);

  return {
    protocolTag: topo.protocolTag,
    name: venue.name || topo.name,
    executionMode: topo.executionMode,
    grade,
    lossProbBps,
    dependsOn: topo.dependsOn,
    stack: [
      { layer: "Asset", entity: topo.assetEntity, grade: "A+", detail: topo.assetDetail },
      {
        layer: "Protocol",
        entity: topo.protocolEntity,
        grade: tier === 1 ? "A" : tier === 2 ? "B+" : "B",
        detail: topo.protocolDetail,
      },
      { layer: "Collateral", entity: topo.collateralEntity, grade, detail: backstopDetail },
      {
        layer: "Oracle",
        entity: topo.oracleEntity,
        grade: tier === 1 ? "A" : "B+",
        detail: topo.oracleDetail,
      },
      { layer: "Exit", entity: topo.exitEntity, grade, detail: exitDetail },
    ],
    closedLoop: {
      receiverVaultOnly: true,
      zeroApprovalReset: true,
      noArbitraryCalls: true,
      rollingPriceAnchor: true,
    },
  };
}

export const RISK_GRAPH_PROFILES: Record<string, ProtocolRiskProfile> = Object.fromEntries(
  Object.keys(VENUE_TOPOLOGY).map((tag) => [tag, buildLiveRiskProfile({ protocolTag: tag })])
);

export function getRiskProfile(
  protocolTag: string,
  liveVenue?: LiveVenueTelemetry
): ProtocolRiskProfile {
  if (liveVenue) {
    return buildLiveRiskProfile(liveVenue);
  }
  const key = protocolTag.toLowerCase();
  return RISK_GRAPH_PROFILES[key] ?? RISK_GRAPH_PROFILES.blend;
}
