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

### YO Protocol (yoUSD, yoETH; EVM chains)
- **Docs, read 30 December 2026:** `https://docs.yo.xyz` (`protocol/yo-protocol`, `protocol/yo-v2-security-framework`, `protocol/risks`, `user-guides/how-to-withdraw-from-yo`)

| Topic | YO, as its docs state it | Vane |
| :--- | :--- | :--- |
| Allocation | The vault allocates across a small list of positions. Who sends the rebalance is not stated. | Each deposit tests and funds one venue in the same transaction. A keeper with the allocator key handles later moves. |
| Withdrawal | Instant under 5% of vault TVL, larger ones up to 24 hours. | Paid from cash, then from venues in the same transaction. What does not fit can be queued. |
| Share price | Yield raises the exchange rate, balances do not rebase. An oracle guard rejects abnormal prices. | Same share model. Venue values are read on-chain by the adapters. |
| Risk | Exponential.fi ratings, used to avoid protocols with excessive risk. | A score per venue, an on-chain cap per venue, and an exit test before funding. |
| Fees | Deposit and withdrawal fees are possible, currently 0. | 10% of gains above the highest past share price. |
| Upgrades | 48-hour delay and a 4-of-6 multisig. Adapters are immutable. | 24-hour delay. Adapters are immutable. The testnet owner is a single key, so mainnet needs a multisig. |

- **Adopted Patterns:** plain explanation of withdrawals and share price. The 48-hour delay and the multisig are the gap to close before mainnet.

### Lazy Summer Protocol / Summer.fi (Ethereum, Base, Arbitrum)
- **Docs & Post-Mortem:** `https://summer.fi` + Block Analitica risk framework + July 6, 2026 post-mortem (\$6.04M USDC exploit).
- **Adopted Patterns:** Quantitative risk scoring (collateral tier, utilization, liquidity depth, audit maturity) and **explicit safe offboarding (`Impaired` state) + virtual-share anti-inflation math** to prevent stale-NAV donation exploits.

## 2. Stellar Yield Ecosystem

Live in Vane: Blend, DeFindex, Soroswap and Aquarius. Spectra was researched and is not integrated.

- **Blend Capital (`docs.blend.capital`):** Isolated Soroban lending pools with transparent on-chain risk parameters (`util`, `max_util`, `r_base..r_three`, `c_factor`, `l_factor`, and 80/20 BLND:USDC Backstop insurance coverage with 17-day withdrawal queue).
- **DeFindex (`docs.defindex.io` / PaltaLabs):** SEP-41 Vault + 6-method Strategy Adapter interface (`Manager`, `RebalanceManager`, `EmergencyManager`, `VaultFeeReceiver`), performance fee on gains only.
- **Spectra Finance on Stellar (`spectra.finance`, live Sept 23, 2026):** Fixed-rate Principal/Yield Tokenization (PT/YT) on Soroban starting with `deJTRSY` (Centrifuge / Janus Henderson tokenized US Treasury).
