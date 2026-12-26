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

---

## Stellar Hacks: Full Orbit Rubric Alignment

### 1. Working Product (30 Points)
- **3 Live Isolated Multi-Vaults (`1 Asset : 1 Vault`):** Deployed and seeded on Stellar Protocol 30 Testnet with 100% real CPI calls (zero mocks):
  - **Vane USDC Vault (`vUSDC`):** Router `CD73FXRTJKUT6GWJXKETWBN4AVW7ONDFNLH7ASAXQDAYJHH22OJLDXHD` | USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` | [100 USDC Seed TX](https://stellar.expert/explorer/testnet/tx/1a8a24fd6850366fc2cfb8e677c3aebd2ec21a19b31a1cb8ad4db00e2f67445e) | [1 vUSDC Withdraw TX](https://stellar.expert/explorer/testnet/tx/92f07cab074db1ce6d0cf1f2a9881041ed6927506d74f20ae02a5a3babb12825)
  - **Vane XLM Vault (`vXLM`):** Router `CCGE6SKW3CDJJVLDC4L4LMVGS63SUXL7TVURSZKRIBOPBJIJOELNDZTT` | XLM SAC `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | [1 XLM Roundtrip TX](https://stellar.expert/explorer/testnet/tx/db567b8e028624d8c262e7abe2443091468d3113bfb84b881625d21519b629d9)
  - **Vane EUR Vault (`vEUR`):** Router `CCG5YFBVMQSB2LZWLF5VVIJWC5KQ2PZB7UB6BBN3ITNYMCPYT6VWFJWN` | EURC SAC `CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ` | [0.50 EURC Seed TX](https://stellar.expert/explorer/testnet/tx/a981581ef2f266bd8c86339fee481783832d2357445be51e688c7e19ccab8b84)
  - **Smart Route Aggregator (`VaneZapper` v2):** Stateless contract `CBNNCQSF47VCBXU672TW6TZOBQQWM5I55JU33IY7NDMOZSAJDPXQBO2U` evaluating Direct, 2-Hop, and Split routes atomically in 1 RPC call (`quote_best_route`) with Horizon orderbook reference | [1.00 USDC -> EURC -> XLM -> 9.1588 vXLM Multi-Hop TX](https://stellar.expert/explorer/testnet/tx/1d564e22935a0d86a89dc25d7e8319576af46f2a75d33229de49d705f866fe1d)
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
- **Smart Route Aggregator (`VaneZapper` v2 + Hybrid SDEX):** Evaluates Direct, 2-Hop, and Split Soroswap routes via `quote_best_route` (`CBNNCQSF47VCBXU672TW6TZOBQQWM5I55JU33IY7NDMOZSAJDPXQBO2U`) alongside Horizon SDEX orderbook paths with parallel Soroban preflight simulation across all 6 cross-asset pairs.
- **x402 Agent Risk Graph + 14-Tool MCP Server (`@vane/mcp`):** HTTP 402 payment-gated `/api/v1/agent/risk-graph` settled on Stellar Horizon, paired with Streamable HTTP `/api/mcp` (`14` tools, `3` resources) and standalone `@vane/mcp` stdio connector for Claude Desktop, Cursor, and Antigravity.

### 3. Market Fit & Utility (25 Points)
- **Target Users:**
  1. **Stellar DeFi Depositors (`vUSDC`, `vXLM`, `vEUR`):** One deposit earns risk-adjusted yield across Blend V2, DeFindex, Soroswap, and Aquarius without manually chasing APYs or getting trapped in `>90%` utilized pools, with **166-currency live display FX** (`USD`, `IDR`, `EUR`, `JPY`, etc.).
  2. **Wallets & Fintech Partners (`@vane/sdk` + `?compact=1`):** Embeddable earn widget and `CAP-84` `W...` partner volume attribution.
  3. **Autonomous AI Agents (`/api/mcp` + `@vane/mcp` + `x402`):** Machine-readable exposure, safety alerts, smart route quotes, unsigned XDR builders, and paid risk-graph endpoints.
- **Live Auto-Isolation Proven on Testnet:** When Blend V2 pool `CCEBVD...4HGF` hit `97.97%` utilization on Testnet, Vane's on-chain utilization guard automatically isolated it into `WindDown` (`0%` cap) while keeping user principal safe across DeFindex, Soroswap, and Aquarius.

### 4. Code Quality & Verification (20 Points)
- **Smart Contracts (`cargo test`):** `121/121` (`97` `vane-router` + `11` `vane-zapper` + `4` `vane-adapter-blend` + `4` `vane-adapter-soroswap` + `3` `vane-adapter-defindex` + `2` `vane-adapter-aquarius`) unit, invariant, and adversarial tests.
- **10/10 Mutation Testing (`scripts/mutation_test.mjs`):** Automated fault-injection suite killing 10/10 security-critical mutants.
- **29/29 Live Stellar Testnet UAT (`npm run uat:live`):** Live RPC verification across normal, edge, special, unwanted, hack, and exploit categories plus `quote_best_route`.
- **94 Live Browser E2E Scenarios (`35/35` `e2e_ui_live.mjs` + `30/30` `e2e_edge_cases.mjs` + `29/29` `e2e_full_features_ui.mjs`):** Real Chrome + Stellar Testnet verification across all 3 vaults, all 6 Zap directions, 16 live on-chain exploit probes, Attack Lab, Simulator, Command Palette, 166-Currency FX, Faucet, Harvest, x402 payment, Ops Console, Docs MCP Playground, `/verify`, and Partner Widget (`0` console/page errors).
- **46/46 Web Vitest (`7/7` files) + `3/3` `@vane/mcp` + `4/4` `@vane/sdk` + `2/2` `@vane/cli` + `npm run build` (`0` errors).**

---

## 90-Second Demo Video Script (<= 2:00)
1. **0:00 - 0:15 (Hook & Live On-Chain Proof):** Open `https://vane.aethereal.top/`, click `Run Live On-Chain Attack Lab`, and show 5/5 real Soroban exploit probes blocked on-chain in real time with no wallet.
2. **0:15 - 0:45 (Multi-Vault Switching & Live CPI Routing):** Switch across `vUSDC`, `vXLM`, and `vEUR`, showing isolated SAC assets, live Net APY, and Blend V2 auto-isolated at `WindDown (0% cap)` due to `97.97%` utilization.
3. **0:45 - 1:15 (Deposit, Breakdown & P&L):** Open `/vaults/usdc`, preview shares, show `Breakdown` (`By Venue` / `By Risk Tier`) and `Position & P&L` with `formatVaultAmount` per-asset formatting.
4. **1:15 - 1:45 (Protocol 30 + Smart Route + MCP + Code Quality):** Show `/risk` Protocol 30 `CAP-84`/`CAP-87` proofs, test `/api/v1/vault/exposure?vault=usdc` (`200`), `/api/v1/agent/risk-graph` (`402`), and `/api/mcp` (`14` tools) in `/docs`, and show `121/121` Rust + `10/10` Mutation tests.

## Honest Limits
- **Testnet Pool Depth:** Testnet Soroswap pairs (`EURC/XLM`, `EURC/USDC`) have thin liquidity compared to Mainnet, so Testnet Soroswap adapters use `500 bps` max slippage (`5%`) and small seed deposits (`100 USDC`, `0.50 EURC`).
- **Single-Deployer Seed Liquidity:** Initial TVL across `vUSDC`, `vXLM`, and `vEUR` is seeded by the project deployer on Stellar Testnet rather than external organic LPs.
- **Security Audit Status:** Verified by `121` Rust tests, `10/10` mutation tests, and `29/29` live Testnet UAT checks, but not yet formally audited by an external security firm.
