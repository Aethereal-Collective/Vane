# UAT: Vane Verification Checklist

## Smart Contracts (`contracts/`)
- [x] `cargo test` passes all 7 unit & security tests (deposit, withdraw, rebalance, cap enforcement, role auth, HWM fee split, emergency unwind, anti-inflation virtual shares, impaired offboarding).
- [x] Multi-user accounting invariant test passes (`sum(adapter_assets) + idle_assets == total_assets`).
- [x] `stellar contract build` compiles optimized `wasm32v1-none` WASM cleanly (`vane_adapter.wasm` 10,087 B, `vane_router.wasm` 23,641 B).

## Stellar Testnet Deployment
- [x] Deployed `vane-router` and 3 yield venue adapters live on Stellar Testnet (Protocol 30).
- [x] Verified on-chain transactions: deploy, `add_adapter`, `set_adapter_caps`, `deposit` (auto-routed across 3 adapters), `fund_yield`, and `rebalance` (with live yield accrual).
- [x] Contract IDs and Tx Hashes recorded in `docs/MEMORY.md` and `README.md`.

## Web Application (`web/`)
- [x] `npm.cmd run build` passes with zero TypeScript or Vite errors.
- [x] Live Yield & Risk Matrix displays transparent risk tiers and reads live Stellar RPC state.
- [x] Wallet connect (Stellar Wallets Kit) wired for live Testnet deposit, withdraw, and harvest flows.
- [x] Visual QA passes zero AI-slop checklist (no eyebrows, no left borders, no italics, no pill badges, no glowing dots, zero em-dashes).
