# Vane

Curated USD Yield Router, Protocol 30 ("Bell") Native Vault, and Transparent Risk Engine built on Stellar Soroban.

- **Live Production App:** https://vane.aethereal.top
- **Network:** Stellar Protocol 30 ("Bell") Testnet (`soroban-sdk 30.0.0`, `stellar-cli 30.0.1`)
- **Testnet Asset Note:** Testnet deployments use native XLM SAC (`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`) for frictionless Friendbot verification; Mainnet targets Circle USDC SAC (`CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75`, SCF Milestone 1).

## 60-Second Judge Verification Guide

1. Open **https://vane.aethereal.top/vaults/usdc** and verify live Soroban Testnet RPC state (`totalAssets`, `sharePrice`, `highWaterMark`, and per-venue telemetry).
2. Connect Freighter (Stellar Testnet) to deposit, mint `vUSDC` (`SEP-41`), or redeem shares against the live router.
3. Open **https://vane.aethereal.top/risk** to inspect the live Protocol 30 (`CAP-84` & `CAP-87`) proof panel and test the `x402` endpoint:
   - `GET https://vane.aethereal.top/api/v1/vault/exposure` returns live on-chain exposure JSON (`HTTP 200`).
   - `GET https://vane.aethereal.top/api/v1/agent/risk-graph` without `X-PAYMENT` returns `HTTP 402` (`X-Payment-Required` challenge).
   - Passing a confirmed payment TX hash (`>= 0.001` USDC/XLM to `payTo` on Horizon `/operations`) unlocks `HTTP 200` once and blocks replay.

## Protocol 30 ("Bell") Native On-Chain Proofs

| Capability | Proof Detail | Stellar Expert |
|---|---|---|
| **CAP-84 `W...` Muxed Contract Sub-Account** | `deposit_muxed` (`muxed_id: 1042`, `WCVMOEM3VGAZXD37PCP25OXACNH3AEMTMQ353RS33RN3GJJ4VP276AAAAAAAAAAECLIN2`) | [Verify TX](https://stellar.expert/explorer/testnet/tx/a7148a281b196af29ccede6b5a64b1e97db5c9c26b7b3269c06bb700177cd410) |
| **CAP-87 `ML-DSA-65` PQ Key Registration** | `set_guardian_pq_key` (`1,952`-byte NIST FIPS-204 verifying key) | [Verify TX](https://stellar.expert/explorer/testnet/tx/a21b7254d00a9075835d1a5aa2380ddde810d08655ad636d0ea4f1883f7b52e2) |
| **CAP-87 `ML-DSA-65` PQ Emergency Pause** | `pq_emergency_pause(true)` verified by `env.crypto().ml_dsa_65_verify` | [Verify TX](https://stellar.expert/explorer/testnet/tx/51d2a19b4464dbd0042f087f9dbddd205f227675a8817eeaa308805c796b4a47) |
| **CAP-87 `ML-DSA-65` PQ Unpause (Nonce #1)** | `pq_emergency_pause(false)` with replay-protected nonce increment | [Verify TX](https://stellar.expert/explorer/testnet/tx/b81c9c5cbc4030a974958179fd78f6e2e3e336ce649dae8764050f7610cd46eb) |
| **Live Blend V2 CPI Supply & Accrual** | `vane-adapter-blend` supplies to live Blend V2 pool `CCEBVD...4HGF` (`b_rate` `1e12` + live `get_reserve` metrics) | [Verify TX](https://stellar.expert/explorer/testnet/tx/a7148a281b196af29ccede6b5a64b1e97db5c9c26b7b3269c06bb700177cd410) |
| **Live Horizon `x402` Payment Proof** | Confirmed Horizon payment to `GDKGQ63Q...GFXBCL` (`0.01 XLM`) | [Verify TX](https://stellar.expert/explorer/testnet/tx/64b212aeddd9a843e07388cd4370c11e20d0f39810f9f2320cc5eddb16026188) |

## Architecture & Security Design

- **Four-Role Separation & 2-Step Ownership:** `Owner`, `Curator`, `Allocator`, and `Guardian` permissions are strictly separated on-chain, with `propose_owner` / `accept_owner`.
- **Protocol 30 Native Safeguards:** `CAP-84` `MuxedAddress` (`W...`) sub-account attribution (`deposit_muxed`, `transfer`) and `CAP-87` NIST FIPS-204 `ML-DSA-65` post-quantum Guardian kill-switch (`pq_emergency_pause`, `pq_force_mark_impaired`).
- **On-Chain Risk Guardrails:** Relative caps (`max_allocation_bps`), absolute caps (`max_absolute_cap`), utilization ceilings (`max_util_bps`), rebalance NAV slippage guard (`max_rebalance_slippage_bps`), and `remove_adapter` lifecycle cleanup.
- **Asymmetric Timelock & Anti-Sandwich:** `24h` timelock for cap hikes, fee increases, timelock reductions, and un-impairment; `0s` instant cuts, Guardian `force_mark_impaired`, `VIRTUAL_OFFSET = 1_000_000`, `TrackedIdleAssets`, and weighted linear `ProfitUnlockPeriod` (`6h`).
- **High-Water Mark (HWM) Fees:** 0% deposit/withdraw fees, 0% management fee, and a 10% performance fee strictly above the historical High-Water Mark (70% Curator / 30% Protocol Treasury).

## Live Stellar Testnet Deployments (Protocol 30)

| Component | Mode | Contract ID |
|---|---|---|
| `vane-router` | Core Vault (`CAP-84` + `CAP-87`) | `CCVMOEM3VGAZXD37PCP25OXACNH3AEMTMQ353RS33RN3GJJ4VP276MQC` |
| `Blend FixedV2 Pool` | **Live Blend V2 CPI** (`vane-adapter-blend`) | `CD3ULDMBUDKXQLSRXPI3HJVAX576DCYZD4HNWCZKU7ZBR2Y3BJPQBJLQ` |
| `DeFindex Autocompound Vault` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CCU4CILCHHEG5X6NRDXGDZH7JVDXQYSHJQEUPABA35XXTNCRHEXEHOYY` |
| `Spectra Fixed-Rate RWA` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CCOQP3IEKMME2ZNJTHYHOZGWBHX5PGL2XW4Y6ACRMKO3DB4RGLOEB5MM` |
| `Curve Stable Pool` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CB3SPRLZLE3STLGE2SX6JATNYD5FQXVW62HAEK25Y7D4KNC75ZLS2OC2` |
| `Templar Precept Lending` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CCPBFD4V6HB6MPSTANSUYGVNCUXQUCYA3UPACYFGOLZDRTSSGMGUWDPY` |
| `XOXNO Lending Hub` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CBJQXU6LBLGWCNVGYAPQ2DWLO7PUNPKGP3AU5O7PFAFT67RG72EPG6QE` |
| `Aquarius Stable LP` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CDB6U6KOQEOF42WDHXDOIL4GOZEZ2QYK7V2ZL7ARVKIQCN6Q3KFVELCG` |
| `Soroswap Stable LP` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CCI4PJVMSBFYIADXV2QW3ZREUBOF6BDPHIS6VZXFPTKV2VSNBACRYO4I` |
| `Zenex Perps Vault` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CAH6PKOGTXZ3LBWLKZ7OJN5YHS55CGG3EGRURLNGON2Y2YESOTXRB6JG` |
| `AXIS Orderbook Vault` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CBDD73FQOHVYVHEM6QPANTA55PXMPC6BEFUXABZWCFTEIEPVSEA73G3B` |

*(Honest Deployment Disclosure: Slot #1 `Blend FixedV2 Pool` executes real live Soroban CPI calls against Blend V2 Testnet pool `CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF`. Slots #2 to #10 use `vane-adapter` testnet sandbox reserve contracts to demonstrate multi-venue water-filling rebalancing and risk isolation prior to SCF Mainnet Milestone 1 production CPI audits.)*

## Repository Structure

- `contracts/vane-router/`: Core curated yield router vault (`soroban-sdk 30.0.0`, 63 unit/E2E/audit/CAP-84/CAP-87 tests).
- `contracts/vane-adapter-blend/`: Live Blend V2 protocol CPI adapter (`b_rate` `1e12` accounting, on-chain `BlendReserveData` utilization/backstop/APY derivation, `BLND` reward sweep, 4 tests).
- `contracts/vane-adapter/`: Standardized SEP-41 testnet sandbox yield venue adapter.
- `packages/sdk/`: `@vane/sdk` TypeScript SDK and embeddable Partner Widget builder.
- `packages/cli/`: `@vane/cli` Operator & Guardian CLI (`--dry-run` / `--send`).
- `services/keeper/`: `@vane/keeper` automated water-filling rebalancer and Telegram/Discord alerting Worker.
- `services/indexer/`: `@vane/indexer` Cloudflare D1 historical snapshot indexer, DefiLlama TVL feed, and `/api/v1/*` x402 API.
- `web/`: React 19 + Vite 6 + Tailwind CSS v4 + Stellar Wallets Kit frontend (`/`, `/vaults/*`, `/risk`, `/docs/*`, `/legal/*`, `/verify`, `/ops`).
- `docs/`: `PRD.md`, `ADR.md`, `SPEC.md`, `MEMORY.md`, `UAT.md`, `SCF-PROPOSAL.md`, and `INCIDENT-RUNBOOK.md`.

## Quick Start

```bash
# 1. Smart contracts (67 Rust tests)
cd contracts && cargo test && stellar contract build

# 2. Frontend
cd web && npm install && npm test && npm run build

# 3. SDK / CLI / Keeper / Indexer
cd packages/sdk && npm install && npm test
cd packages/cli && npm install && npm test
cd services/keeper && npm install && npm test
cd services/indexer && npm install && npm test
```
