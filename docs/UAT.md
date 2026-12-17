# UAT: Vane Verification Checklist

## Smart Contracts (`contracts/`)
- [x] `cargo test` passes all 67 Rust tests (`63` in `vane-router` including CAP-84 `MuxedAddress` and CAP-87 FIPS-204 `ML-DSA-65` + `4` in `vane-adapter-blend` including live reserve metric derivation).
- [x] Multi-user accounting invariant test passes (`sum(adapter_assets) + idle_assets == total_assets`).
- [x] `stellar contract build` compiles optimized `wasm32v1-none` WASM cleanly (`vane_adapter.wasm` 12,359 B, `vane_adapter_blend.wasm` 16,389 B, `vane_router.wasm` 62,934 B).

## Stellar Testnet Deployment (Protocol 30)
- [x] Deployed upgraded `vane-router` (`CCVMOEM3VGAZXD37PCP25OXACNH3AEMTMQ353RS33RN3GJJ4VP276MQC`), live Blend V2 CPI adapter (`CD3ULDMBUDKXQLSRXPI3HJVAX576DCYZD4HNWCZKU7ZBR2Y3BJPQBJLQ` -> `CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF`), and 9 sandbox reserve adapters on Stellar Testnet.
- [x] Verified live CAP-84 `W...` `deposit_muxed` (`a7148a281b196af29ccede6b5a64b1e97db5c9c26b7b3269c06bb700177cd410`), CAP-87 `ML-DSA-65` `set_guardian_pq_key` + `pq_emergency_pause` (`51d2a19b4464dbd0042f087f9dbddd205f227675a8817eeaa308805c796b4a47`, `b81c9c5cbc4030a974958179fd78f6e2e3e336ce649dae8764050f7610cd46eb`), and live Horizon x402 payment (`64b212aeddd9a843e07388cd4370c11e20d0f39810f9f2320cc5eddb16026188`).
- [x] Contract IDs and Tx Hashes recorded in `docs/MEMORY.md` and `README.md`.

## Web Application & API (`web/` & `services/indexer/`)
- [x] `npm.cmd test` passes in `web/` (10/10) and `services/indexer/` (2/2), including strict Horizon `/operations` x402 verification and replay protection.
- [x] `npm.cmd run build` passes with zero TypeScript or Vite errors.
- [x] Live Yield & Risk Matrix displays live Stellar RPC state, honest `Live Blend V2 CPI` vs `Testnet Sandbox` badges, and Protocol 30 CAP-84/CAP-87 proof links.
- [x] Visual QA passes zero AI-slop checklist (no eyebrows, no left borders, no italics, no pill badges, no glowing dots, zero em-dashes).
