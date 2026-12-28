# Vane Protocol: Pitch Deck Outline (10 Slides)

## Slide 1: Cover
- **Title:** Vane
- **Subtitle:** Curated USD Yield Router & Post-Quantum Risk Engine on Stellar Protocol 30
- **Live URL:** `https://vane.aethereal.top`

## Slide 2: The Problem
- Stellar DeFi liquidity is growing across Blend v2.1, DeFindex, Soroswap, and Aquarius, but yield is fragmented.
- Chasing headline APY causes two failures:
  1. Large deposits dilute small pools instantly.
  2. High lending utilization (>90%) freezes user withdrawals during volatility.
- Wallets and AI agents lack a single composable `SEP-41` vault with verifiable risk telemetry.

## Slide 3: The Solution
- **One Deposit -> Isolated Vault (`vUSDC`, `vXLM`, `vEUR`):** Yield-bearing `SEP-41` share tokens with `1 Asset : 1 Vault` isolation and full ERC-4626 symmetry.
- **Water-Filling Yield Router:** Automatically routes capital by Marginal Risk-Adjusted APY under hard on-chain exposure caps.
- **Built-In Circuit Breakers:** Hard `90%` utilization ceiling, `+/-5%` Rolling Price Anchor, and 24-hour timelocked upgrades.

## Slide 4: Water-Filling Allocation Engine
- Formula: `Marginal_APY(v) = (Base_APY(v) * Tier_Weight(v)) * Pool_TVL(v) / (Pool_TVL(v) + Flow(v))`
- Prevents pool dilution before capital moves on-chain.
- Instant 1-ledger withdrawals from the `10%` Idle Buffer + async withdrawal queue in curator-defined liquidity order.

## Slide 5: 100% Real-CPI Stellar Protocol 30 Integration
- **5 Live Soroban CPI Adapters on `vXLM` + 4 on `vUSDC`/`vEUR` (Zero Sandbox Mocks):**
  1. Blend v2.1 Pool (`CB3447A4...OA52Q`) -> dynamically tapered to `0%` cap above `90%` live utilization.
  2. DeFindex XLM Vault (`CCLV4H...FSF6`).
  3. Soroswap XLM/USDC Pair (`CCBX3N...7RQS`).
  4. Soroswap XLM/bUSDC Pair (`CBR76W...YM3V`).
  5. Aquarius Stableswap Pool (`CDYWN3...QJPB`).

## Slide 6: Native Protocol 30 ("Bell") Security Architecture
- **CAP-84 Muxed Contract Sub-Accounts (`W...`):** Zero-overhead partner attribution (`deposit_muxed`) for wallets and fintechs.
- **CAP-87 `ML-DSA-65` Post-Quantum Guardian:** NIST FIPS-204 signature verification on-chain for emergency pause and adapter unwind.
- **4-Role Isolation + 24h Timelock:** `Owner`, `Curator`, `Allocator`, `Guardian` strictly separated; users always have 24h to exit before any cap hike or WASM upgrade.

## Slide 7: Open Risk Graph, Vane Agent & x402 Economy
- **Free Telemetry & 14-Tool MCP:** `GET /api/v1/vault/exposure`, `GET /api/v1/vault/history`, and `POST /api/mcp`.
- **Vane Agent (`assistant-ui` + Vercel Chat SDK):** Full UI parity, persistent multi-thread history, and non-custodial/XSS/prompt-injection guardrails.
- **x402 Monetized Risk Graph:** `GET /api/v1/agent/risk-graph` returns `HTTP 402` challenge, verifies Stellar Horizon payment (`>= 0.01 XLM`), unlocks 5-layer A-F dependency stacks (`HTTP 200`), and enforces replay protection.

## Slide 8: Business Model
- **0%** Deposit Fee, **0%** Withdrawal Fee, **0%** Management Fee.
- **10% Performance Fee** charged strictly on net new yield above the historical High-Water Mark (70% Curator / 30% Protocol Treasury).
- **x402 Agent API Fees** + **CAP-84 Partner Revenue Share** for wallet/neobank integrations.

## Slide 9: Competitive Edge
- Only Stellar Protocol 30 vault combining **100% real multi-protocol CPI**, **90% hard utilization auto-isolation**, **CAP-84 + CAP-87 PQ Guardian**, **timelocked WASM upgrades**, **Vane Agent + 14-tool MCP**, and **live x402 risk intelligence**.
- `121/121` Rust unit/invariant/adversarial tests, `10/10` mutation tests, `58/58` Web Vitest, and `127/127` live Chrome E2E scenarios (`0` console/page errors).

## Slide 10: Roadmap (Post-Hackathon / SCF)
- **Milestone 1 (SCF):** Third-party smart contract audit, Mainnet Circle USDC/EURC SAC deployment, Blend v2.1 Mainnet (`CBAKAZUE...WAO`) & DeFindex Mainnet Factory (`CDKFHFJI...NFKI`), multisig role setup.
- **Milestone 2:** Additional RWA & T-Bill Soroban adapters, live Keeper & D1 Indexer production cluster.
- **Milestone 3:** Partner SDK integrations across Stellar wallets and AI treasury agents.
