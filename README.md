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
| **CAP-84 `W...` Muxed Contract Sub-Account** | `deposit_muxed` (`muxed_id: 1042`, `WASMFF7EWS4Q7HHSDDKIVEPZ5IXX4OH2KDSDT2DL6XS3A4P4WYG6IAAAAAAAAAAECIMMK`) | [Verify TX](https://stellar.expert/explorer/testnet/tx/b9504f4d95c9ac7daec03744aa7dd35f07fd0c55ab546ec273d15cf4acad1553) |
| **CAP-87 `ML-DSA-65` PQ Key Registration** | `set_guardian_pq_key` (`1,952`-byte NIST FIPS-204 verifying key) | [Verify TX](https://stellar.expert/explorer/testnet/tx/b1edfa4dca5a58f3797246f87c5721294bcf376733d50ee660f2c7319a48e43b) |
| **CAP-87 `ML-DSA-65` PQ Emergency Pause** | `pq_emergency_pause(true)` verified by `env.crypto().ml_dsa_65_verify` + `network_id` | [Verify TX](https://stellar.expert/explorer/testnet/tx/a4b2779af504baa1684c7168e47e86f415ff9e225e1cbb7bcaeb3f17ab57a60b) |
| **CAP-87 `ML-DSA-65` PQ Unpause (Nonce #1)** | `pq_emergency_pause(false)` with replay-protected nonce increment | [Verify TX](https://stellar.expert/explorer/testnet/tx/8021e30e7254017e85b68d3ba1b0d7bf2c653aaf24c76c161e3bb6eb85283379) |
| **ERC-4626 Exact-Out `mint` & `withdraw_assets`** | Exact-share `mint(5 vUSDC)` + exact-asset `withdraw_assets(5 USDC)` with ceiling rounding | [Mint TX](https://stellar.expert/explorer/testnet/tx/d48abe2fae433f68a7c1c00a62e939974d4dce40ad430d4863711c0d1d17d8ab) / [Withdraw TX](https://stellar.expert/explorer/testnet/tx/86df9499f9750ae963cdd2ec556355cfc864ef60a88d127053db9f2d4958cbee) |
| **Timelocked WASM Upgrade & Guardian Revoke** | `submit_upgrade(sha256)` 24h user exit window + `revoke_pending_upgrade` | [Submit TX](https://stellar.expert/explorer/testnet/tx/c6f84aca33ce01d0aa1fc8cdd3f86525cb86301d21b22ce511828fea55955f17) / [Revoke TX](https://stellar.expert/explorer/testnet/tx/53f936d7293eca8ef3e08880ef20f2451d58d0dd0b0a5b8101c834c53cb76697) |
| **Live Blend V2 CPI Utilization Guard** | Live Blend V2 pool `CCEBVD...4HGF` at `97.85%` util auto-isolated into `WindDown` (`0%` cap) | [Router State](https://stellar.expert/explorer/testnet/contract/CASMFF7EWS4Q7HHSDDKIVEPZ5IXX4OH2KDSDT2DL6XS3A4P4WYG6IZIZ) |
| **Live Horizon `x402` Payment Proof** | Confirmed Horizon payment to `GDKGQ63Q...GFXBCL` (`0.01 XLM`, issuer-checked) | [Verify TX](https://stellar.expert/explorer/testnet/tx/2c3e7d7689b3da8acc237c3323d4ba8edd1fe1c76235696a3a6422de61dc1455) |

## Architecture & Security Design

- **Four-Role Separation & 2-Step Ownership:** `Owner`, `Curator`, `Allocator`, and `Guardian` permissions are strictly separated on-chain, with `propose_owner` / `accept_owner`.
- **Protocol 30 Native Safeguards:** `CAP-84` `MuxedAddress` (`W...`) sub-account attribution (`deposit_muxed`, `transfer`) and `CAP-87` NIST FIPS-204 `ML-DSA-65` post-quantum Guardian kill-switch (`pq_emergency_pause`, `pq_force_mark_impaired`).
- **On-Chain Risk Guardrails:** Hard `90%` utilization ceiling (`MAX_UTIL_HARD_CAP_BPS = 9_000`), full ERC-4626 symmetry (`deposit`, `mint`, `withdraw`, `withdraw_assets`, `preview_*`, `max_deposit`, `max_withdraw`) + SEP-41 `burn`/`burn_from`, timelocked WASM upgradeability (`submit_upgrade` / `accept_upgrade` / `revoke_pending_upgrade`), relative caps (`max_allocation_bps`), absolute caps (`max_absolute_cap`), multi-dimensional group caps (`set_group_cap` / `set_adapter_group`), global `deposit_limit`, curator-ordered `withdraw_queue`, permissionless `force_deallocate`, read-only reentrancy guard on NAV views (`share_price`, `total_assets`, `preview_*`), rebalance NAV slippage guard (`max_rebalance_slippage_bps`), and `remove_adapter` lifecycle cleanup.
- **Asymmetric Timelock & Anti-Sandwich:** `24h` timelock for cap hikes, fee increases, timelock reductions, and un-impairment; `0s` instant cuts, Guardian `force_mark_impaired`, `VIRTUAL_OFFSET = 1_000_000`, `TrackedIdleAssets`, and weighted linear `ProfitUnlockPeriod` (`6h`).
- **High-Water Mark (HWM) Fees:** 0% deposit/withdraw fees, 0% management fee, and a 10% performance fee strictly above the historical High-Water Mark (70% Curator / 30% Protocol Treasury).

## Live Stellar Testnet Deployments (Protocol 30)

| Component | Mode | Contract ID |
|---|---|---|
| `vane-router` | Core Vault (`CAP-84` + `CAP-87`) | `CASMFF7EWS4Q7HHSDDKIVEPZ5IXX4OH2KDSDT2DL6XS3A4P4WYG6IZIZ` |
| `Blend FixedV2 Pool` | **Live Blend V2 CPI** (`vane-adapter-blend`) | `CD3WZDCPIO74WXNB4GR6NOG3HEG6OZABKAMCHDZ73VVPJWDDBTRSUHSN` |
| `DeFindex Autocompound Vault` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CDU7EHUWNOBHLKJLKK2J54NEXZ5DFJQFQPXIM7UQE63SZNTKXSVY6SZH` |
| `Spectra Fixed-Rate RWA` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CCMDF3ARQ4JYKH4XFGZVCU34VQQFIFJWBTQ6TPJ3SPQGE2CKNSWDVJJY` |
| `Curve Stable Pool` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CDGOECCTZSG6TZWVK4ODTNFEHRUTCFRQWOWN57U4WJ35YCTOJHL4VRWZ` |
| `Templar Precept Lending` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CDDF5PQUXCSSRMS6HSM6S6XTBXGBGZKGGVLOMFL5AODSDYNUZAOPBXKH` |
| `XOXNO Lending Hub` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CAVHVAYQHPKUYJ2WHEWDLLTDLUW7NOYUAMCUNU4TUE7LDNVJXDO6P64F` |
| `Aquarius Stable LP` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CBTBH5U76J5XQZ4YJE5AFXKH6WRDPB6AQ5QTVYLVSBMM2EQV33ZMZKO2` |
| `Soroswap Stable LP` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CA6FSDOTMT7RGY3B4LZCEJ4WXIQ45NNIL3DOUI25HU7TCNJPJ55OT65Y` |
| `Zenex Perps Vault` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CBEHXXZBWHPV4SWACPUFVGTAJJBSX2LKEWLDFYXA2IWTHEGRKWK2Z6PC` |
| `AXIS Orderbook Vault` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CD6ZEFEP3KQ7PIC4XVZA4MTIO2JCDMF5HR6K3NLCRMFTKVTC6X3VVFJW` |

*(Honest Deployment Disclosure: Slot #1 `Blend FixedV2 Pool` executes real live Soroban CPI calls against Blend V2 Testnet pool `CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF`. Slots #2 to #10 use `vane-adapter` testnet sandbox reserve contracts to demonstrate multi-venue water-filling rebalancing and risk isolation prior to SCF Mainnet Milestone 1 production CPI audits.)*

## Repository Structure

- `contracts/vane-router/`: Core curated yield router vault (`soroban-sdk 30.0.0`, 75 unit/E2E/audit/CAP-84/CAP-87/ERC-4626/upgrade tests).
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
# 1. Smart contracts (79 Rust tests)
cd contracts && cargo test && stellar contract build

# 2. Frontend
cd web && npm install && npm test && npm run build

# 3. SDK / CLI / Keeper / Indexer
cd packages/sdk && npm install && npm test
cd packages/cli && npm install && npm test
cd services/keeper && npm install && npm test
cd services/indexer && npm install && npm test
```
