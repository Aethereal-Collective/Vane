# Vane X (Twitter) Detailed Feature Series (Posts 1-6)

All main posts omit outbound links to protect X reach. Put the App / Testnet Contract link in Reply #1.

---

## Post 1: Dynamic Multi-Venue Routing (Pinned)
**Image:** `vane-x-post-01-launch.png`

```text
Introducing Vane: curated, risk-managed USDC yield on Stellar.

DeFi yield on Stellar is scattered across lending pools, stablecoin AMMs, RWA vaults, and perpetual venues. Tracking APYs, utilization spikes, and smart contract risks across all of them manually doesn't scale.

With Vane, you deposit USDC once and receive vUSDC. Behind the scenes, the Soroban router allocates capital across vetted Stellar adapters using risk-adjusted water-filling.

It isn't a static list:
• When yields compress in one pool, capital rotates toward better risk-adjusted venues.
• If a protocol's utilization spikes or risk degrades, inflows stop and funds can be unwound immediately.
• As new audited Stellar protocols launch, they can be onboarded into the router without users ever having to migrate.

Live now on Stellar Testnet (Protocol 30).
```

**Reply #1:**
```text
Explore Vane on Stellar Testnet: [URL app]
Router Contract: CDOBAOUA555KAI3Q6WOFY5UQKBASGD7EMHU4I2WY7P2S3EO5ROFJYWMB
```

---

## Post 2: Composable vUSDC (SEP-41 Yield-Bearing Token)
**Image:** `vane-x-post-02-vusdc.png`

```text
When you deposit USDC into Vane, you receive vUSDC, a standard SEP-41 yield-bearing token.

Here is how vUSDC works under the hood:

1. Non-rebasing share accrual
Your vUSDC balance stays constant. As underlying Stellar adapters harvest yield, the vUSDC redemption value climbs continuously from $1.0000 par. No manual claiming or re-staking transactions required.

2. Anti-sandwich 6-hour profit stream
Realized yield isn't dumped into share price in a single block. Vane unlocks harvested profit linearly over 6 hours, preventing front-runners from depositing right before a harvest and exiting seconds later.

3. Fair High-Water Mark fees
0% deposit fee. 0% withdrawal fee. Vane only takes a 10% performance fee when vUSDC reaches a new High-Water Mark (70% Curator / 30% Protocol Treasury). If share price hasn't beaten its previous peak, fees are 0%.

4. Full SEP-41 composability
Because vUSDC implements standard SEP-41 methods (transfer, approve, transfer_from), you can hold it in any Stellar wallet, send it, or integrate it as collateral across other Soroban apps.
```

---

## Post 3: 5-Layer Risk Grading & Hard On-Chain Caps
**Image:** `vane-x-post-03-risk-caps.png`

```text
Chasing raw APY is how vaults lose principal. Vane treats risk as a first-class on-chain constraint.

Every integrated protocol is evaluated on a 100-point rubric across five dependency layers:
• Smart Contract Maturity & Audits (30 pts)
• Collateral & Backstop Solvency (25 pts)
• Liquidity Depth & Exit Velocity (20 pts)
• Oracle Integrity & Manipulation Resistance (15 pts)
• Governance & Admin Key Hygiene (10 pts)

Each venue is mapped across Asset -> Protocol -> Collateral -> Oracle -> Exit and assigned a hard tier:

• Tier 1 Core (Score 85-100): 100% APY weight, up to 25% max cap, 90% max utilization
• Tier 2 Satellite (Score 70-84): 85% APY weight, up to 12% max cap, 85% max utilization
• Tier 3 Tactical (Score 55-69): 70% APY weight, up to 6% max cap, 80% max utilization
• Score < 55: Rejected or marked Impaired and unwound

Both relative caps (% of vault) and absolute caps ($) are enforced directly in the Soroban router, so high APY in a risky pool can never pull disproportionate capital.
```

---

## Post 4: 4-Role Security Firewall & Exploit Hardening
**Image:** `vane-x-post-04-security.png`

```text
Most vault exploits happen because one admin key can do everything, or a rebalance routes through a thin pool without slippage checks.

Vane splits authority across four isolated on-chain roles:
• Owner: Updates non-custodial roles and uses a 2-step handoff (propose_owner -> accept_owner). Reducing timelock requires waiting the full active delay.
• Curator: Sets venue caps with an asymmetric timelock. Cap cuts execute in 0s; cap hikes or reactivating an Impaired adapter must wait 24h.
• Allocator: Rebalances strictly between whitelisted active adapters. Cannot withdraw to external addresses, and every rebalance enforces a 0.50% max NAV slippage guard.
• Guardian: Can pause deposits, revoke pending cap or timelock proposals, and trigger mark_impaired_and_unwind in 0s.

On top of role isolation, the router enforces:
• Internal TrackedIdleAssets accounting (direct token donations cannot falsify share price or grief circuit breakers)
• Automatic +/-5% Rolling Price Anchor checks on every deposit and rebalance
• Explicit ReentrancyLock across all capital-moving entrypoints
```

---

## Post 5: On-Chain Wallet P&L & Liquidity Architecture
**Image:** `vane-x-post-05-liquidity.png`

```text
DeFi users shouldn't have to export CSVs just to figure out how much their vault actually earned.

Vane tracks your position directly inside the Soroban router via get_user_position(user):
• UserCostBasis records exact deposited USDC on entry and reduces proportionally on partial exits
• Live current_value_assets and unrealized_pnl_assets update automatically with share price
• The Vaults dashboard displays Deposited Principal, Current Value, Net Profit ($ and %), and 30d/1y projections per wallet

On the liquidity side:
• 10% Instant Idle Buffer: Standard withdrawals settle immediately from idle USDC and liquid adapters without touching locked positions.
• Asynchronous Exit Queue: Large exits or congested market periods use request_redeem, fulfill_redeem, and cancel_redeem so shares remain accounted for cleanly without forcing bad liquidations on other depositors.
```

---

## Post 6: Partner Gateway, Embeddable Widget & x402 Risk API
**Image:** `vane-x-post-06-partner-sdk.png`

```text
Vane isn't just a standalone vault app. It's built as yield infrastructure for Stellar wallets, neobanks, remittance apps, and AI agents.

1. Unified Partner Gateway
Wallets and fintechs can route user deposits through deposit_with_partner(user, amount, min_shares_out, partner_id) and withdraw_min(...) with built-in slippage protection and transparent on-chain partner_volume(partner_id) attribution.

2. 5-Line SDK & Embeddable Widget
Embed an "Earn USDC with Vane" flow directly into any app using quoteDeposit, depositWithPartner, getUserPosition, or the drop-in <VaneEarnWidget /> component.

3. Public Exposure & x402 Agent Risk API
Autonomous agents and risk monitors can query live vault allocations via REST, or unlock the full 5-layer Risk Graph JSON through HTTP 402 (x402) USDC micropayments.
```
