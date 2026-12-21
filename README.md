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
| **CAP-84 `W...` Muxed Contract Sub-Account** | `deposit_muxed` (`muxed_id: 1042`, `WCGE6SKW3CDJJVLDC4L4LMVGS63SUXL7TVURSZKRIBOPBJIJOELNCAAAAAAAAAAECKT2U`) | [Verify TX](https://stellar.expert/explorer/testnet/tx/e3774dd506dc894039c41d09dba8ddcbc907b62b59dc71d37e005bbd8626aba4) |
| **CAP-87 `ML-DSA-65` PQ Key Registration** | `set_guardian_pq_key` (`1,952`-byte NIST FIPS-204 verifying key) | [Verify TX](https://stellar.expert/explorer/testnet/tx/cc5e402403330bb4a6834f5232f28ed0eb85ff0dd3b3824eb1a199cc67190e08) |
| **CAP-87 `ML-DSA-65` PQ Emergency Pause** | `pq_emergency_pause(true)` verified by `env.crypto().ml_dsa_65_verify` + `network_id` | [Verify TX](https://stellar.expert/explorer/testnet/tx/2a729c1e113ab3808442479d23b953cc117b0a635a0bd42b85b689d4c5a05aae) |
| **CAP-87 `ML-DSA-65` PQ Unpause (Replay-Protected)** | `pq_emergency_pause(false)` with replay-protected nonce increment | [Verify TX](https://stellar.expert/explorer/testnet/tx/dbe881d906be397beba2bf36ded03595a467a5b12dbf9cb2164b903516cc06b7) |
| **ERC-4626 Exact-Out `mint` & `withdraw_assets`** | Exact-share `mint(5 vUSDC)` + exact-asset `withdraw_assets(5 USDC)` with ceiling rounding | [Mint TX](https://stellar.expert/explorer/testnet/tx/10b686b85acde99549a2720d02ad2b5347be0628b05c3b61fc435408bbb3146f) / [Withdraw TX](https://stellar.expert/explorer/testnet/tx/18c49d74b4c49f6628959d3640f73f1d8983f9407d69a31d73582ec28b7b7460) |
| **Timelocked WASM Upgrade & Guardian Revoke** | `submit_upgrade(sha256)` 24h user exit window + `revoke_pending_upgrade` | [Submit TX](https://stellar.expert/explorer/testnet/tx/7e86aacf5a676b9b9e3dd2c8c37c93f70b95474f3a44e38c324076447cfa8f27) / [Revoke TX](https://stellar.expert/explorer/testnet/tx/7de248101f3b94b6f0e59d48af574e2e747701ef8baf7533773b2c63dfd2bd97) |
| **Live Blend V2 CPI Utilization Guard** | Live Blend V2 pool `CCEBVD...4HGF` at `97.97%` util auto-isolated into `WindDown` (`0%` cap) | [Router State](https://stellar.expert/explorer/testnet/contract/CCGE6SKW3CDJJVLDC4L4LMVGS63SUXL7TVURSZKRIBOPBJIJOELNDZTT) |
| **Live Horizon `x402` Payment Proof** | Confirmed Horizon payment to `GDKGQ63Q...GFXBCL` (`0.01 XLM`, issuer-checked) | [Verify TX](https://stellar.expert/explorer/testnet/tx/4dc17e030350718921fdde486f56ac35b53890da9489331645800d42b07aa04e) |

## Architecture & Security Design

- **Four-Role Separation & 2-Step Ownership:** `Owner`, `Curator`, `Allocator`, and `Guardian` permissions are strictly separated across 4 distinct on-chain addresses, with `propose_owner` / `accept_owner`.
- **Dynamic Utilization-Adjusted Caps & Proportional Water-Filling:** Both on-chain `auto_route_idle` (`get_dynamic_cap` / `get_dynamic_targets`) and the off-chain keeper dynamically taper effective caps from `75%` of `max_util_bps` down to `0%` above `max_util_bps`, distributing capital proportionally across all healthy venues in 3 passes.
- **Protocol 30 Native Safeguards:** `CAP-84` `MuxedAddress` (`W...`) sub-account attribution (`deposit_muxed`, `transfer`) and `CAP-87` NIST FIPS-204 `ML-DSA-65` post-quantum Guardian kill-switch (`pq_emergency_pause`, `pq_force_mark_impaired`).
- **On-Chain Risk Guardrails:** Hard `90%` utilization ceiling (`MAX_UTIL_HARD_CAP_BPS = 9_000`), full ERC-4626 symmetry (`deposit`, `mint`, `withdraw`, `withdraw_assets`, `preview_*`, `max_deposit`, `max_withdraw`) + SEP-41 `burn`/`burn_from`, timelocked WASM upgradeability (`submit_upgrade` / `accept_upgrade` / `revoke_pending_upgrade`), relative caps (`max_allocation_bps`), absolute caps (`max_absolute_cap`), multi-dimensional group caps (`set_group_cap` / `set_adapter_group`), global `deposit_limit`, curator-ordered `withdraw_queue`, permissionless `force_deallocate`, read-only reentrancy guard on NAV views (`share_price`, `total_assets`, `preview_*`), rebalance NAV slippage guard (`max_rebalance_slippage_bps`), and `remove_adapter` lifecycle cleanup.
- **Asymmetric Timelock & Anti-Sandwich:** `24h` timelock for cap hikes, fee increases, timelock reductions, and un-impairment; `0s` instant cuts, Guardian `force_mark_impaired`, `VIRTUAL_OFFSET = 1_000_000`, `TrackedIdleAssets`, and weighted linear `ProfitUnlockPeriod` (`6h`).
- **High-Water Mark (HWM) Fees:** 0% deposit/withdraw fees, 0% management fee, and a 10% performance fee strictly above the historical High-Water Mark (70% Curator / 30% Protocol Treasury).

## Live Stellar Testnet Deployments (Protocol 30, 100% Real CPI)

| Component | Target Protocol / Mode | Contract ID |
|---|---|---|
| `vane-router` | Core Vault (`CAP-84` + `CAP-87`) | `CCGE6SKW3CDJJVLDC4L4LMVGS63SUXL7TVURSZKRIBOPBJIJOELNDZTT` |
| `Blend FixedV2 Pool` | **Live Blend V2 CPI** (`CCEBVD...4HGF`) | `CDESEGG6YUUCJEBKDRL65FKGVDUKUD4XQLJRPBSCOLTFCVIEHQM2DRHK` |
| `DeFindex XLM Vault` | **Live DeFindex CPI** (`CCLV4H...FSF6`) | `CCIMAOYTM4GVJK36CZLGOHGSNEAFTWKS6GAC62RXKZX6G6SAIYMBSBVO` |
| `Soroswap XLM/USDC LP` | **Live Soroswap CPI** (`CCBX3N...7RQS`) | `CD522NYPNL4B5UNRDXHQPMDZNFTOYPTV7UX5VIZGN2AFK52DFGKSETJX` |
| `Soroswap XLM/bUSDC LP` | **Live Soroswap CPI** (`CBR76W...YM3V`) | `CBAVW372WOXLSF4MIGD6ZEFFUOJIO2BYSRLWP6YRFGHRB2LLE7SIT76U` |
| `Aquarius Stableswap LP` | **Live Aquarius CPI** (`CDYWN3...QJPB`) | `CDWYN6HSUUTVTS6JA3DC27QXCQQT5QSGEJZ7DUCWC55QJCMQJE7JUYBA` |

*(Zero Testnet sandbox adapters deployed: 100% of active routing slots execute real Soroban CPI calls against live Stellar Protocol 30 Testnet DeFi contracts.)*

## Repository Structure

- `contracts/vane-router/`: Core curated yield router vault (`soroban-sdk 30.0.0`, 75 unit/E2E/audit/CAP-84/CAP-87/ERC-4626/upgrade tests).
- `contracts/vane-adapter-blend/`: Live Blend V2 protocol CPI adapter (`b_rate` `1e12` accounting, on-chain `BlendReserveData` utilization/backstop/APY derivation, `BLND` reward sweep, 4 tests).
- `contracts/vane-adapter-defindex/`: Live DeFindex protocol CPI adapter (`CCLV4H...FSF6` share NAV & single-sided withdrawal, 1 test).
- `contracts/vane-adapter-soroswap/`: Live Soroswap AMM pair CPI adapter (`CCBX3N...7RQS` & `CBR76W...YM3V` zap LP deposit/withdraw, 1 test).
- `contracts/vane-adapter-aquarius/`: Live Aquarius Stableswap CPI adapter (`CDYWN3...QJPB` single-coin exit & kill-switch guard, 1 test).
- `contracts/vane-adapter/`: Standardized SEP-41 adapter trait mock used in router unit tests.
- `packages/sdk/`: `@vane/sdk` TypeScript SDK and embeddable Partner Widget builder.
- `packages/cli/`: `@vane/cli` Operator & Guardian CLI (`--dry-run` / `--send`).
- `services/keeper/`: `@vane/keeper` automated water-filling rebalancer and Telegram/Discord alerting Worker.
- `services/indexer/`: `@vane/indexer` Cloudflare D1 historical snapshot indexer, DefiLlama TVL feed, and `/api/v1/*` x402 API.
- `web/`: React 19 + Vite 6 + Tailwind CSS v4 + Stellar Wallets Kit frontend (`/`, `/vaults/*`, `/risk`, `/docs/*`, `/legal/*`, `/verify`, `/ops`).
- `docs/`: `PRD.md`, `ADR.md`, `SPEC.md`, `MEMORY.md`, `UAT.md`, `SCF-PROPOSAL.md`, and `INCIDENT-RUNBOOK.md`.

## Quick Start

```bash
# 1. Smart contracts (93 Rust tests)
cd contracts && cargo test && stellar contract build

# 2. Frontend
cd web && npm install && npm test && npm run build

# 3. SDK / CLI / Keeper / Indexer
cd packages/sdk && npm install && npm test
cd packages/cli && npm install && npm test
cd services/keeper && npm install && npm test
cd services/indexer && npm install && npm test
```
