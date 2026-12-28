# Vane

**One-sentence primitive:** Isolated single-asset curated yield vaults (`vUSDC`, `vXLM`, `vEUR`) on Stellar Protocol 30 that route deposits across real DeFi pools under hard on-chain utilization caps, intra-transaction flash-loan/velocity guards, and a `CAP-87` post-quantum Guardian kill-switch.

- **Live Production App:** https://vane.aethereal.top
- **Network:** Stellar Protocol 30 ("Bell") Testnet (`soroban-sdk 30.0.0`, `stellar-cli 30.0.1`)
- **Asset Isolation (`1 Asset : 1 Vault`):** Every vault accepts and routes strictly one SAC asset (`vUSDC` -> Circle USDC SAC, `vXLM` -> Native XLM SAC, `vEUR` -> Circle EURC SAC) with zero cross-asset mixing.
- **Smart Route Aggregator (`VaneZapper` v2):** Stateless Soroban zapper (`CBNNCQSF47VCBXU672TW6TZOBQQWM5I55JU33IY7NDMOZSAJDPXQBO2U`) evaluates Direct, 2-Hop, and Split routes atomically in 1 RPC call (`quote_best_route`, `zap_deposit`, `zap_deposit_multi_hop`, `zap_deposit_split`) with exact price impact and slippage guards, plus Horizon orderbook reference.
- **166-Currency Live Display FX:** Supports 28 curated currencies and 166 live ISO-4217 currencies via `open.er-api.com` plus live `XLM/USD` pricing with zero-decimal formatting (`IDR`, `JPY`, `KRW`, `VND`).
- **Vane Agent (`assistant-ui` + Vercel Chat SDK + 14-Tool MCP):** Conversational AI copilot with full UI parity (portfolio P&L, deposit/withdraw/zap prefill, transfer, harvest, faucet, slippage, theme, 166-currency FX, privacy mask, `/verify` auto-check), persistent multi-thread chat history, and strict non-custodial/XSS/prompt-injection guardrails.
- **14-Tool MCP Server & `@vane/mcp` Connector:** Streamable HTTP JSON-RPC 2.0 (`/api/mcp`) and standalone stdio connector (`packages/mcp`) with ready-to-use configs for Claude Desktop, Cursor, and Antigravity.

## 30-Second Walletless Judge Verification (No Wallet Needed; Varial & MetaMask Supported)

1. Open the homepage and scroll to **Built to protect your principal**.
2. Click **Run Live On-Chain Attack Lab** (zero wallet required). The frontend fires 5 real Soroban `simulateTransaction` exploits against the live Stellar Testnet contracts:
   - Forged 3,309-byte `CAP-87` `ML-DSA-65` pause signature -> rejected on-chain.
   - Blend v2.1 `> 90%` utilization (`> 90%` ceiling) -> `get_dynamic_cap` returns `0` (`WindDown` isolated).
   - Permissionless `force_deallocate` on healthy DeFindex pool -> reverted `Error(Contract, #32)`.
   - `accept_fee_increase` bypassing 24h timelock -> reverted `Error(Contract, #26)`.
   - `set_max_rate_bps(25_000)` (`> 200% APR` ceiling) -> rejected on-chain.
3. Click **Launch App** (zero blocking Terms modal or Cookie banner) to switch across `/vaults/usdc`, `/vaults/xlm`, and `/vaults/eur` and inspect live on-chain TVL, Net APY, and per-adapter CPI allocations.

## Live Multi-Vault Deployments (Stellar Testnet, 100% Real CPI)

| Vault | Underlying SAC | Router Contract | Seed Deposit Proof | Active CPI Adapters |
|---|---|---|---|---|
| **Vane USDC Vault (`vUSDC`)** | Circle USDC (`CBIELTK6...AMA`) | `CBO7VMBKABTWXAGGUMLTOMU4PQT4YDTUGY5VPX4FL4IIZENRXIGTDDBV` | [25 USDC TX](https://stellar.expert/explorer/testnet/tx/7bb214776b731c9272ac4986faacd2bf5e1bb7679c2c99334c1c59944a24db68) | Soroswap USDC/XLM LP (`CBJSQP54...BRSH`), Soroswap USDC/EURC LP (`CBTG7ZIP...JGFH`) |
| **Vane XLM Vault (`vXLM`)** | Native XLM (`CDLZFC3S...YSC`) | `CCFYXGQ6IT35R4JQRR2F4UNFCAQ75N5HN3YSPQT33T7VRTGLBLKMMQZL` | [100 XLM CAP-84 TX](https://stellar.expert/explorer/testnet/tx/7121818b5949947dcd3706dee86d0f35d6c32d4a393d6666862ed90df435ce0a) | Blend v2.1 (`CB2NZEOU...MPME`), DeFindex (`CCQU6HL5...5E5T`), Soroswap XLM/USDC (`CCEVVTKJ...PCIL`), Soroswap XLM/bUSDC (`CDI3DMNL...J2RV`), Aquarius (`CCMHUSD7...CQRL`) |
| **Vane EUR Vault (`vEUR`)** | Circle EURC (`CCUUDM43...CGZ`) | `CB23G4MHK6DNZDZSUEIAT3KPP4BDAIK6GY5SIZORSIDKJN3WHQZCFZFH` | [2.50 EURC TX](https://stellar.expert/explorer/testnet/tx/3f9f332d29d249ea0d1052b29d5492cc5c5342ccff15245026158d215e3c8841) | Soroswap EURC/XLM LP (`CCM5B3CL...WQZS`), Soroswap EURC/USDC LP (`CDJGFF4N...T4CP`) |

## Protocol 30 ("Bell") & Vault Hardening Architecture

- **Four-Role Separation & 2-Step Ownership:** `Owner`, `Curator`, `Allocator`, and `Guardian` permissions are separated across 4 distinct on-chain addresses (`propose_owner` / `accept_owner`).
- **Vault Hardening & Risk Guards (`vane-router`):**
  - `first_total_assets`: anchors `total_assets` at the start of `run_nonreentrant` so same-transaction flash deposits cannot inflate `relativeCap` or `group_cap` limits.
  - `abdicate(selector)`: irreversibly locks sensitive governance entrypoints (`roles`, `set_fee`, `fee_inc`, `tl_red`, `cap_inc`, `upgrade`, `max_rate`, `set_meta`) on-chain (`RouterError::SelectorAbdicated = 41`).
  - `set_max_rate_bps`: caps yield velocity per second up to `MAX_MAX_RATE_BPS = 20_000` (`200% APR`), locking excess yield spikes into `LockedProfit`.
- **Protocol 30 Native Safeguards:** `CAP-84` `MuxedAddress` (`W...`) sub-account attribution (`deposit_muxed`) and `CAP-87` NIST FIPS-204 `ML-DSA-65` post-quantum Guardian kill-switch (`pq_emergency_pause`, `pq_force_mark_impaired`) active across all 3 vaults.
- **Dynamic Utilization-Adjusted Caps:** Effective caps taper linearly from `75%` of `max_util_bps` down to `0%` above `max_util_bps` (`MAX_UTIL_HARD_CAP_BPS = 9_000`).
- **High-Water Mark (HWM) Fees:** 0% deposit/withdraw fees, 0% management fee, and 10% performance fee strictly above the historical High-Water Mark (70% Curator / 30% Protocol Treasury).

## Multi-Vault API, MCP & SDK (`?vault=usdc|xlm|eur`)

- **Public Live RPC Endpoints:** `/api/v1/vault/exposure?vault=usdc`, `/api/v1/vault/history?vault=usdc`, `/api/v1/alerts/check?vault=usdc` (supports `usdc`, `xlm`, `eur`).
- **x402 Agent Risk Graph:** `/api/v1/agent/risk-graph` returns `HTTP 402` challenge and settles via Stellar Horizon payment verification.
- **MCP Server (`/api/mcp`, `v2.0.0`):** Streamable HTTP JSON-RPC 2.0 server exposing **14 live tools** (`list_vaults`, `get_vault_exposure`, `get_user_position`, `get_safety_alerts`, `get_risk_graph`, `get_vault_history`, `preview_deposit`, `preview_withdraw`, `quote_smart_route`, `get_fx_rates`, `get_protocol30_status`, `build_deposit_xdr`, `build_withdraw_xdr`, `build_zap_deposit_xdr`) and **3 MCP resources** (`vane://vaults`, `vane://contracts`, `vane://fx/rates`).
- **Developer Packages:** [`packages/mcp`](packages/mcp/README.md) (`@vane/mcp` stdio connector with Claude Desktop, Cursor, and Antigravity configs), [`packages/sdk`](packages/sdk/README.md) (`@vane/sdk` with `VANE_TESTNET_VAULTS` presets), and [`packages/cli`](packages/cli/README.md) (`@vane/cli`).

## Protocol 30 & Multi-Vault On-Chain Proofs

| Capability | Proof Detail | Stellar Expert |
|---|---|---|
| **CAP-84 `W...` Muxed Sub-Account** | `deposit_muxed` on `vXLM` (`muxed_id: 1042`) | [Verify TX](https://stellar.expert/explorer/testnet/tx/7121818b5949947dcd3706dee86d0f35d6c32d4a393d6666862ed90df435ce0a) |
| **CAP-87 `ML-DSA-65` PQ Key (`vXLM`)** | `set_guardian_pq_key` (`1,952`-byte FIPS-204 key) | [Verify TX](https://stellar.expert/explorer/testnet/tx/360eb6c0103ec615df2fe3b36345ec3e5d28eb3b9e9c5d48d6c27c3d6a427c80) |
| **CAP-87 `ML-DSA-65` PQ Key (`vUSDC`)** | `set_guardian_pq_key` (`1,952`-byte FIPS-204 key) | [Verify TX](https://stellar.expert/explorer/testnet/tx/bcd42d700cba58fc05ca4bc10866f5478a44bdf46e991a026e0ba49712c38e32) |
| **CAP-87 `ML-DSA-65` PQ Key (`vEUR`)** | `set_guardian_pq_key` (`1,952`-byte FIPS-204 key) | [Verify TX](https://stellar.expert/explorer/testnet/tx/a0dfc400d5a4aabe0d39632a57bd680c7577c5c098fc99e3e28d22f0b4a1af4f) |
| **CAP-87 `ML-DSA-65` PQ Emergency Pause** | `pq_emergency_pause(true)` + `network_id` | [Verify TX](https://stellar.expert/explorer/testnet/tx/65b4c451b61a378a2ae4e356346fed0edfbe2e9cfa665ec783500354882f0d64) |
| **Live `vXLM` `withdraw_assets` Proof** | `withdraw_assets` (`1.00 XLM`) | [Verify TX](https://stellar.expert/explorer/testnet/tx/013a56476126e11571569410f4ceea02fb808100bbeee148ef38825bfb1f529a) |
| **Timelocked WASM Upgrade & Guardian Revocation (`vXLM`)** | `submit_upgrade` (`090ead77...`) revoked cleanly by Guardian `revoke_pending_upgrade` (`65477b48...`) | [Verify Submit](https://stellar.expert/explorer/testnet/tx/090ead77c2125392f4c05e2dee79a853b38ae189ae4ff9a00d3d6e7563ee7cbf) / [Verify Revoke](https://stellar.expert/explorer/testnet/tx/65477b486b5ed73618f5f72a61337554aa4fcc37cb73f3b540e2ab5190a36dfa) |
| **Live Horizon `x402` Payment Proof** | Confirmed `0.01 XLM` payment for `/api/v1/agent/risk-graph` | [Verify TX](https://stellar.expert/explorer/testnet/tx/d8c21828a020200ded33f9beaa4f99fbb6c4cb44449a24ae914bb3bce6f8af44) |
| **Atomic Multi-Hop Zap-In (`VaneZapper` v2)** | `1.00 USDC` -> `0.0006137 EURC` -> `8.6301458 XLM` -> `9.1588018 vXLM` in 1 TX (`CBNNCQSF...BO2U`) | [Verify TX](https://stellar.expert/explorer/testnet/tx/1d564e22935a0d86a89dc25d7e8319576af46f2a75d33229de49d705f866fe1d) |

## Verification & Security Testing ([UAT Matrix](docs/UAT.md) | [Security Policy](SECURITY.md))

- **Smart Contracts (`cargo test`):** `121/121 PASSED` (`97` `vane-router` + `11` `vane-zapper` + `4` `vane-adapter-blend` + `4` `vane-adapter-soroswap` + `3` `vane-adapter-defindex` + `2` `vane-adapter-aquarius`).
- **Mutation Testing (`scripts/mutation_test.mjs`):** `10/10 KILLED (0 SURVIVED)` across 10 targeted security/accounting faults.
- **Live Stellar Testnet UAT (`npm run uat:live`) & Zero-Key Verifier:** `29/29 PASSED` (`uat_live_testnet.mjs`) + `33/33 PASSED` (`verify_testnet_readonly.mjs`).
- **Live Browser E2E Suites (`scripts/e2e_ui_live.mjs`, `scripts/e2e_edge_cases.mjs`, `scripts/e2e_full_features_ui.mjs`, `scripts/test_agent_exhaustive.mjs`):** `35/35` core UI E2E + `30/30` edge-case, 6-way Zap, and 16-probe exploit resistance E2E + `32/32` full-feature UI E2E + `30/30` Vane Agent adversarial/parity E2E (`127/127` total, `0` console/page errors).
- **Frontend & Packages:** `58/58` Web Vitest (`8/8` files), `3/3` `@vane/mcp`, `4/4` `@vane/sdk`, `2/2` `@vane/cli`, and `npm run build` (`0` errors).

## Honest Limits

- **Testnet Pool Depth:** Testnet Soroswap pairs (especially `EURC/XLM` and `EURC/USDC`) have thin liquidity compared to Mainnet, so Testnet Soroswap adapters currently use `500 bps` max slippage (`5%`) and small seed deposits (`100 USDC`, `0.50 EURC`).
- **Single-Deployer Seed Liquidity:** Initial TVL across `vUSDC`, `vXLM`, and `vEUR` is seeded by the project deployer on Stellar Testnet rather than external organic LPs.
- **Security Audit Status:** Verified by `121` Rust unit/invariant/adversarial tests, `10/10` automated mutation tests, and `29/29` live Testnet UAT checks (`0` failures), but not yet formally audited by an external security firm.
- **Mainnet Rollout:** Mainnet Circle USDC/EURC SAC deployment and institutional custody gates are gated on formal external audit completion.

## Quick Start

```bash
# 1. Smart contracts (121 Rust tests) + 10-mutant fault injection
cd contracts && cargo test && stellar contract build --package vane-router
cd ../web && node ../scripts/mutation_test.mjs

# 2. Frontend, Live Testnet UAT, MCP, SDK & CLI
cd web && npm install && npm test && npm run build && npm run uat:live
cd ../packages/mcp && npm install && npm run build && npm test
cd ../sdk && npm install && npm run typecheck && npm test
cd ../cli && npm install && npm run typecheck && npm test
```
