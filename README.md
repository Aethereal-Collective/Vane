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
| **CAP-84 `W...` Muxed Contract Sub-Account** | `deposit_muxed` (`muxed_id: 1042`, `WD53S3NRWKAD3H55JP3BHFDNC2WI2Q7YDEL5DYB22FD4PGBNEU4RQAAAAAAAAAAECKNXM`) | [Verify TX](https://stellar.expert/explorer/testnet/tx/cdbeba14e6e44646166b15396601735c7c44306d0bd0ab2646800a3925426cb9) |
| **CAP-87 `ML-DSA-65` PQ Key Registration** | `set_guardian_pq_key` (`1,952`-byte NIST FIPS-204 verifying key) | [Verify TX](https://stellar.expert/explorer/testnet/tx/a1cda9b631224daad48398de5d107ccd0235dec663f2610d6e6443984a8419f1) |
| **CAP-87 `ML-DSA-65` PQ Emergency Pause** | `pq_emergency_pause(true)` verified by `env.crypto().ml_dsa_65_verify` + `network_id` | [Verify TX](https://stellar.expert/explorer/testnet/tx/4a073f495491c39d2dd190b8376242c136a6128c9a40a39f9b36859811c342f1) |
| **CAP-87 `ML-DSA-65` PQ Unpause (Nonce #1)** | `pq_emergency_pause(false)` with replay-protected nonce increment | [Verify TX](https://stellar.expert/explorer/testnet/tx/1fc493365f9e1449353379dddb5b5cffb2e9eb32a1f5474fca976b53253aabdf) |
| **ERC-4626 Exact-Out `mint` & `withdraw_assets`** | Exact-share `mint(5 vUSDC)` + exact-asset `withdraw_assets(5 USDC)` with ceiling rounding | [Mint TX](https://stellar.expert/explorer/testnet/tx/06c516e85d2116e79f61ee5065cd1a1de9f2badec0066db5ce84e953ba470bf9) / [Withdraw TX](https://stellar.expert/explorer/testnet/tx/51f4ce8b50699d5e761bd07e1ac41786205668dbca8ba9dcd2201efe1aee2641) |
| **Timelocked WASM Upgrade & Guardian Revoke** | `submit_upgrade(sha256)` 24h user exit window + `revoke_pending_upgrade` | [Submit TX](https://stellar.expert/explorer/testnet/tx/5a1ee4b3a848b53c5170662c7d48d55735156c08d8bcf6598061d8df67eee67c) / [Revoke TX](https://stellar.expert/explorer/testnet/tx/3999777685b28eb7ae8238c3dc696bbbad4075a2ce19ebd8aa54a986cedf3913) |
| **Live Blend V2 CPI Utilization Guard** | Live Blend V2 pool `CCEBVD...4HGF` at `97.88%` util auto-isolated into `WindDown` (`0%` cap) | [Router State](https://stellar.expert/explorer/testnet/contract/CD53S3NRWKAD3H55JP3BHFDNC2WI2Q7YDEL5DYB22FD4PGBNEU4RQY2G) |
| **Live Horizon `x402` Payment Proof** | Confirmed Horizon payment to `GDKGQ63Q...GFXBCL` (`0.01 XLM`, issuer-checked) | [Verify TX](https://stellar.expert/explorer/testnet/tx/4d274e5bd211f19879c1bff051f5cac6e7360dfd3275d9929a74eb8f6d99d95a) |

## Architecture & Security Design

- **Four-Role Separation & 2-Step Ownership:** `Owner`, `Curator`, `Allocator`, and `Guardian` permissions are strictly separated on-chain, with `propose_owner` / `accept_owner`.
- **Protocol 30 Native Safeguards:** `CAP-84` `MuxedAddress` (`W...`) sub-account attribution (`deposit_muxed`, `transfer`) and `CAP-87` NIST FIPS-204 `ML-DSA-65` post-quantum Guardian kill-switch (`pq_emergency_pause`, `pq_force_mark_impaired`).
- **On-Chain Risk Guardrails:** Hard `90%` utilization ceiling (`MAX_UTIL_HARD_CAP_BPS = 9_000`), full ERC-4626 symmetry (`deposit`, `mint`, `withdraw`, `withdraw_assets`, `preview_*`, `max_deposit`, `max_withdraw`) + SEP-41 `burn`/`burn_from`, timelocked WASM upgradeability (`submit_upgrade` / `accept_upgrade` / `revoke_pending_upgrade`), relative caps (`max_allocation_bps`), absolute caps (`max_absolute_cap`), multi-dimensional group caps (`set_group_cap` / `set_adapter_group`), global `deposit_limit`, curator-ordered `withdraw_queue`, permissionless `force_deallocate`, read-only reentrancy guard on NAV views (`share_price`, `total_assets`, `preview_*`), rebalance NAV slippage guard (`max_rebalance_slippage_bps`), and `remove_adapter` lifecycle cleanup.
- **Asymmetric Timelock & Anti-Sandwich:** `24h` timelock for cap hikes, fee increases, timelock reductions, and un-impairment; `0s` instant cuts, Guardian `force_mark_impaired`, `VIRTUAL_OFFSET = 1_000_000`, `TrackedIdleAssets`, and weighted linear `ProfitUnlockPeriod` (`6h`).
- **High-Water Mark (HWM) Fees:** 0% deposit/withdraw fees, 0% management fee, and a 10% performance fee strictly above the historical High-Water Mark (70% Curator / 30% Protocol Treasury).

## Live Stellar Testnet Deployments (Protocol 30, 100% Real CPI)

| Component | Target Protocol / Mode | Contract ID |
|---|---|---|
| `vane-router` | Core Vault (`CAP-84` + `CAP-87`) | `CD53S3NRWKAD3H55JP3BHFDNC2WI2Q7YDEL5DYB22FD4PGBNEU4RQY2G` |
| `Blend FixedV2 Pool` | **Live Blend V2 CPI** (`CCEBVD...4HGF`) | `CC7VOPJJ5UFIJZO34PGT2UDL4Z3L5XWSNTHA4RTRDCJMX4FHL5IBGBRD` |
| `DeFindex XLM Vault` | **Live DeFindex CPI** (`CCLV4H...FSF6`) | `CCQXODJW35XRKYABQN6GLDABVRIWEIKYOSFGNGRKF4KXG5A7ZHOQ7RIC` |
| `Soroswap XLM/USDC LP` | **Live Soroswap CPI** (`CCBX3N...7RQS`) | `CATOGEOB5CKMUTAXX6NWKVIMYZYFYMH32VSITDVCFYZBC2GQMT6WXVZN` |
| `Soroswap XLM/bUSDC LP` | **Live Soroswap CPI** (`CBR76W...YM3V`) | `CAN4AWFHJGWVUIHGO2V3G6KOPCSQW42CL5GA5FYF3OX4HUXYLF4COQDS` |
| `Aquarius Stableswap LP` | **Live Aquarius CPI** (`CDYWN3...QJPB`) | `CA3XUBAKVTVHKSP2KLB3XRGTHR56OE3P77R5KKYR4ZBJY3FOJEMPIJQ3` |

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
# 1. Smart contracts (82 Rust tests)
cd contracts && cargo test && stellar contract build

# 2. Frontend
cd web && npm install && npm test && npm run build

# 3. SDK / CLI / Keeper / Indexer
cd packages/sdk && npm install && npm test
cd packages/cli && npm install && npm test
cd services/keeper && npm install && npm test
cd services/indexer && npm install && npm test
```
