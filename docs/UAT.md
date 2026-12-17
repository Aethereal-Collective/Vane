# UAT: Vane Verification Checklist

## Smart Contracts (`contracts/`)
- [x] `cargo test` passes all 76 Rust tests (`72` in `vane-router` including CAP-84 `MuxedAddress`, CAP-87 FIPS-204 `ML-DSA-65` with `network_id` binding, forged-sig negative test, `90%` max-util hard cap, read-only reentrancy NAV view guard, micro-rounding drain test, `withdraw_queue`, `deposit_limit`, `max_withdraw`, `force_deallocate`, and `group_cap` + `4` in `vane-adapter-blend`).
- [x] Multi-user accounting invariant test passes (`sum(adapter_assets) + idle_assets == total_assets`).
- [x] `stellar contract build` compiles optimized `wasm32v1-none` WASM cleanly (`vane_adapter.wasm` 12,359 B, `vane_adapter_blend.wasm` 16,389 B, `vane_router.wasm` 62,934 B).

## Stellar Testnet Deployment (Protocol 30)
- [x] Deployed upgraded `vane-router` (`CA3ZVDWANZK2CVHNSKHAKKEJZOJVX6BJ25JHEYAUKULSDWZPMC3NJDDE`), live Blend V2 CPI adapter (`CDJNLQCUBBNR3O7UVAVK4K4WQRO3YHY6UCZ3V5KSA3PFI3PV2DTADWVT` -> `CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF`), and 9 sandbox reserve adapters on Stellar Testnet.
- [x] Verified live CAP-84 `W...` `deposit_muxed` (`0a0a26781fafed733081c3bf3b9d36cbe40e1cf1e08a1346b71f1418ce528e92`), CAP-87 `ML-DSA-65` `set_guardian_pq_key` + `pq_emergency_pause` (`e80f2e7cd23882dff143a87b2a0552b69ff322907c9556408d444f511a702bb2`, `115fa827b930d117513e7639e55aeac011c893c750360da9ac15dbfada5fcd4a`), and live Horizon x402 payment (`84000c09f02a11cca4236c97832e1966ffe57534d5d0a531c0af18f657f79be5`).
- [x] Contract IDs and Tx Hashes recorded in `docs/MEMORY.md` and `README.md`.

## Web Application & API (`web/` & `services/indexer/`)
- [x] `npm.cmd test` passes in `web/` (10/10) and `services/indexer/` (2/2), including strict Horizon `/operations` x402 verification and replay protection.
- [x] `npm.cmd run build` passes with zero TypeScript or Vite errors.
- [x] Live Yield & Risk Matrix displays live Stellar RPC state, honest `Live Blend V2 CPI` vs `Testnet Sandbox` badges, and Protocol 30 CAP-84/CAP-87 proof links.
- [x] Visual QA passes zero AI-slop checklist (no eyebrows, no left borders, no italics, no pill badges, no glowing dots, zero em-dashes).
