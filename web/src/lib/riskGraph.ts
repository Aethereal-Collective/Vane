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
  executionMode: "live-cpi";
  grade: LetterGrade;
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
  executionMode: "live-cpi";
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
    name: "Blend v2.1 Pool",
    executionMode: "live-cpi",
    baseTier: 1,
    dependsOn: ["Blend v2.1 Core", "Reflector Oracle", "BLND v2.1 Backstop"],
    assetEntity: "XLM / USDC SAC",
    assetDetail: "Native Stellar SAC",
    protocolEntity: "Blend v2.1 Core",
    protocolDetail: "Live Soroban CPI lending pool",
    collateralEntity: "Isolated Reserve Pool",
    oracleEntity: "Reflector Network",
    oracleDetail: "Multi-source median feed",
    exitEntity: "Instant Buffer",
  },
  defindex: {
    protocolTag: "defindex",
    name: "DeFindex XLM Vault",
    executionMode: "live-cpi",
    baseTier: 1,
    dependsOn: ["PaltaLabs Vault", "Blend Strategy", "Stellar SAC"],
    assetEntity: "XLM / USDC SAC",
    assetDetail: "Native Stellar SAC",
    protocolEntity: "DeFindex Vault",
    protocolDetail: "Live Soroban CPI strategy vault",
    collateralEntity: "Vault Reserve Shares",
    oracleEntity: "On-Chain Share NAV",
    oracleDetail: "Verified vault accounting",
    exitEntity: "Instant Withdraw",
  },
  soroswap: {
    protocolTag: "soroswap",
    name: "Soroswap XLM/USDC LP",
    executionMode: "live-cpi",
    baseTier: 1,
    dependsOn: ["Soroswap Pair", "Circle USDC", "Stellar SAC"],
    assetEntity: "XLM / Circle USDC",
    assetDetail: "Dual liquid Stellar assets",
    protocolEntity: "Soroswap AMM",
    protocolDetail: "Live Soroban CPI pair LP",
    collateralEntity: "50/50 Constant-Product LP",
    oracleEntity: "Pool Reserves",
    oracleDetail: "Real-time AMM reserve ratio",
    exitEntity: "Instant LP Burn",
  },
  soroswap_b: {
    protocolTag: "soroswap_b",
    name: "Soroswap XLM/bUSDC LP",
    executionMode: "live-cpi",
    baseTier: 2,
    dependsOn: ["Soroswap Pair", "Blend USDC", "Stellar SAC"],
    assetEntity: "XLM / Blend USDC",
    assetDetail: "Dual liquid Stellar assets",
    protocolEntity: "Soroswap AMM",
    protocolDetail: "Live Soroban CPI pair LP",
    collateralEntity: "50/50 Constant-Product LP",
    oracleEntity: "Pool Reserves",
    oracleDetail: "Real-time AMM reserve ratio",
    exitEntity: "Instant LP Burn",
  },
  aquarius: {
    protocolTag: "aquarius",
    name: "Aquarius Stableswap LP",
    executionMode: "live-cpi",
    baseTier: 2,
    dependsOn: ["Aquarius Pool", "AQUA Rewards", "Stellar SAC"],
    assetEntity: "XLM Stableswap Pool",
    assetDetail: "Native Stellar liquidity",
    protocolEntity: "Aquarius AMM",
    protocolDetail: "Live Soroban CPI stableswap",
    collateralEntity: "Aquarius Stableswap LP",
    oracleEntity: "Pool Invariant",
    oracleDetail: "Stableswap invariant pricing",
    exitEntity: "Instant Single-Coin Exit",
  },
};

function computeDynamicGrade(
  tier: number,
  utilBps?: number,
  backstopBps?: number,
  status?: string
): LetterGrade {
  if (status === "Impaired" || status === "Removed") {
    return "C";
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
  if (score >= 92) return "A+";
  if (score >= 85) return "A";
  if (score >= 78) return "A-";
  if (score >= 70) return "B+";
  if (score >= 60) return "B";
  if (score >= 48) return "C+";
  return "C";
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
  // Only Blend reports these live. Other adapters store a curator estimate, which must not move a grade.
  const live = topo.protocolTag === "blend";
  const utilizationBps = live ? venue.utilizationBps : undefined;
  const backstopBps = live ? venue.backstopBps : undefined;
  const grade = computeDynamicGrade(tier, utilizationBps, backstopBps, venue.status);
  const backstopDetail =
    typeof backstopBps === "number"
      ? `${(backstopBps / 100).toFixed(2)}% live backstop coverage`
      : live
        ? "Live on-chain backstop"
        : "No backstop";
  const exitDetail =
    typeof utilizationBps === "number"
      ? `${(utilizationBps / 100).toFixed(1)}% live util (${formatLiveUsdCompact(venue.poolTvlUsd)})`
      : "Tested before each funding";

  return {
    protocolTag: topo.protocolTag,
    name: venue.name || topo.name,
    executionMode: topo.executionMode,
    grade,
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

export function gradeBadgeVariant(grade: LetterGrade): "positive" | "warning" | "danger" {
  if (grade.startsWith("A")) return "positive";
  if (grade.startsWith("B")) return "warning";
  return "danger";
}
