# UAT: Vane Verification Matrix

User acceptance testing across 6 test categories (**Normal**, **Edge**, **Special**, **Unwanted**, **Hack**, **Exploit**) covering Smart Contracts (`contracts/`), Live Stellar Testnet RPC (`scripts/uat_live_testnet.mjs`), and Frontend Risk/Router (`web/src/lib/__tests__/`).

## 1. Execution Summary

Contracts, live testnet checks, verifier, injected faults, web units, packages and the build were run again on 1 January 2027. The browser suites were run again the same day on a local server with this code, against the live testnet contracts. The pause and redemption queue run on a disposable vault dates from 29 December.

| Layer | Command | Scope | Result |
| :--- | :--- | :--- | :--- |
| **Smart contracts (Rust)** | `cd contracts && cargo test` | `vane-router` (138), `vane-zapper` (11), `vane-adapter-soroswap` (5), `vane-adapter-blend` (5), `vane-adapter-defindex` (3), `vane-adapter-aquarius` (2) | **164/164** |
| **Injected faults** | `cd web && node ../scripts/mutation_test.mjs` | 23 faults in `vane-router`. Only a failing test counts, a compile error stops the run | **23/23 caught** |
| **Live testnet checks** | `cd web && npm run uat:live` | Real RPC calls with exact error codes, plus an exit rehearsal of every venue | **33/33** |
| **Zero-key verifier** | `node scripts/verify_testnet_readonly.mjs` | State, roles, storage lifetime, transaction proofs | **33/33** |
| **Browser, real wallet** | `VARIAL_DIR=<unzipped extension> node scripts/e2e_real_wallet.mjs` | The Varial 5.54.0 extension holds the key and every approval is a click in its own window: Main Net start, faucet, deposit, decline, reload, withdrawal, transfer, one-step and two-step swaps, locked wallet | **16/16** |
| **Browser, scripted signer** | other `scripts/e2e_*.mjs`, `scripts/test_agent_exhaustive.mjs` | Real testnet transactions signed by a test key that answers in place of the extension. Covers network faults and simultaneous users | **149/149** (35 + 30 + 33 + 30 + 21), plus **7/7** for pause and the redemption queue on a disposable vault |
| **Web units** | `cd web && npm test` | Risk, routing, API, MCP, currency, agent, amounts | **88/88** |
| **Packages and services** | `npm test` in each folder | SDK (4), CLI (4), MCP (3), keeper (9), indexer (2) | **22/22** |
| **Lint** | `cargo clippy --workspace --all-targets -- -D warnings`, `cd web && npm run lint` | Contracts, web, packages, services and scripts. Runs in CI | **0 warnings** |
| **Production build** | `cd web && npm run build` | `tsc -b && vite build` | **0 errors** |

---

## 2. Live Stellar Testnet Vaults (`1 Asset : 1 Vault`)

| Vault | Router | First deposit |
| :--- | :--- | :--- |
| **vXLM (main product)** | `CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3` | [1,600 XLM](https://stellar.expert/explorer/testnet/tx/ac14b96a31e707e9126d4e7e1b639c9bedd42cc3e78856fa6063f5d2b52b2a18) |
| **vUSDC** | `CAXIWTB5HO66ECSXEYCJX4VM7ELJEWTIULR23I7MMDDR3FCWQMEOFFY2` | [2,500 XLM swapped to USDC](https://stellar.expert/explorer/testnet/tx/d5b43ec92917e5017ba619a1d01524f9c987425e99c5a22c5c705b3ce06f5b57) |
| **vEUR (experimental)** | `CC4ESP5TO3GQG2TGBZ7NKYKU7UBXC3ZYZIRE3ZQJVPRSJBNFBQURC2PT` | [0.35 EURC](https://stellar.expert/explorer/testnet/tx/3847d0e5ff6fd8ec6a30cf660a39449cf69ff7c501ce4beb5b3a1daaf894026c) |

---

## 3. Test Matrix

### Exit Rehearsal
- **Contracts (`test_exit.rs`, 12 tests):** a venue that cannot pay back gets nothing and the same venue is funded with the guard off; the exact floor passes and one basis point less is refused; a rehearsal changes no balance; a venue cannot forge a pass; rebalancing into a failing venue reverts; the floor only rises under a timelock; one broken venue does not trap depositors; a new fee never reaches old gains; each deposit funds one tested venue without an operator; a refused venue does not block the next deposit; deposits only reach venues in the supply queue.
- **Live testnet (`4/4`):** vXLM deposits from 1 to 5,000 XLM fit one transaction, every funded venue returns at least 99%, the curator key cannot lower the floor (`#19`), and `withdraw_degraded` is refused while all venues answer (`#43`).

### Contract Review Fixes
- **Contracts (`test_audit.rs`, 5 tests, all fail on the previous code):** burning a share does not skip the performance fee; a queued cap, fee or timelock change cannot undo a later one; assets left in an empty vault do not cost the next depositor; the last holder takes locked profit through `withdraw_assets`.
- **Contracts (`test_isolation.rs`, 16 tests, and `test_sandwich.rs`, 5 tests):** two broken venues at once, a venue that lies about its balance, recovery after everyone left, group caps and queued changes under a timelock, and price manipulation around a Soroswap deposit. Of the first 19, 18 fail on the previous code and one is the control case of an honest deposit. The last two cover moving money to cash: only the allocator may do it, within the cooldown and loss limit.
- **New contracts against real testnet pools (disposable vault, 29 December):** deposits funded DeFindex, Soroswap and Blend by themselves, the allocator funded Aquarius, a stranger pulling from Soroswap got `#32`, and raising a cap under the timelock got `#19`.
- **Adapters:** the admin cannot sweep the position token of Soroswap, DeFindex or Aquarius; an Aquarius pool that cannot quote is an error.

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
- **Live Testnet (`4/4`):** Permissionless `force_deallocate` on a healthy `vXLM` venue is refused (`Error(Contract, #32)`) or only refills the cash buffer; timelock bypasses `accept_fee_increase` (`#26`), `accept_timelock_reduction` (`#25`), and `accept_upgrade` (`#33`) all blocked on-chain.
- **Frontend (`uat_battle.test.ts`):** Adversarial `5,000% APY` `Impaired` pool receives `$0.00` allocation.

---

## 4. Mutation Testing (23/23 Killed)

Automated fault-injection suite (`scripts/mutation_test.mjs`) injecting 23 targeted security/accounting mutations into the source files of `contracts/vane-router/src` and verifying each is caught by `cargo test`. Notably, `M04_MAX_RATE_VELOCITY` caught and led to fixing a real edge-case bug in `current_locked_profit` when `ProfitUnlockPeriod == 0`.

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
| `M11_EXIT_FLOOR` | Fund a venue below the exit floor | Exit rehearsal | **KILLED** |
| `M12_EXIT_FLOOR_OFF_BY_ONE` | Accept one basis point under the floor | Exit rehearsal | **KILLED** |
| `M13_REHEARSAL_SALT` | Trust any contract error as a result | Forged rehearsal protection | **KILLED** |
| `M14_REBALANCE_EXIT` | Skip the exit test on rebalance | Exit rehearsal | **KILLED** |
| `M15_EXIT_FLOOR_RATCHET` | Lower the floor under a timelock | Governance limits | **KILLED** |
| `M16_DEGRADED_BYPASS` | Allow degraded exits while all venues answer | Fee bypass protection | **KILLED** |
| `M17_ZERO_FEE_HWM` | Leave the high-water mark behind at a zero fee | Fees on old gains | **KILLED** |
| `M18_AUTO_ROUTE_OFF` | Leave deposits idle while the exit test is on | Automatic routing | **KILLED** |
| `M19_REFUSED_VENUE_SKIP` | Keep retrying a venue that was just refused | Automatic routing | **KILLED** |
| `M20_SUPPLY_QUEUE_FILTER` | Fund a venue the curator left out of the queue | Automatic routing | **KILLED** |
| `M21_MOVE_ALLOCATOR_ONLY` | Let anyone pull healthy money past the cash target | Two-step rebalance | **KILLED** |
| `M22_MOVE_COOLDOWN` | Skip the cooldown when the allocator moves money to cash | Two-step rebalance | **KILLED** |
| `M23_MOVE_LOSS_LIMIT` | Let the allocator take any loss while moving money | Two-step rebalance | **KILLED** |
