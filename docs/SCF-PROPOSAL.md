# Vane: Stellar Community Fund (SCF) Grant Proposal

## 1. Project Summary
**Vane** is an institutional-grade, non-custodial curated USDC yield router on Stellar Soroban (Protocol 30). Users deposit USDC once and receive `vUSDC`, a composable SEP-41 yield-bearing vault token whose share price appreciates automatically as Vane's Curator-governed risk engine allocates capital across audited Stellar yield venues using diminishing-marginal-APY water-filling optimization.

## 2. Problem & Solution on Stellar
- **Fragmented Yield & Manual Rebalancing:** Stellar DeFi now spans lending pools (Blend, Templar, XOXNO), stablecoin AMMs (Curve, Soroswap, Aquarius), autocompounders (DeFindex), and RWA/orderbook vaults (Spectra, Zenex, AXIS). Retail and treasury depositors cannot continuously monitor utilization spikes, backstop coverage, or APY compression across 10 venues.
- **Vane's Architecture:**
  - **Single-Asset Curated Vault (`vane-router`):** Holds a configurable 10% instant liquidity buffer, enforces per-venue relative/absolute caps and max utilization bounds, and mints `vUSDC` (`decimals = 7`, SEP-41 compliant).
  - **Institutional Security Primitives:**
    - `TrackedIdleAssets` accounting + `VIRTUAL_OFFSET` to neutralize first-depositor donation/inflation attacks.
    - Weighted `ProfitUnlockPeriod` (`6h` linear unlock) to neutralize harvest sandwiching.
    - Asymmetric timelock (`24h` delay for cap hikes and un-impairment; `0s` instant cuts and `force_mark_impaired` Guardian isolation).
    - Rolling `AnchorSharePrice` circuit breaker (`+/-5%` auto-pause) + `MaxRebalanceSlippageBps` (`0.50%`) + `HighWaterMark` 10% performance fee (70% Curator / 30% Protocol Treasury).
  - **Partner Gateway & Composability:** `deposit_with_partner`, `withdraw_min`, `preview_deposit`, `preview_redeem`, on-chain `UserCostBasis` P&L tracking, and `@vane/sdk` for wallets and fintechs.

## 3. Live Testnet Proof & Engineering Readiness
- **VaneRouter (Testnet):** `CCSONVVM4CP2762BDYWJIBLOJV2DM7SGCNWW6Z3UVNFQ6OWUDF4ZOG6B`
- **Automated Test Suite:** 60 Rust unit, E2E, and adversarial exploit-regression tests (`57` in `vane-router` + `3` in `vane-adapter-blend`) + Vitest suites across `web`, `@vane/sdk`, `@vane/cli`, `@vane/keeper`, and `@vane/indexer`.
- **Real Protocol Adapter #1:** `vane-adapter-blend` implemented against Blend V2 `submit`, `get_positions`, and `get_reserve` (`b_rate` 1e12 precision) with reward-token (`BLND`) sweep support.

## 4. Milestones & Deliverables (12 Weeks)
1. **Milestone 1 (Weeks 1-4): Production Protocol Adapters & Live Testnet Beta**
   - Deploy `vane-adapter-blend` against official Blend Testnet V2 pool, plus `vane-adapter-defindex` and `vane-adapter-aquarius`.
   - Deploy `vane-keeper` (15-min cron) and `vane-indexer` (Cloudflare D1 hourly snapshots) for public 30D historical APY/share-price charts.
2. **Milestone 2 (Weeks 5-8): External Third-Party Security Audit & Bug Bounty**
   - Complete formal Soroban audit of `vane-router` and all production adapters with an established Soroban audit firm (OtterSec / Veridise / Certora).
   - Remediate all audit findings, publish full audit report, and launch Immunefi-style bug bounty.
3. **Milestone 3 (Weeks 9-12): Mainnet Launch with 3-of-5 Multisig & Partner Integrations**
   - Deploy on Stellar Mainnet with Circle USDC (`CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75`) and hardware-wallet multisig separation (`Owner`, `Curator`, `Guardian`, `Allocator`).
   - Onboard initial Stellar wallet partners via `@vane/sdk` (`partner_id` attribution) and reach `$2M+` curated TVL.

## 5. Requested Grant Budget Allocation
- **External Smart Contract Security Audit (`vane-router` + 3 production adapters):** 55%
- **Protocol Engineering (Blend/DeFindex/Aquarius adapters, Keeper, Indexer):** 25%
- **Mainnet Infrastructure, Monitoring & Public Bug Bounty Seed:** 20%

## 6. Official Channels
- Website: https://aethereal.top/
- Discord: https://discord.com/aethereal
- X: https://x.com/aethereal_co
- YouTube: https://www.youtube.com/@æthereal_co
