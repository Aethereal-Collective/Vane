# Cross-Chain Yield Router Benchmark & Stellar Ecosystem Research

## 1. Reference Protocols From Other Chains

### Morpho Vaults V2 / MetaMorpho (Ethereum & Base)
- **Docs:** `https://docs.morpho.org`
- **Business Model:** Performance fee on generated yield (protocol max 50%, market norm 5% to 15%) + optional management fee (max 5%/yr). B2B2C curation marketplace where risk teams (Gauntlet, Steakhouse, RE7) curate vaults.
- **Adopted Patterns:** 4-role separation (`Owner`, `Curator`, `Allocator`, `Guardian/Sentinel`), Universal Adapter model (`realAssets()`), Absolute & Relative allocation caps, and emergency veto without timelock.

### Kamino Earn Vaults (Solana)
- **Docs:** `https://docs.kamino.finance`
- **Business Model:** Curator-managed lending vaults charging **High-Water Mark (HWM) performance fees** strictly on share-price gains above the highest historical mark (never taxing principal or drawdown recovery).
- **Adopted Patterns:** High-Water Mark fee accounting, whitelisted reserves, and idle liquidity buffers for instant user withdrawals.

### Yearn Finance V3 (Ethereum & Multi-Chain)
- **Docs:** `https://docs.yearn.fi`
- **Business Model:** Core vault remains un-opinionated; fee logic and protocol/curator fee splitting are isolated and transparent.
- **Adopted Patterns:** Standardized tokenized strategy interface and safe-by-default `max_debt = 0` when onboarding new strategies.

### Lazy Summer Protocol / Summer.fi (Ethereum, Base, Arbitrum)
- **Docs & Post-Mortem:** `https://summer.fi` + Block Analitica risk framework + July 6, 2026 post-mortem (\$6.04M USDC exploit).
- **Adopted Patterns:** Quantitative risk scoring (collateral tier, utilization, liquidity depth, audit maturity) and **explicit safe offboarding (`Impaired` state) + virtual-share anti-inflation math** to prevent stale-NAV donation exploits.

## 2. Stellar Target Yield Ecosystem

- **Blend Capital (`docs.blend.capital`):** Isolated Soroban lending pools with transparent on-chain risk parameters (`util`, `max_util`, `r_base..r_three`, `c_factor`, `l_factor`, and 80/20 BLND:USDC Backstop insurance coverage with 17-day withdrawal queue).
- **DeFindex (`docs.defindex.io` / PaltaLabs):** SEP-41 Vault + 6-method Strategy Adapter interface (`Manager`, `RebalanceManager`, `EmergencyManager`, `VaultFeeReceiver`), performance fee on gains only.
- **Spectra Finance on Stellar (`spectra.finance`, live Sept 23, 2026):** Fixed-rate Principal/Yield Tokenization (PT/YT) on Soroban starting with `deJTRSY` (Centrifuge / Janus Henderson tokenized US Treasury).
