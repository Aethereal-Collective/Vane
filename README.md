# Vane

Curated USD Yield Router and Transparent Risk Engine built on Stellar Soroban (Protocol 30).

Vane lets depositors supply USDC once, receive `vUSDC` (a composable SEP-41 yield-bearing vault share), and earn risk-adjusted yield across 10 whitelisted Stellar venues using diminishing-marginal-APY water-filling optimization.

## Architecture & Security Design

- **Four-Role Separation:** `Owner`, `Curator`, `Allocator`, and `Guardian` permissions are strictly separated on-chain, with 2-step ownership handoff (`propose_owner` / `accept_owner`).
- **Curated Venue Adapters:** Standardized `deposit`, `withdraw`, `real_assets`, `accrue_yield`, `metrics`, and `emergency_unwind` interface across `vane-adapter` and `vane-adapter-blend` (Blend V2 `submit` / `get_positions` / `get_reserve`).
- **On-Chain Risk Guardrails:** Relative caps (`max_allocation_bps`), absolute caps (`max_absolute_cap`), utilization ceilings (`max_util_bps`), rebalance NAV slippage guard (`max_rebalance_slippage_bps`), and `remove_adapter` lifecycle cleanup.
- **Asymmetric Timelock & Anti-Sandwich:** `24h` timelock for cap hikes, fee increases, and un-impairment; `0s` instant cuts, Guardian `force_mark_impaired`, and weighted linear `ProfitUnlockPeriod` (`6h`).
- **High-Water Mark (HWM) Fees:** 0% deposit/withdraw fees, 0% management fee, and a 10% performance fee strictly above the historical High-Water Mark (70% Curator / 30% Protocol Treasury).

## Live Stellar Testnet Deployments (Protocol 30)

| Component | Contract ID |
|---|---|
| `vane-router` | `CDHAACJ53BR2Y7AAOM77HACJYKCQULQHDCX6WIJRRGQ2JAV4A6DBDP63` |
| `Blend FixedV2 Pool` | `CAGSCL4ZUWGUES65AEAOVNCSWP2CITMJFZK2GO6IMJZKF2PPGZSELJDM` |
| `DeFindex Autocompound Vault` | `CCGIKWUGWL5BMNQHZ4PYCAHG4F3IXXT355W73TV2MMPRJR3QFXREPIZS` |
| `Spectra Fixed-Rate RWA` | `CDV54YZRQNDP77DDHCAQ6U4NCJPIMG7OINGVPRIZM2VF5CDPYV3KHVQE` |
| `Curve Stable Pool` | `CBJ27SQBBWW4CWIBVX52S2C33U3JHBOPNQCRYO7NG66XTW5ODY6U2KCK` |
| `Templar Precept Lending` | `CAPSK3SR3YV2VBQ5JZLEXFFMEXMFL42T35S7HC3GYSRT6KPQVHNYDCNX` |
| `XOXNO Lending Hub` | `CDPTSDY5M7GJCTVZIS5GANSQSW766WEKQDVBHM6IYDN6JTKUG33TXNH5` |
| `Aquarius Stable LP` | `CDGJZPU5335CX7GQAD5YJNLCOPZ3RIAHXPDU6KDGOVV5M7NR562G6RSS` |
| `Soroswap Stable LP` | `CAJGYJGIXL3U4OOULVT22EF42UWBHM2RT7RP62WUH7S5F4HRBTG5KMSS` |
| `Zenex Perps Vault` | `CAOZGXRAWPHGQKWXFQ7WYF2EVS2FFT3PMXXP5W3KI22ZGX22CL4VSVQ5` |
| `AXIS Orderbook Vault` | `CAGCJTBAH6K6AE75556VYJ7MT6C3F5D7RGU5T3NTYBOKB565K3LE5FWC` |

## Repository Structure

- `contracts/vane-router/`: Core curated yield router vault (`soroban-sdk 30.0.0`, 59 unit/E2E/audit tests).
- `contracts/vane-adapter/`: Standardized SEP-41 yield venue adapter.
- `contracts/vane-adapter-blend/`: Production Blend V2 protocol adapter (`b_rate` `1e12` accounting + `BLND` reward sweep).
- `packages/sdk/`: `@vane/sdk` TypeScript SDK and embeddable Partner Widget builder.
- `packages/cli/`: `@vane/cli` Operator & Guardian CLI (`--dry-run` / `--send`).
- `services/keeper/`: `@vane/keeper` automated water-filling rebalancer and Telegram/Discord alerting Worker.
- `services/indexer/`: `@vane/indexer` Cloudflare D1 historical snapshot indexer, DefiLlama TVL feed, and `/api/v1/*` x402 API.
- `web/`: React 19 + Vite 6 + Tailwind CSS v4 + Stellar Wallets Kit frontend (`/`, `/vaults/*`, `/risk`, `/docs/*`, `/legal/*`, `/verify`, `/ops`).
- `docs/`: `PRD.md`, `ADR.md`, `SPEC.md`, `MEMORY.md`, `UAT.md`, `SCF-PROPOSAL.md`, and `INCIDENT-RUNBOOK.md`.
- `.github/workflows/ci.yml`: Automated CI for Rust contracts, web frontend, SDK, CLI, Keeper, and Indexer.

## Quick Start

```bash
# 1. Smart contracts
cd contracts && cargo test && stellar contract build

# 2. Frontend
cd web && npm install && npm test && npm run build

# 3. SDK / CLI / Keeper / Indexer
cd packages/sdk && npm install && npm test
cd packages/cli && npm install && npm test
cd services/keeper && npm install && npm test
cd services/indexer && npm install && npm test
```
