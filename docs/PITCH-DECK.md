# Vane Protocol: Pitch Deck Outline (10 Slides)

## Slide 1: Cover
- **Title:** Vane
- **Title line:** Good yield, without the homework.
- **Subtitle:** Deposit XLM once. Vane compares the pools, moves your money when another is clearly better, and tests the exit before funding any of them.
- **Live URL:** `https://vane.aethereal.top`

## Slide 2: The Problem
- To earn yield on XLM you have to pick a pool, judge how risky it is, and keep checking, because rates and risks change. Most people do not have time for that.
- The APY does not help with the risk part. In a lending pool, withdrawals are paid from whatever has not been borrowed, so a high rate can hide a pool you cannot leave.
- On 22 February 2026 the YieldBlox pool on Blend was exploited. In one transaction, free USDC fell from 1,456,498 to 456,300.

## Slide 3: The Solution
- **One XLM deposit**, spread across Blend, DeFindex, Soroswap and Aquarius.
- **No daily checking:** every 30 minutes a keeper compares the approved pools on yield and risk, and moves money when another one is clearly better.
- **Exit rehearsal:** before funding a venue, the contract deposits, withdraws everything, measures what came back, and rolls it back. Below 99% the venue gets nothing.
- **Degraded withdrawal:** if one venue breaks, depositors can still take their share of the rest.
- **Main product is vXLM.** vUSDC lends on two Blend pools. vEUR holds two-asset pools only and is labelled experimental.

## Slide 4: Water-Filling Allocation Engine
- Formula: `Marginal_APY(v) = (Base_APY(v) * Tier_Weight(v)) * Pool_TVL(v) / (Pool_TVL(v) + Flow(v))`
- The app and keeper use it to plan moves. A deposit itself goes to the approved venue with the most room.
- Withdrawals use cash first (target `35%`), then pull from venues in the same transaction. A queue exists for when venues are short of cash.

## Slide 5: 100% Real-CPI Stellar Protocol 30 Integration
- **5 Live Soroban CPI Adapters on `vXLM` + 2 Blend pools on `vUSDC` + 2 Soroswap pairs on `vEUR` (Zero Sandbox Mocks):**
  1. Blend v2.1 Pool (`CB3447A4...OA52Q`) -> dynamically tapered to `0%` cap above `90%` live utilization.
  2. DeFindex XLM Vault (`CCLV4H...FSF6`).
  3. Soroswap XLM/USDC Pair (`CCBX3N...7RQS`).
  4. Soroswap XLM/bUSDC Pair (`CBR76W...YM3V`).
  5. Aquarius Stableswap Pool (`CDYWN3...QJPB`).

## Slide 6: Native Protocol 30 ("Bell") Security Architecture
- **CAP-84 Muxed Contract Sub-Accounts (`W...`):** Zero-overhead partner attribution (`deposit_muxed`) for wallets and fintechs.
- **CAP-87 `ML-DSA-65` Post-Quantum Guardian:** NIST FIPS-204 signature verification on-chain for emergency pause and adapter unwind.
- **4-Role Isolation + 24h Timelock:** `Owner`, `Curator`, `Allocator`, `Guardian` strictly separated. A keeper on our server rebalances every 30 minutes and cannot add a venue or pass a cap. Users always have 24h to exit before any cap hike or WASM upgrade.

## Slide 7: Open Risk Graph, V & x402 Economy
- **Free Telemetry & 14-Tool MCP:** `GET /api/v1/vault/exposure`, `GET /api/v1/vault/history`, and `POST /api/mcp`.
- **V, the Vane agent (`assistant-ui` + Vercel Chat SDK):** Answers questions about the vaults, quotes swaps across Soroswap and the Stellar order book, and prepares deposits and withdrawals. It never holds a key: the user signs in their own wallet.
- **x402 Monetized Risk Graph:** `GET /api/v1/agent/risk-graph` returns `HTTP 402` challenge, verifies Stellar Horizon payment (`>= 0.01 XLM`), unlocks 5-layer A-F dependency stacks (`HTTP 200`), and enforces replay protection.

## Slide 8: Business Model
- **0%** Deposit Fee, **0%** Withdrawal Fee, **0%** Management Fee.
- **10% Performance Fee** charged strictly on net new yield above the historical High-Water Mark (70% Curator / 30% Protocol Treasury).
- At a 5% yearly yield, 1,000,000 USD of deposits pays 5,000 USD a year in fees and 10,000,000 USD pays 50,000 USD. The first year depends on grants.
- Growth comes from wallets that bring deposits through `deposit_with_partner`. No partner is signed yet.

## Slide 9: Competitive Edge
- Against using DeFindex directly: its public docs do not describe an exit check before funding, a per-source cap in the contract, or a delay on manager actions. Vane adds all three, and uses DeFindex as a venue.
- Replay of the February exploit with vXLM's Blend limits: a direct USDC lender loses 13.4% if the debt is never repaid, the vault at most 2.7%. Vane would not have prevented the exploit.
- 164 contract tests, 23 of 23 injected faults caught, 33 live testnet checks. Not audited.

## Slide 10: Roadmap
- **Weeks 1 to 4, ready for audit:** two independent price oracles for two-asset pools, a second keeper, a hosted indexer, code freeze.
- **Weeks 5 to 8, external audit:** the router and every adapter, with a public report.
- **Weeks 9 to 12, capped mainnet launch:** vXLM only, with a deposit limit, multisig roles and one wallet partner.
- **After launch:** passkey deposits with sponsored fees, vUSDC with Circle USDC and CCTP, then more venues (Curve, XOXNO, Templar) behind the same exit test.
