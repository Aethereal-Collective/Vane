# UAT: Vane Battle-Tested E2E Verification Matrix

Full battle-tested User Acceptance Testing across all 6 test categories (**Normal**, **Edge**, **Special**, **Unwanted**, **Hack**, **Exploit**) covering Smart Contracts (`contracts/`), Live Stellar Testnet RPC (`scripts/uat_live_testnet.mjs`), and Frontend Risk/Router (`web/src/lib/__tests__/`).

## 1. Execution Summary

| Layer | Command | Scope | Result |
| :--- | :--- | :--- | :--- |
| **Smart Contracts (Rust)** | `cd contracts && cargo test` | `vane-router` (`97`), `vane-zapper` (`11`), `vane-adapter-blend` (`4`), `vane-adapter-soroswap` (`4`), `vane-adapter-defindex` (`3`), `vane-adapter-aquarius` (`2`) | **121/121 PASSED** |
| **Live Stellar Testnet RPC** | `cd web && npm run uat:live` | 29 live `simulateTransaction` checks against deployed `vUSDC`, `vXLM`, `vEUR`, and `VaneZapper` v2 | **29/29 PASSED** |
| **Frontend Vitest Suite** | `cd web && npm test` | `uat_battle.test.ts` (`10`), `risk.test.ts` (`8`), `api.integration.test.ts` (`6`), `mcp.test.ts` (`5`), `smartRouter.test.ts` (`4`), `currency.test.ts` (`4`), `coreModules.test.ts` (`9`), `agentAssist.test.ts` (`12`) | **58/58 PASSED** |
| **MCP Connector (`@vane/mcp`)** | `cd packages/mcp && npm test` | Streamable HTTP connector & 14-tool MCP schema parity | **3/3 PASSED** |
| **Production Build** | `cd web && npm run build` | `tsc -b && vite build` | **0 errors** |
| **Mutation Testing** | `cd web && node ../scripts/mutation_test.mjs` | 10 security-critical mutants across `lib.rs` | **10/10 KILLED (0 SURVIVED)** |

---

## 2. Live Stellar Testnet Vaults & Seed Proofs (`1 Asset : 1 Vault`)

| Vault | Router Contract | Asset SAC | Live Seed TX |
| :--- | :--- | :--- | :--- |
| **Vane USDC Vault (`vUSDC`)** | `CBO7VMBKABTWXAGGUMLTOMU4PQT4YDTUGY5VPX4FL4IIZENRXIGTDDBV` | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` | [25 USDC TX](https://stellar.expert/explorer/testnet/tx/7bb214776b731c9272ac4986faacd2bf5e1bb7679c2c99334c1c59944a24db68) |
| **Vane XLM Vault (`vXLM`)** | `CCFYXGQ6IT35R4JQRR2F4UNFCAQ75N5HN3YSPQT33T7VRTGLBLKMMQZL` | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | [100 XLM CAP-84 TX](https://stellar.expert/explorer/testnet/tx/7121818b5949947dcd3706dee86d0f35d6c32d4a393d6666862ed90df435ce0a) |
| **Vane EUR Vault (`vEUR`)** | `CB23G4MHK6DNZDZSUEIAT3KPP4BDAIK6GY5SIZORSIDKJN3WHQZCFZFH` | `CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ` | [2.50 EURC TX](https://stellar.expert/explorer/testnet/tx/3f9f332d29d249ea0d1052b29d5492cc5c5342ccff15245026158d215e3c8841) |

---

## 3. Six-Category Battle Matrix

### A. Normal Cases
- **Contracts (`test_uat_normal_isolated_multi_vault_metadata_and_lifecycle`):** 3 isolated vaults (`vUSDC`, `vXLM`, `vEUR`) with independent SACs, metadata, deposit, yield accrual, HWM fee split, and full withdrawal.
- **Live Testnet (`6/6`):** Non-zero `total_assets` across `vUSDC`, `vXLM`, and `vEUR`; `name`/`symbol` match (`Vane Yield USDC`/`vUSDC`, `Vane Yield EUR`/`vEUR`); adapter counts (`2`, `5`, `2`); `preview_deposit` and `preview_redeem` > `0`; 3 distinct SACs verified.
- **Frontend (`uat_battle.test.ts`):** Unique `routerId`/`assetId`/`shareSymbol` across all 3 vaults, `/vaults/:id/:tab` roundtrip, and `computeVaultNetApyBps` for both `TVL > 0` and zero-TVL source-yield projection.

### B. Edge Cases
- **Contracts (`test_uat_edge_1_stroop_dust_and_zero_share_mint_rejected`):** 1-stroop dust deposits at `2x` share price and repeated 10-stroop dust cycles cannot drain vault `total_assets`.
- **Live Testnet (`4/4`):** `1`-stroop `preview_deposit(1)` safe on all 3 vaults; `max_withdraw(empty) == 0`; Blend v2.1 above `90%` utilization has `get_dynamic_cap == 0`; `check_price_anchor == true`.
- **Frontend (`uat_battle.test.ts`):** `0`, `-500`, `NaN`, `Infinity`, and `1e12` inputs to `computeWaterFillingAllocation` stay finite with `sum(allocatedPct) + idlePct <= 100.05%`; exact `75%` kink boundary keeps full cap.

### C. Special Cases
- **Contracts (`test_uat_special_max_rate_plus_profit_unlock_and_abdicate_matrix`):** Combined `max_rate_bps = 1_500` (`15% APR`) + `ProfitUnlockPeriod = 6h` throttles 200-unit yield spike; `abdicate` permanently locks all 8 sensitive governance selectors (`RouterError::SelectorAbdicated`).
- **Live Testnet (`4/4`):** `first_total_assets == 0` post-TX; `max_rate_bps` and `is_abdicated("upgrade")` views live; `guardian_pq_key` returns 1,952-byte FIPS-204 key on `vXLM`; `lost_assets` and `timelock_seconds` (`86400s`) live.
- **Frontend (`uat_battle.test.ts`):** `WindDown`, `Impaired`, and `Removed` venues receive `0` new allocation; `Impaired` + `hasClawbackFlag` scores `0/100`.

### D. Unwanted Cases
- **Contracts (`test_uat_unwanted_empty_metadata_self_rebalance_and_invalid_bounds`):** Empty vault name/symbol, self-rebalance (`blend -> blend`), `idle_buffer_bps > 5_000`, `performance_fee_bps > 2_000`, `rebalance_cooldown > 86_400`, and `max_rate_bps > 20_000` all revert cleanly.
- **Live Testnet (`5/5`):** `deposit(0)` -> `#4`; `withdraw(0)` -> `#4`; `rebalance(A, A)` -> `#14`; `set_max_rate_bps(25_000)` -> `#5`; empty `set_vault_metadata("", "")` -> `#5`.
- **Frontend (`uat_battle.test.ts`):** Unknown routes resolve to `not-found`; utilization `9001 > 9000` returns `0` dynamic cap.

### E. Hack Cases
- **Contracts (`test_uat_hack_cap87_expired_deadline_and_wrong_nonce_pq_pause_rejected` + PQ/auth suite):** Expired `CAP-87` deadline reverts `SignatureExpired` (`#29`), wrong nonce reverts `InvalidPqNonce` (`#28`), forged 3,309-byte `ML-DSA-65` signature panics, and unauthorized role calls panic.
- **Live Testnet (`5/5`):** Forged `ML-DSA-65` `pq_emergency_pause`, expired deadline, and wrong nonce `999_999` rejected on `vXLM`; unauthorized `emergency_pause(true)` and `withdraw(deployer)` rejected with `Error(Auth, InvalidAction)` under `authMode: "enforce"`.
- **Frontend (`uat_battle.test.ts`):** Adversarial `10,000% APY` over-utilized pool (`95% > 90%`) receives `$0.00` allocation.

### F. Exploit Cases
- **Contracts (`test_uat_exploit_multi_user_sandwich_plus_flash_cap_plus_donation_combo`):** Combined 3-stage exploit (500-unit unsolicited donation before victim deposit + 1,000-unit intra-TX flash-deposit cap bypass + 200-unit harvest sandwich with `ProfitUnlockPeriod` + `maxRate`) fails to inflate victim cost or extract sandwich profit.
- **Live Testnet (`4/4`):** Permissionless `force_deallocate` on healthy `vUSDC` Soroswap pool blocked (`Error(Contract, #32)`); timelock bypasses `accept_fee_increase` (`#26`), `accept_timelock_reduction` (`#25`), and `accept_upgrade` (`#33`) all blocked on-chain.
- **Frontend (`uat_battle.test.ts`):** Adversarial `5,000% APY` `Impaired` pool receives `$0.00` allocation.

---

## 4. Mutation Testing (10/10 Killed)

Automated fault-injection suite (`scripts/mutation_test.mjs`) injecting 10 targeted security/accounting mutations into `contracts/vane-router/src/lib.rs` and verifying each is caught by `cargo test`. Notably, `M04_MAX_RATE_VELOCITY` caught and led to fixing a real edge-case bug in `current_locked_profit` when `ProfitUnlockPeriod == 0`.

| Mutant ID | Injected Fault | Target Guard | Result |
| :--- | :--- | :--- | :--- |
| `M01_UTIL_HARD_CAP` | Relax `MAX_UTIL_HARD_CAP_BPS` from `9_000` to `10_000` | 90% utilization hard cap | **KILLED** |
| `M02_ABDICATE_BYPASS` | Disable `assert_not_abdicated` enforcement | Irreversible governance abdication | **KILLED** |
| `M03_FIRST_TOTAL_ASSETS` | Disable `firstTotalAssets` intra-TX flash-loan cap anchor | Flash-deposit cap bypass prevention | **KILLED** |
| `M04_MAX_RATE_VELOCITY` | Disable `maxRate` yield velocity ceiling | Yield spike / velocity throttling | **KILLED** |
| `M05_FORCE_DEALLOCATE_GUARD` | Disable `DeallocateNotPermitted` guard on healthy pools | Permissionless deallocate protection | **KILLED** |
| `M06_TIMELOCK_BYPASS` | Bypass `TimelockNotElapsed` check in `accept_fee_increase` | Asymmetric timelock enforcement | **KILLED** |
| `M07_READ_ONLY_REENTRANCY` | Disable `ReentrancyLock` read-only NAV view guard | Read-only reentrancy protection | **KILLED** |
| `M08_PAUSED_DEPOSIT_GUARD` | Allow deposits while vault is emergency paused | Emergency pause deposit block | **KILLED** |
| `M09_PQ_DEADLINE` | Disable CAP-87 `SignatureExpired` deadline check | Post-quantum signature expiry | **KILLED** |
| `M10_PQ_NONCE` | Disable CAP-87 `InvalidPqNonce` replay protection | Post-quantum nonce replay guard | **KILLED** |
