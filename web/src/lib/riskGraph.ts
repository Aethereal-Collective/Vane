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
  grade: LetterGrade;
  lossProbBps: number; // Annualized severe-loss probability in bps (10 bps = 0.10%)
  dependsOn: string[];
  stack: DependencyNode[];
  closedLoop: {
    receiverVaultOnly: boolean;
    zeroApprovalReset: boolean;
    noArbitraryCalls: boolean;
    rollingPriceAnchor: boolean;
  };
}

export const RISK_GRAPH_PROFILES: Record<string, ProtocolRiskProfile> = {
  blend: {
    protocolTag: "blend",
    name: "Blend FixedV2 Pool",
    grade: "A",
    lossProbBps: 18,
    dependsOn: ["Circle USDC", "Reflector Oracle", "BLND Backstop"],
    stack: [
      { layer: "Asset", entity: "USDC (Circle)", grade: "A+", detail: "1:1 reserve-backed issuer" },
      { layer: "Protocol", entity: "Blend V2 Core", grade: "A", detail: "Isolated lending pools, audited" },
      { layer: "Collateral", entity: "USDC / EURC / Majors", grade: "A", detail: "Over-collateralized + 18.5% backstop" },
      { layer: "Oracle", entity: "Reflector Network", grade: "A-", detail: "Multi-source median feed" },
      { layer: "Exit", entity: "Instant Buffer", grade: "A", detail: "64% util <= 90% hard cap" },
    ],
    closedLoop: { receiverVaultOnly: true, zeroApprovalReset: true, noArbitraryCalls: true, rollingPriceAnchor: true },
  },
  templar: {
    protocolTag: "templar",
    name: "Templar Precept Lending",
    grade: "A",
    lossProbBps: 20,
    dependsOn: ["Circle USDC", "Pyth / Reflector", "Institutional Vault"],
    stack: [
      { layer: "Asset", entity: "USDC (Circle)", grade: "A+", detail: "1:1 reserve-backed issuer" },
      { layer: "Protocol", entity: "Templar Precept", grade: "A", detail: "Institutional isolated markets" },
      { layer: "Collateral", entity: "Treasuries + Majors", grade: "A", detail: "19.0% backstop coverage" },
      { layer: "Oracle", entity: "Pyth + Reflector", grade: "A", detail: "Dual-oracle median guard" },
      { layer: "Exit", entity: "Instant Liquidity", grade: "A", detail: "58% util <= 90% hard cap" },
    ],
    closedLoop: { receiverVaultOnly: true, zeroApprovalReset: true, noArbitraryCalls: true, rollingPriceAnchor: true },
  },
  curve: {
    protocolTag: "curve",
    name: "Curve Stable Pool",
    grade: "A",
    lossProbBps: 16,
    dependsOn: ["Circle USDC", "EURC", "USDT0"],
    stack: [
      { layer: "Asset", entity: "USDC / EURC / USDT0", grade: "A", detail: "Regulated fiat stablecoins" },
      { layer: "Protocol", entity: "Curve StableSwap", grade: "A+", detail: "Battle-tested invariant math" },
      { layer: "Collateral", entity: "3-Pool Pegged Basket", grade: "A", detail: "Zero volatile collateral" },
      { layer: "Oracle", entity: "Internal EMA", grade: "A", detail: "Manipulation-resistant peg EMA" },
      { layer: "Exit", entity: "Instant Swap/LP", grade: "A", detail: "$12.0M pool depth" },
    ],
    closedLoop: { receiverVaultOnly: true, zeroApprovalReset: true, noArbitraryCalls: true, rollingPriceAnchor: true },
  },
  xoxno: {
    protocolTag: "xoxno",
    name: "XOXNO Lending Hub",
    grade: "A-",
    lossProbBps: 28,
    dependsOn: ["Circle USDC", "Curve Stellar", "Position NFTs"],
    stack: [
      { layer: "Asset", entity: "USDC (Circle)", grade: "A+", detail: "1:1 reserve-backed issuer" },
      { layer: "Protocol", entity: "XOXNO Hub-Spoke", grade: "A-", detail: "Shared liquidity lending hub" },
      { layer: "Collateral", entity: "Multi-Asset Basket", grade: "A-", detail: "17.5% backstop coverage" },
      { layer: "Oracle", entity: "Reflector + RedStone", grade: "A-", detail: "Freshness-checked feeds" },
      { layer: "Exit", entity: "Instant Hub Exit", grade: "A-", detail: "55% util <= 90% cap" },
    ],
    closedLoop: { receiverVaultOnly: true, zeroApprovalReset: true, noArbitraryCalls: true, rollingPriceAnchor: true },
  },
  defindex: {
    protocolTag: "defindex",
    name: "DeFindex Autocompound Vault",
    grade: "A-",
    lossProbBps: 24,
    dependsOn: ["Blend V2", "Soroswap", "Circle USDC"],
    stack: [
      { layer: "Asset", entity: "USDC (Circle)", grade: "A+", detail: "1:1 reserve-backed issuer" },
      { layer: "Protocol", entity: "DeFindex Strategy", grade: "A-", detail: "Automated yield compounding" },
      { layer: "Collateral", entity: "Underlying Blend LP", grade: "A", detail: "24.0% vault backstop" },
      { layer: "Oracle", entity: "On-Chain Share NAV", grade: "A-", detail: "Verified adapter accounting" },
      { layer: "Exit", entity: "Instant Withdraw", grade: "A", detail: "51% util <= 90% cap" },
    ],
    closedLoop: { receiverVaultOnly: true, zeroApprovalReset: true, noArbitraryCalls: true, rollingPriceAnchor: true },
  },
  spectra: {
    protocolTag: "spectra",
    name: "Spectra Fixed-Rate RWA",
    grade: "B+",
    lossProbBps: 42,
    dependsOn: ["deJTRSY T-Bills", "Circle USDC", "Maturity Pool"],
    stack: [
      { layer: "Asset", entity: "USDC / deJTRSY", grade: "A-", detail: "Tokenized T-Bill principal" },
      { layer: "Protocol", entity: "Spectra PT/YT", grade: "B+", detail: "Fixed-rate yield tokenization" },
      { layer: "Collateral", entity: "US Treasury RWA", grade: "A", detail: "Sovereign debt backing" },
      { layer: "Oracle", entity: "Curve + NAV Feed", grade: "B+", detail: "Term-decay pricing" },
      { layer: "Exit", entity: "Fixed-Term AMM", grade: "B", detail: "Slippage above 12% cap" },
    ],
    closedLoop: { receiverVaultOnly: true, zeroApprovalReset: true, noArbitraryCalls: true, rollingPriceAnchor: true },
  },
  soroswap: {
    protocolTag: "soroswap",
    name: "Soroswap Stable LP",
    grade: "B+",
    lossProbBps: 48,
    dependsOn: ["Circle USDC", "EURC", "AMM Router"],
    stack: [
      { layer: "Asset", entity: "USDC / EURC", grade: "A", detail: "Dual fiat stablecoins" },
      { layer: "Protocol", entity: "Soroswap AMM", grade: "B+", detail: "Native Soroban DEX" },
      { layer: "Collateral", entity: "50/50 Stable LP", grade: "B+", detail: "13.5% backstop coverage" },
      { layer: "Oracle", entity: "TWAP Reserves", grade: "B+", detail: "Pool reserve ratio" },
      { layer: "Exit", entity: "Instant LP Burn", grade: "B+", detail: "$4.5M pool depth" },
    ],
    closedLoop: { receiverVaultOnly: true, zeroApprovalReset: true, noArbitraryCalls: true, rollingPriceAnchor: true },
  },
  aquarius: {
    protocolTag: "aquarius",
    name: "Aquarius Stable LP",
    grade: "B+",
    lossProbBps: 46,
    dependsOn: ["Circle USDC", "AQUA Rewards", "Stellar AMM"],
    stack: [
      { layer: "Asset", entity: "USDC Stable Pool", grade: "A", detail: "Native Stellar liquidity" },
      { layer: "Protocol", entity: "Aquarius AMM", grade: "B+", detail: "Governed liquidity layer" },
      { layer: "Collateral", entity: "Stablecoin Pair", grade: "B+", detail: "14.0% backstop coverage" },
      { layer: "Oracle", entity: "SDEX + AMM Feed", grade: "B+", detail: "Cross-venue price check" },
      { layer: "Exit", entity: "Instant LP Exit", grade: "B+", detail: "$7.5M pool depth" },
    ],
    closedLoop: { receiverVaultOnly: true, zeroApprovalReset: true, noArbitraryCalls: true, rollingPriceAnchor: true },
  },
  zenex: {
    protocolTag: "zenex",
    name: "Zenex Perps Vault",
    grade: "C+",
    lossProbBps: 115,
    dependsOn: ["Circle USDC", "Trader PnL", "Pyth Perps"],
    stack: [
      { layer: "Asset", entity: "USDC Margin", grade: "A+", detail: "1:1 reserve-backed issuer" },
      { layer: "Protocol", entity: "Zenex Perpetuals", grade: "B", detail: "Counterparty LP vault" },
      { layer: "Collateral", entity: "Trader Counterparty", grade: "C+", detail: "11.0% backstop, PnL variance" },
      { layer: "Oracle", entity: "Pyth Low-Latency", grade: "B+", detail: "Sub-second perp marks" },
      { layer: "Exit", entity: "Queued Epoch", grade: "C+", detail: "Capped strictly at 6%" },
    ],
    closedLoop: { receiverVaultOnly: true, zeroApprovalReset: true, noArbitraryCalls: true, rollingPriceAnchor: true },
  },
  axis: {
    protocolTag: "axis",
    name: "AXIS Orderbook Vault",
    grade: "C+",
    lossProbBps: 105,
    dependsOn: ["Circle USDC", "CLOB Makers", "Reflector"],
    stack: [
      { layer: "Asset", entity: "USDC Quote", grade: "A+", detail: "1:1 reserve-backed issuer" },
      { layer: "Protocol", entity: "AXIS Orderbook", grade: "B", detail: "On-chain CLOB vault" },
      { layer: "Collateral", entity: "Market-Maker Inventory", grade: "C+", detail: "12.0% backstop, spread risk" },
      { layer: "Oracle", entity: "Reflector Mid", grade: "B+", detail: "Orderbook mid-price" },
      { layer: "Exit", entity: "Queued Epoch", grade: "C+", detail: "Capped strictly at 5%" },
    ],
    closedLoop: { receiverVaultOnly: true, zeroApprovalReset: true, noArbitraryCalls: true, rollingPriceAnchor: true },
  },
};

export function getRiskProfile(protocolTag: string): ProtocolRiskProfile {
  const key = protocolTag.toLowerCase();
  return RISK_GRAPH_PROFILES[key] ?? RISK_GRAPH_PROFILES.blend;
}
