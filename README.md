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
| **CAP-84 `W...` Muxed Contract Sub-Account** | `deposit_muxed` (`muxed_id: 1042`, `WA3ZVDWANZK2CVHNSKHAKKEJZOJVX6BJ25JHEYAUKULSDWZPMC3NIAAAAAAAAAAECJPRA`) | [Verify TX](https://stellar.expert/explorer/testnet/tx/0a0a26781fafed733081c3bf3b9d36cbe40e1cf1e08a1346b71f1418ce528e92) |
| **CAP-87 `ML-DSA-65` PQ Key Registration** | `set_guardian_pq_key` (`1,952`-byte NIST FIPS-204 verifying key) | [Verify TX](https://stellar.expert/explorer/testnet/tx/692eb19722e992ba8772d45c125b7638a3502b4506fb87d1c67f312a5b143911) |
| **CAP-87 `ML-DSA-65` PQ Emergency Pause** | `pq_emergency_pause(true)` verified by `env.crypto().ml_dsa_65_verify` + `network_id` | [Verify TX](https://stellar.expert/explorer/testnet/tx/e80f2e7cd23882dff143a87b2a0552b69ff322907c9556408d444f511a702bb2) |
| **CAP-87 `ML-DSA-65` PQ Unpause (Nonce #1)** | `pq_emergency_pause(false)` with replay-protected nonce increment | [Verify TX](https://stellar.expert/explorer/testnet/tx/115fa827b930d117513e7639e55aeac011c893c750360da9ac15dbfada5fcd4a) |
| **Live Blend V2 CPI Supply & Accrual** | `vane-adapter-blend` supplies to live Blend V2 pool `CCEBVD...4HGF` (`b_rate` `1e12` + live `get_reserve` metrics) | [Verify TX](https://stellar.expert/explorer/testnet/tx/0a0a26781fafed733081c3bf3b9d36cbe40e1cf1e08a1346b71f1418ce528e92) |
| **Live Blend V2 CPI Evacuation & `WindDown`** | Rebalanced `$900.08` out of >97% utilized Blend Testnet pool + instant 0s `WindDown` cap cut (`0%`) | [Evacuate TX](https://stellar.expert/explorer/testnet/tx/657ddfd74643a823075f7a662c925ad6176a151f3a56a1d94658df2af88dbe1d) / [WindDown TX](https://stellar.expert/explorer/testnet/tx/e43de9c9160f191d7f298d298920192a84de1235b6e4d294562cc09cc0ddded3) |
| **Live Horizon `x402` Payment Proof** | Confirmed Horizon payment to `GDKGQ63Q...GFXBCL` (`0.01 XLM`, issuer-checked) | [Verify TX](https://stellar.expert/explorer/testnet/tx/84000c09f02a11cca4236c97832e1966ffe57534d5d0a531c0af18f657f79be5) |

## Architecture & Security Design

- **Four-Role Separation & 2-Step Ownership:** `Owner`, `Curator`, `Allocator`, and `Guardian` permissions are strictly separated on-chain, with `propose_owner` / `accept_owner`.
- **Protocol 30 Native Safeguards:** `CAP-84` `MuxedAddress` (`W...`) sub-account attribution (`deposit_muxed`, `transfer`) and `CAP-87` NIST FIPS-204 `ML-DSA-65` post-quantum Guardian kill-switch (`pq_emergency_pause`, `pq_force_mark_impaired`).
- **On-Chain Risk Guardrails:** Hard `90%` utilization ceiling (`MAX_UTIL_HARD_CAP_BPS = 9_000`), relative caps (`max_allocation_bps`), absolute caps (`max_absolute_cap`), multi-dimensional group caps (`set_group_cap` / `set_adapter_group`), global `deposit_limit` + `max_deposit` + `max_withdraw`, curator-ordered `withdraw_queue`, permissionless `force_deallocate`, read-only reentrancy guard on NAV views (`share_price`, `total_assets`, `preview_*`), rebalance NAV slippage guard (`max_rebalance_slippage_bps`), and `remove_adapter` lifecycle cleanup.
- **Asymmetric Timelock & Anti-Sandwich:** `24h` timelock for cap hikes, fee increases, timelock reductions, and un-impairment; `0s` instant cuts, Guardian `force_mark_impaired`, `VIRTUAL_OFFSET = 1_000_000`, `TrackedIdleAssets`, and weighted linear `ProfitUnlockPeriod` (`6h`).
- **High-Water Mark (HWM) Fees:** 0% deposit/withdraw fees, 0% management fee, and a 10% performance fee strictly above the historical High-Water Mark (70% Curator / 30% Protocol Treasury).

## Live Stellar Testnet Deployments (Protocol 30)

| Component | Mode | Contract ID |
|---|---|---|
| `vane-router` | Core Vault (`CAP-84` + `CAP-87`) | `CA3ZVDWANZK2CVHNSKHAKKEJZOJVX6BJ25JHEYAUKULSDWZPMC3NJDDE` |
| `Blend FixedV2 Pool` | **Live Blend V2 CPI** (`vane-adapter-blend`) | `CDJNLQCUBBNR3O7UVAVK4K4WQRO3YHY6UCZ3V5KSA3PFI3PV2DTADWVT` |
| `DeFindex Autocompound Vault` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CAQZUIC5GRYDPJUYCJHV7EM6JKDDXW4AXLJ4XKAKCM462OZLRC7EKDY7` |
| `Spectra Fixed-Rate RWA` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CB66LATS23LVSLQP75CBUDBBGED56WSWNG4GCB72TMPBVF34EBUQATLY` |
| `Curve Stable Pool` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CBHMTABOYEL3TAWQC3EORWDYPNG4LHB7IVBJJ5SP36T57GYESMCROPNS` |
| `Templar Precept Lending` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CCDFEBGXJRPSX2FQJYBC6UWPENM3DWDJFEFGHUC67UZFYBNAOVD5QXLQ` |
| `XOXNO Lending Hub` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CDSSIOCJA7GG6ND72EXCYS5Y7RKORSJLGYDGYNBZXO43I2K3FKWEUPCI` |
| `Aquarius Stable LP` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CAOQJQGS6AIIUT5GUHHXC6L76ZWGCRVCSM5L5GLXYNJWGJJFGIFW7ISB` |
| `Soroswap Stable LP` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CBIJLVAOYXNLJDMIZHN7EMQRJ43VOIRS5LZQ6RXIDPR45N6S772B2WLK` |
| `Zenex Perps Vault` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CA2VAZWPVBBPGFSXDHV2OTCYIEA4GSKZI7L5OJ6OFTYWLG4YIHCP6RIV` |
| `AXIS Orderbook Vault` | Testnet Sandbox Reserve Adapter (`vane-adapter`) | `CA7GPZX35ON65XMIQUV2TNVQUFL5JWY5K4IOCZ57HVJXYDYHKN7AFKUF` |

*(Honest Deployment Disclosure: Slot #1 `Blend FixedV2 Pool` executes real live Soroban CPI calls against Blend V2 Testnet pool `CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF`. Slots #2 to #10 use `vane-adapter` testnet sandbox reserve contracts to demonstrate multi-venue water-filling rebalancing and risk isolation prior to SCF Mainnet Milestone 1 production CPI audits.)*

## Repository Structure

- `contracts/vane-router/`: Core curated yield router vault (`soroban-sdk 30.0.0`, 72 unit/E2E/audit/CAP-84/CAP-87 tests).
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
# 1. Smart contracts (76 Rust tests)
cd contracts && cargo test && stellar contract build

# 2. Frontend
cd web && npm install && npm test && npm run build

# 3. SDK / CLI / Keeper / Indexer
cd packages/sdk && npm install && npm test
cd packages/cli && npm install && npm test
cd services/keeper && npm install && npm test
cd services/indexer && npm install && npm test
```
