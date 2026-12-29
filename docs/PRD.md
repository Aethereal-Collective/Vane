# PRD: Vane (Curated Cross-Protocol Yield Router on Stellar)

## 1. Problem
Stablecoin and RWA liquidity on Stellar is fragmented across isolated lending pools (Blend), single-vault strategies (DeFindex), and fixed-rate/RWA venues (Spectra). Depositors face three recurring problems:
1. Rates shift constantly across pools as utilization changes, leaving idle or suboptimal capital.
2. Risk is opaque: pool utilization spikes, low backstop coverage, or issuer asset flags (`clawback`/`freeze`) are buried in raw Soroban contract state.
3. Moving balances manually across protocols requires constant monitoring and multiple transactions.

**Main user:** an XLM holder who wants yield without checking pool utilization every day. **Second user:** a wallet that wants to offer that yield without writing its own risk checks.

**Promise:** Vane only puts money where it has just proved it can get it back out.

## 2. Solution
`Vane` is a non-custodial, curated cross-protocol Yield Router and transparent Risk Engine on Stellar Soroban (Protocol 30 "Bell"):
- **Single-Asset Deposit, Multi-Venue Routing:** Users deposit USDC (or XLM) once into a Vane Vault and receive proportional vault shares.
- **Transparent On-Chain Risk Labels:** Every connected venue is scored on-chain and in the UI across four objective dimensions: Utilization Health, Backstop/Insurance Coverage, Liquidity Exit Profile (instant vs fixed-term), and Stellar Asset Flags. Venues display crisp risk tiers (`TIER A / LOW`, `TIER B / MODERATE`, `TIER C / ELEVATED`) with the exact underlying numbers.
- **Risk-Capped Automated Rebalancing:** Allocators rebalance funds toward the highest risk-adjusted APY strictly within Curator-enforced relative (`max_allocation_bps`) and absolute (`max_absolute_cap`) limits.
- **Exit Rehearsal:** Before funding a venue, the contract deposits, withdraws everything, measures the result and rolls it all back. Below 99% the venue gets nothing.
- **Product focus:** vXLM (Blend and DeFindex first) is the main product. vUSDC and vEUR hold two-asset pools only and are labelled experimental.
- **Fair High-Water Mark Economics:** 0% deposit/withdraw fees, 0% management fee, and a 10% High-Water Mark performance fee charged exclusively on new net yield (split 70% Curator / 30% Protocol Treasury).

## 3. Core User Flows
1. **Inspect Live Stellar Yield & Risk Matrix:** Any visitor views live APY, TVL, utilization, backstop ratio, and transparent risk breakdown across Stellar yield venues (Blend, DeFindex, Fixed-Rate RWA/Spectra).
2. **Deposit & Mint Vault Shares:** User connects Stellar wallet (Varial / Freighter via Stellar Wallets Kit), deposits USDC into Vane, and receives shares backed by diversified, risk-capped strategies.
3. **Simulate & Execute Rebalance:** Allocator (or public rebalance trigger within policy) shifts liquidity from a lower-yield or over-utilized venue to a healthier, higher-yield venue, verified on-chain.
4. **Instant Withdraw:** User burns shares to withdraw principal plus accrued yield, served from the idle liquidity buffer first and pulled atomically from active adapters as needed.
5. **Emergency Guardian Protection:** Guardian can immediately mark a degraded venue `Impaired`, halt deposits into it, and unwind liquidity back to the vault safely.
