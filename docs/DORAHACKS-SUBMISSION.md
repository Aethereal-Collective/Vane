# Vane Protocol: DoraHacks BUIDL Submission Pack

## Project Name
Vane

## One-Sentence Primitive
Isolated single-asset curated yield vaults (`vUSDC`, `vXLM`, `vEUR`) on Stellar Protocol 30 that route deposits across real DeFi pools under hard on-chain utilization caps, intra-transaction flash-loan/velocity guards, and a `CAP-87` post-quantum Guardian kill-switch.

## Live Links
- **Production App:** https://vane.aethereal.top
- **GitHub Repository:** https://github.com/Aethereal-Collective/Vane
- **Live Vault Exposure API:** https://vane.aethereal.top/api/v1/vault/exposure?vault=usdc
- **Live Vault History API:** https://vane.aethereal.top/api/v1/vault/history?vault=usdc
- **Live x402 Agent Risk Graph API:** https://vane.aethereal.top/api/v1/agent/risk-graph
- **Live MCP Server (14 Tools + 3 Resources):** https://vane.aethereal.top/api/mcp
- **Live Vane Agent (`assistant-ui` + Vercel Chat SDK):** Built directly into the header (`Ask Vane Agent`)

---

## Stellar Hacks: Full Orbit Rubric Alignment

### 1. Working Product (30 Points)
- **3 Live Isolated Multi-Vaults (`1 Asset : 1 Vault`):** Deployed and seeded on Stellar Protocol 30 Testnet with 100% real CPI calls (zero mocks) and all 9 adapters Active:
  - **Vane USDC Vault (`vUSDC`):** Router `CA5DFCQON7C7CW2FOWZPM7W2O2QI3WJINJCJTNEPZFH4GO5OECWZAWD5` | USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` | [25 USDC Seed TX](https://stellar.expert/explorer/testnet/tx/4ef34abb3272fd201d221b7605a13aa007e0a0251a078a42bda8bfd99a584a3a)
  - **Vane XLM Vault (`vXLM`):** Router `CCLHPNNCH4PPMSI2IHZWRSTBT6PVUVIJA7QDWWUVZV3GBOD5KOQLNVSQ` | XLM SAC `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | [100 XLM CAP-84 TX](https://stellar.expert/explorer/testnet/tx/1ed5ff30cfd358469b1f9258918f5fc3b4074737bc7b4913815db7a7bfdfdc6c) | [1 XLM `withdraw_assets` TX](https://stellar.expert/explorer/testnet/tx/d4b84ed74679d7fd971b79881c7f42accd2662e0f131f9f1f5f3d11a29484a30)
  - **Vane EUR Vault (`vEUR`):** Router `CDMKDXO3XEFIR3FPZ6F6JAP3DSQ7OEGF3QE4B5VFTA7K5766GF62HUS4` | EURC SAC `CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ` | [2.50 EURC Seed TX](https://stellar.expert/explorer/testnet/tx/651c4cd68755f9adeaf52eeb1e616bbb9386eece8737412a4b9154ece288d81d)
  - **Smart Route Aggregator (`VaneZapper` v2):** Stateless contract `CBNGQQMKT4TV76SXFQHWBNXKPDGLBT5GVOT72RSPDMY2MCA27T7OBHB7` evaluating Direct, 2-Hop, and Split routes atomically in 1 RPC call (`quote_best_route`) with Horizon orderbook reference | [1.00 USDC -> EURC -> XLM -> 9.1588 vXLM Multi-Hop TX](https://stellar.expert/explorer/testnet/tx/1d564e22935a0d86a89dc25d7e8319576af46f2a75d33229de49d705f866fe1d)
- **30-Second Walletless Judge Toy (Live On-Chain Attack Lab):** Directly on the homepage (`Run Live On-Chain Attack Lab`), judges can execute 5 real `simulateTransaction` exploit probes against the live contracts with zero wallet or gas required.
- **Zero Judge Friction:** `Launch App` and `Connect Wallet` open immediately with zero blocking Terms modals or Cookie banners.

### 2. Innovation (25 Points)
- **Protocol 30 ("Bell") Native Primitives:**
  - **CAP-87 `ML-DSA-65` Post-Quantum Guardian:** NIST FIPS-204 lattice signature emergency pause (`pq_emergency_pause`) and venue impairment (`pq_force_mark_impaired`) verified on-chain via `env.crypto().ml_dsa_65_verify`, active across all 3 vaults (`vUSDC`, `vXLM`, `vEUR`).
  - **CAP-84 `W...` Muxed Sub-Accounts:** Partner attribution (`deposit_muxed`) without extra smart contract wrappers.
- **Vault Hardening & Risk Guards in Rust/Soroban:**
  - `first_total_assets` intra-transaction flash-loan cap anchor.
  - `abdicate(selector)` irreversible governance lock.
  - `set_max_rate_bps` yield velocity cap locking excess spikes into `LockedProfit`.
- **Smart Route Aggregator (`VaneZapper` v2 + Hybrid SDEX):** Evaluates Direct, 2-Hop, and Split Soroswap routes via `quote_best_route` (`CBNGQQMKT4TV76SXFQHWBNXKPDGLBT5GVOT72RSPDMY2MCA27T7OBHB7`) alongside Horizon SDEX orderbook paths with parallel Soroban preflight simulation across all 6 cross-asset pairs.
- **Vane Agent (`assistant-ui` + Vercel Chat SDK + Another-UI Parity):** Streaming AI copilot wired to all 14 live Soroban MCP tools, with full UI parity (live portfolio P&L, deposit/withdraw/zap prefill, transfer, harvest, faucet, slippage, theme, 166-currency FX, privacy mask, `/verify` contract check), persistent multi-thread `localStorage` history, and strict non-custodial/XSS/prompt-injection guardrails.
- **x402 Agent Risk Graph + 14-Tool MCP Server (`@vane/mcp`):** HTTP 402 payment-gated `/api/v1/agent/risk-graph` settled on Stellar Horizon, paired with Streamable HTTP `/api/mcp` (`14` tools, `3` resources) and standalone `@vane/mcp` stdio connector for Claude Desktop, Cursor, and Antigravity.

### 3. Market Fit & Utility (25 Points)
- **Target Users:**
  1. **Stellar DeFi Depositors (`vUSDC`, `vXLM`, `vEUR`):** One deposit earns risk-adjusted yield across Blend v2.1, DeFindex, Soroswap, and Aquarius without manually chasing APYs or getting trapped in `>90%` utilized pools, with **166-currency live display FX** (`USD`, `IDR`, `EUR`, `JPY`, etc.).
  2. **Wallets & Fintech Partners (`@vane/sdk` + `?compact=1`):** Embeddable earn widget and `CAP-84` `W...` partner volume attribution.
  3. **Autonomous AI Agents (`/api/mcp` + `@vane/mcp` + `x402`):** Machine-readable exposure, safety alerts, smart route quotes, unsigned XDR builders, and paid risk-graph endpoints.
- **Live Dynamic Utilization Guard Proven on Testnet:** When Blend v2.1 pool `CB3447A4...OA52Q` (`CCLSDFEK...FWY3`) sits above `90%` live utilization (`90.78%`), Vane's on-chain `get_dynamic_cap` automatically tapers new allocation to `0` (`0%` cap) while routing new deposits safely across DeFindex, Soroswap, and Aquarius.

### 4. Code Quality & Verification (20 Points)
- **Smart Contracts (`cargo test`):** `124/124` (`100` `vane-router` + `11` `vane-zapper` + `4` `vane-adapter-blend` + `4` `vane-adapter-soroswap` + `3` `vane-adapter-defindex` + `2` `vane-adapter-aquarius`) unit, invariant, and adversarial tests.
- **10/10 Mutation Testing (`scripts/mutation_test.mjs`):** Automated fault-injection suite killing 10/10 security-critical mutants.
- **29/29 Live Stellar Testnet UAT (`npm run uat:live`) + 33/33 Zero-Key Verifier (`verify_testnet_readonly.mjs`):** Live RPC verification across normal, edge, special, unwanted, hack, and exploit categories plus `quote_best_route`.
- **127 Live Browser E2E Scenarios (`35/35` `e2e_ui_live.mjs` + `30/30` `e2e_edge_cases.mjs` + `32/32` `e2e_full_features_ui.mjs` + `30/30` `test_agent_exhaustive.mjs`):** Real Chrome + Stellar Testnet verification across all 3 vaults, all 6 Zap directions, 16 live on-chain exploit probes, Attack Lab, Simulator, Command Palette, 166-Currency FX, Faucet, Harvest, x402 payment, Ops Console, Docs MCP Playground, `/verify`, Partner Widget, and Vane Agent adversarial/slang/UI parity (`0` console/page errors).
- **58/58 Web Vitest (`8/8` files) + `3/3` `@vane/mcp` + `4/4` `@vane/sdk` + `2/2` `@vane/cli` + `npm run build` (`0` errors).**

---

## 90-Second Demo Video Script (<= 2:00)
1. **0:00 - 0:15 (Hook & Live On-Chain Proof):** Open `https://vane.aethereal.top/`, click `Run Live On-Chain Attack Lab`, and show 5/5 real Soroban exploit probes blocked on-chain in real time with no wallet.
2. **0:15 - 0:40 (Multi-Vault Switching & Live CPI Routing):** Switch across `vUSDC`, `vXLM`, and `vEUR`, showing isolated SAC assets, live Net APY, and Blend v2.1 (`90.78%` util) dynamically tapered to `0%` effective cap while DeFindex, Soroswap, and Aquarius earn safely.
3. **0:40 - 1:05 (Vane Agent & Cross-Asset Zap):** Open Vane Agent (`assistant-ui`), run a live MCP yield comparison & action prefill, and demonstrate 1-TX atomic Smart Route Zap-In.
4. **1:05 - 1:30 (Protocol 30 + x402 + Code Quality):** Show `/risk` Protocol 30 `CAP-84`/`CAP-87` proofs, `/api/v1/agent/risk-graph` (`402`), `/api/mcp` (`14` tools), and `121/121` Rust + `127/127` Chrome E2E verification.

## Honest Limits
- **Testnet Pool Depth:** Testnet Soroswap pairs (`EURC/XLM`, `EURC/USDC`) have thin liquidity compared to Mainnet, so Testnet Soroswap adapters use `500 bps` max slippage (`5%`) and small seed deposits (`100 USDC`, `0.50 EURC`).
- **Single-Deployer Seed Liquidity:** Initial TVL across `vUSDC`, `vXLM`, and `vEUR` is seeded by the project deployer on Stellar Testnet rather than external organic LPs.
- **Security Audit Status:** Verified by `121` Rust tests, `10/10` mutation tests, and `29/29` live Testnet UAT checks, but not yet formally audited by an external security firm.
