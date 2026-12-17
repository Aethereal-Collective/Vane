# Vane X (Twitter) 4-Week Launch Campaign (Posts 1-12)

Designed for a **Free X account**: every individual tweet block below is strictly **<= 280 characters** so you can paste each block directly without truncation.

**Reach Rules:**
- Main posts and body tweets contain **zero outbound links** to protect X reach.
- Put `https://vane.aethereal.top`, GitHub, and the Testnet Router ID strictly in the **Final Reply**.
- Never use em-dashes, hype slogans, or static venue counts.

---

## Profile Setup

- **Display Name:** `Vane`
- **Website:** `https://vane.aethereal.top`
- **Avatar:** `brand-assets/vane-x-avatar-dark.png` (or `vane-x-avatar-voltage.png`)
- **Banner:** `brand-assets/vane-x-banner.png`
- **Bio (149 chars):**
  `Non-custodial curated USDC yield router on Stellar Soroban. Risk-adjusted water-filling, 5-layer grading, timelocked caps, and composable vUSDC.`
- **Pinned Post:** Post 1

---

## 4-Week Posting Calendar (Mon / Wed / Fri)

| Week | Day | Post | Topic | Visual Asset |
| :--- | :--- | :--- | :--- | :--- |
| Week 1 | Mon | Post 1 (Pin) | Dynamic Multi-Venue USDC Routing | `vane-x-post-01-launch.png` |
| Week 1 | Wed | Post 2 | Composable `vUSDC` (SEP-41 + 6h Unlock) | `vane-x-post-02-vusdc.png` |
| Week 1 | Fri | Post 3 | 5-Layer Risk Grading & Hard Caps | `vane-x-post-03-risk-caps.png` |
| Week 2 | Mon | Post 4 | 4-Role Security Firewall & Hardening | `vane-x-post-04-security.png` |
| Week 2 | Wed | Post 5 | On-Chain Wallet P&L & Exit Liquidity | `vane-x-post-05-liquidity.png` |
| Week 2 | Fri | Post 6 | Partner Gateway, `@vane/sdk` & x402 API | `vane-x-post-06-partner-sdk.png` |
| Week 3 | Mon | Post 7 | 60-Second Live Testnet Walkthrough | Screen capture of `vane.aethereal.top/vaults` |
| Week 3 | Wed | Post 8 | 5 Real DeFi Exploits Vane Closes | Rust test output (`cargo test`: 62 passed) |
| Week 3 | Fri | Post 9 | 0s Emergency Defense + OZ Monitor | Screenshot of `/ops` Guardian Console |
| Week 4 | Mon | Post 10 | Open-Source Release & Live x402 API | Terminal capture (`curl` + `vane status`) |
| Week 4 | Wed | Post 11 | Dynamic Stellar Venue Curation | Screenshot of `/vaults/breakdown` & `/risk` |
| Week 4 | Fri | Post 12 | High-Water Mark Fees & Mainnet Path | Screenshot of HWM chart / roadmap |

---

## Post 1 (Pinned): Dynamic Multi-Venue Routing
**Image on Tweet 1:** `brand-assets/vane-x-post-01-launch.png`

**Tweet 1/3:**
```text
Introducing Vane: curated, risk-managed USDC yield on Stellar.

DeFi yield on Stellar is split across lending pools, stable AMMs, RWA vaults, and perpetual venues. Tracking APYs, utilization spikes, and contract risk across all of them manually doesn't scale.
```

**Tweet 2/3:**
```text
Deposit USDC once into Vane and receive vUSDC.

Behind the scenes, the Soroban router allocates capital across vetted Stellar adapters using risk-adjusted water-filling.

• Yields compress -> capital rotates
• Utilization spikes -> inflows stop
```

**Tweet 3/3:**
```text
It isn't a static list. As new audited Stellar protocols launch, they can be onboarded into the router without users ever migrating positions.

Live now on Stellar Testnet (Protocol 30).
```

**Final Reply:**
```text
Explore Vane on Stellar Testnet:
App: https://vane.aethereal.top
GitHub: https://github.com/Aethereal-Collective/Vane
Router Contract: CDHAACJ53BR2Y7AAOM77HACJYKCQULQHDCX6WIJRRGQ2JAV4A6DBDP63
```

---

## Post 2: Composable `vUSDC` (SEP-41 Yield-Bearing Token)
**Image on Tweet 1:** `brand-assets/vane-x-post-02-vusdc.png`

**Tweet 1/3:**
```text
When you deposit USDC into Vane, you receive vUSDC, a standard SEP-41 yield-bearing token.

Here is how vUSDC works under the hood (1/3):

1. Non-rebasing share accrual:
Your vUSDC balance stays constant while its USDC redemption value climbs from $1.0000 par.
```

**Tweet 2/3:**
```text
2. Anti-sandwich 6-hour profit stream:
Realized yield isn't dumped into share price in a single ledger.

Vane unlocks harvested profit linearly over 6 hours, blocking front-runners from depositing right before a harvest and exiting seconds later.
```

**Tweet 3/3:**
```text
3. Full SEP-41 composability:
vUSDC implements transfer, approve, and transfer_from, so you can hold it in any Stellar wallet or integrate it as collateral across Soroban apps.

0% deposit fee. 0% withdrawal fee.
```

**Final Reply:**
```text
Inspect live vUSDC share price and vault metrics:
https://vane.aethereal.top/vaults
```

---

## Post 3: 5-Layer Risk Grading & Hard On-Chain Caps
**Image on Tweet 1:** `brand-assets/vane-x-post-03-risk-caps.png`

**Tweet 1/3:**
```text
Chasing raw APY is how vaults lose principal. Vane treats risk as a hard on-chain constraint.

Every integrated Stellar venue is scored on a 100-point rubric across five layers:
• Audits & maturity (30)
• Solvency (25)
• Liquidity (20)
• Oracle (15)
• Admin hygiene (10)
```

**Tweet 2/3:**
```text
Each venue maps Asset -> Protocol -> Collateral -> Oracle -> Exit into a strict tier:

• Tier A (85-100): up to 25% cap, 90% max util
• Tier B (70-84): up to 12% cap, 85% max util
• Tier C (55-69): up to 6% cap, 80% max util
• Below 55: rejected or unwound
```

**Tweet 3/3:**
```text
Both relative caps (% of vault) and absolute caps ($) are enforced directly inside the Soroban router.

High APY in a risky pool can never pull disproportionate vault capital.
```

**Final Reply:**
```text
Review the live 5-layer Risk Graph and venue caps:
https://vane.aethereal.top/risk
```

---

## Post 4: 4-Role Security Firewall & Exploit Hardening
**Image on Tweet 1:** `brand-assets/vane-x-post-04-security.png`

**Tweet 1/3:**
```text
Most vault exploits happen because one admin key can do everything, or a rebalance routes through a thin pool without slippage checks.

Vane splits authority across four isolated on-chain roles in the Soroban router.
```

**Tweet 2/3:**
```text
• Owner: 2-step handoff (propose -> accept)
• Curator: 0s cap cuts, 24h timelock on cap hikes
• Allocator: rebalances vetted adapters only, 0.50% max NAV slippage guard
• Guardian: pauses deposits and triggers 0s emergency unwinds
```

**Tweet 3/3:**
```text
On top of role isolation, the router enforces:
• Internal TrackedIdleAssets accounting (blocks token donation attacks)
• +/-5% Rolling Price Anchor checks on deposits & rebalances
• Explicit ReentrancyLock on all capital-moving calls
```

**Final Reply:**
```text
Read the full security architecture and role specs:
https://vane.aethereal.top/docs
```

---

## Post 5: On-Chain Wallet P&L & Liquidity Architecture
**Image on Tweet 1:** `brand-assets/vane-x-post-05-liquidity.png`

**Tweet 1/3:**
```text
DeFi users shouldn't have to export CSVs just to see how much their vault actually earned.

Vane tracks your position directly inside the Soroban router via get_user_position(user).
```

**Tweet 2/3:**
```text
UserCostBasis records exact deposited USDC on entry and adjusts proportionally on partial exits.

Live current_value_assets, unrealized_pnl_assets, and 30d/1y projections update automatically with share price in the dashboard.
```

**Tweet 3/3:**
```text
Liquidity architecture:
• 10% Instant Idle Buffer: standard exits settle immediately from idle USDC and liquid adapters.
• Async Exit Queue: large exits use request_redeem and fulfill_redeem without forcing bad liquidations on other depositors.
```

**Final Reply:**
```text
Check live wallet P&L and position tracking on Testnet:
https://vane.aethereal.top/vaults
```

---

## Post 6: Partner Gateway, SDK & x402 Risk API
**Image on Tweet 1:** `brand-assets/vane-x-post-06-partner-sdk.png`

**Tweet 1/3:**
```text
Vane isn't only a standalone vault app. It is built as yield infrastructure for Stellar wallets, neobanks, remittance apps, and AI agents.

1. Unified Partner Gateway on Soroban:
deposit_with_partner and withdraw_min with built-in slippage protection.
```

**Tweet 2/3:**
```text
2. 5-Line SDK & Embeddable Widget:
Wallets can ship an "Earn USDC with Vane" flow using @vane/sdk (quoteDeposit, depositWithPartner, getUserPosition) or <VaneEarnWidget /> with transparent on-chain partner_volume attribution.
```

**Tweet 3/3:**
```text
3. Public Exposure & x402 Agent Risk API:
Risk monitors and agents can query live vault allocations via REST, or unlock the full 5-layer Risk Graph JSON through HTTP 402 (x402) USDC micropayments.
```

**Final Reply:**
```text
Live API endpoints & SDK repo:
Exposure: https://vane.aethereal.top/api/v1/vault/exposure
x402 Risk Graph: https://vane.aethereal.top/api/v1/agent/risk-graph
GitHub: https://github.com/Aethereal-Collective/Vane
```

---

## Post 7: 60-Second Stellar Testnet Walkthrough
**Visual:** Short screen recording or 4-step screenshot of `https://vane.aethereal.top/vaults`

**Tweet 1/3:**
```text
Want to test Vane on Stellar Testnet in under 60 seconds?

No mainnet funds needed. Here is the full end-to-end flow you can run right now with Freighter.
```

**Tweet 2/3:**
```text
1. Open Vane Vaults and connect Freighter on Testnet
2. Click the built-in Faucet to mint Testnet USDC
3. Deposit USDC and receive vUSDC in your wallet
4. Inspect live allocation breakdown, P&L, and yield projections
```

**Tweet 3/3:**
```text
You can also test partial withdrawals, SEP-41 vUSDC transfers, and the Guardian / Allocator console to see every on-chain guardrail in action.
```

**Final Reply:**
```text
Try the Testnet Vault now:
https://vane.aethereal.top/vaults
```

---

## Post 8: 5 Real DeFi Exploit Vectors Vane Closes
**Visual:** Terminal screenshot of `cargo test` (62 passed, 0 failed)

**Tweet 1/4:**
```text
Before shipping to Testnet, we audited our Soroban contracts against real DeFi vault exploits.

Here are 5 attack vectors we hardened directly inside the Vane router:
```

**Tweet 2/4:**
```text
1. Donation / Inflation Attack:
TrackedIdleAssets isolates accounted idle USDC from direct token transfers, so attackers cannot skew share price.

2. Harvest Sandwiching:
Weighted ProfitUnlockEndTs streams harvested yield over 6h instead of a single ledger spike.
```

**Tweet 3/4:**
```text
3. Broken Adapter DoS:
try_withdraw + force_mark_impaired let the vault unwind healthy adapters even if one venue reverts.

4. Full-Exit Dust Drift:
Exiting 100% of shares pays full raw assets and resets HWM and price anchors cleanly.
```

**Tweet 4/4:**
```text
5. Soroban CPU Budget Exhaustion:
Single-pass metrics caching + MAX_AUTO_ROUTE_HOPS = 3 keeps router execution around 4.2% of Mainnet CPU limits.

Verified across 62 Rust unit, E2E, and exploit-regression tests.
```

**Final Reply:**
```text
Inspect the full contract test suite on GitHub:
https://github.com/Aethereal-Collective/Vane/tree/main/contracts
```

---

## Post 9: 0-Second Emergency Defense & OpenZeppelin Monitor
**Visual:** Screenshot of `https://vane.aethereal.top/ops` Guardian Console

**Tweet 1/3:**
```text
DeFi emergencies don't wait 24 hours for governance votes.

Vane pairs an asymmetric timelock with real-time monitoring so defense is instant while privilege escalation stays slow.
```

**Tweet 2/3:**
```text
• Raising caps or fees -> 24h timelock
• Cutting caps, pausing deposits, or calling force_mark_impaired -> 0 seconds for Guardian

Emergency withdrawals and request_redeem remain open even when deposits are paused.
```

**Tweet 3/3:**
```text
Off-chain, our OpenZeppelin Monitor configs watch Soroban router events for price-anchor breaches, sudden TVL drops, and pause triggers, feeding alerts straight into incident runbooks.
```

**Final Reply:**
```text
Guardian Console & OpenZeppelin Monitor config:
Ops UI: https://vane.aethereal.top/ops
Monitor Configs: https://github.com/Aethereal-Collective/Vane/tree/main/config/openzeppelin-monitor
```

---

## Post 10: Open-Source Release & Live x402 API
**Visual:** Terminal screenshot of `curl` hitting `/api/v1/vault/exposure` & `vane status`

**Tweet 1/3:**
```text
Vane is now open source.

The entire stack is public: Soroban router contracts, real Blend V2 adapter, TypeScript SDK, CLI, water-filling keeper, indexer, and web app.
```

**Tweet 2/3:**
```text
Builders and risk agents can query live Testnet state right now without running local nodes:

• REST exposure JSON
• HTTP 402 (x402) Risk Graph endpoint
• @vane/cli for vault status and keeper dry-runs
```

**Tweet 3/3:**
```text
Built for composability on Stellar Protocol 30, whether you are integrating yield into a consumer wallet or automating risk checks.
```

**Final Reply:**
```text
Source & live endpoints:
Repo: https://github.com/Aethereal-Collective/Vane
Live Exposure: https://vane.aethereal.top/api/v1/vault/exposure
x402 Risk Graph: https://vane.aethereal.top/api/v1/agent/risk-graph
```

---

## Post 11: Dynamic Stellar Venue Curation
**Visual:** Screenshot of `https://vane.aethereal.top/vaults/breakdown`

**Tweet 1/3:**
```text
Why aggregate across lending, stable AMMs, and RWA vaults instead of picking a single pool?

Each yield source reacts differently to market cycles. Lending rates spike when borrowing demand rises; stable LPs earn when volume surges.
```

**Tweet 2/3:**
```text
Vane dynamically weights venues by risk tier, exit liquidity, and net APY:

• Core Tier A venues anchor liquidity and low slippage
• Satellite Tier B venues diversify yield sources
• Tactical Tier C venues stay strictly capped
```

**Tweet 3/3:**
```text
When conditions change, the keeper rebalances within on-chain cap and slippage bounds, keeping depositors in one vUSDC token.
```

**Final Reply:**
```text
(Optional: tag official X accounts of vetted Stellar ecosystem protocols you follow here)
Live venue breakdown: https://vane.aethereal.top/vaults/breakdown
```

---

## Post 12: High-Water Mark Fees & Road to Mainnet
**Visual:** Screenshot of HWM Chart / `https://vane.aethereal.top/docs`

**Tweet 1/3:**
```text
Vault fee alignment matters.

If a vault's share price dips and recovers back to even, users should never pay a performance fee on that recovery.
```

**Tweet 2/3:**
```text
Vane enforces a strict on-chain High-Water Mark:

• 0% deposit fee
• 0% withdrawal fee
• 10% performance fee ONLY on net new yield above the previous peak (70% Curator / 30% Treasury)
```

**Tweet 3/3:**
```text
What is next before Stellar Mainnet:
1. External security audit
2. Multisig role handover (Owner / Curator / Guardian)
3. Mainnet adapter onboarding & wallet partner integrations

Follow along as we ship.
```

**Final Reply:**
```text
Read the full methodology and roadmap:
Docs: https://vane.aethereal.top/docs
App: https://vane.aethereal.top
```
