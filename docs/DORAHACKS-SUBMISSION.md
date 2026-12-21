# Vane Protocol: DoraHacks BUIDL Submission Pack

## Project Name
Vane

## One-Line Tagline
Curated single-asset USD yield router, Protocol 30 ("Bell") native vault, and transparent x402 risk engine on Stellar Soroban.

## Live Links
- **Production App:** https://vane.aethereal.top
- **GitHub Repository:** https://github.com/Aethereal-Collective/Vane
- **Live Vault Exposure API:** https://vane.aethereal.top/api/v1/vault/exposure
- **Live x402 Agent Risk Graph API:** https://vane.aethereal.top/api/v1/agent/risk-graph
- **Live Vault History API:** https://vane.aethereal.top/api/v1/vault/history

---

## Problem
Stablecoin yield on Stellar is fragmented across isolated lending markets, AMM pools, and strategy vaults (Blend V2, DeFindex, Soroswap, Aquarius). Depositors and wallet integrators face three recurring failures:
1. **Manual Fragmentation & Yield Dilution:** Moving capital manually chases stale headline APYs and dilutes thin pools.
2. **Unbounded Utilization & Bad Debt Contagion:** Supplying into a lending pool above 90% utilization traps withdrawals during market stress.
3. **Opaque Risk & Single-Key Governance:** Most vaults lack on-chain exposure ceilings, timelocked upgrades, or verifiable machine-readable risk telemetry for AI agents and wallets.

## Solution
Vane is a non-custodial curated yield router built natively for **Stellar Protocol 30 ("Bell")**:
- **One Deposit, Composable `vUSDC` (`SEP-41`):** Users deposit once and receive `vUSDC`, with full ERC-4626 symmetry (`deposit`, `mint`, `withdraw`, `withdraw_assets`, `preview_*`) and `burn`/`burn_from`.
- **Water-Filling Allocation Under Dynamic On-Chain Caps:** Capital routes dynamically across all healthy curated real-CPI Soroban adapters using Marginal Risk-Adjusted APY (`APY * Tier_Weight * Pool_TVL / (Pool_TVL + Flow)`), bounded by utilization-tapered dynamic caps (`get_dynamic_cap` / `get_dynamic_targets` tapering from `75%` of `max_util_bps`), relative caps, absolute caps, group caps, and a **90% hard utilization ceiling** (`MAX_UTIL_HARD_CAP_BPS = 9_000`).
- **Live Auto-Isolation:** When Blend V2 pool `CCEBVD...4HGF` hit `97.97%` utilization on Testnet, Vane's on-chain utilization guard automatically isolated it into `WindDown` (`0%` cap) while keeping 100% of user principal safe across DeFindex, Soroswap, and Aquarius.
- **Protocol 30 ("Bell") Native Security:**
  - **CAP-84 `W...` Muxed Contract Sub-Accounts:** Partner attribution (`deposit_muxed`) without extra smart contract wrappers.
  - **CAP-87 `ML-DSA-65` Post-Quantum Guardian:** NIST FIPS-204 lattice-signature emergency kill-switch (`pq_emergency_pause`, `pq_force_mark_impaired`) verified directly via `env.crypto().ml_dsa_65_verify`.
  - **Timelocked Upgrades & Asymmetric Governance:** 24-hour user rage-quit window on WASM upgrades and cap hikes, 0-second cap cuts, `+/-5%` Rolling Price Anchor circuit breaker, and `0.50%` rebalance NAV slippage guard.
- **Open Agent Risk Graph (`x402`):** Free public `/api/v1/vault/exposure` plus HTTP 402 payment-gated `/api/v1/agent/risk-graph` settled natively on Stellar Horizon.

---

## Live Stellar Testnet Deployments (Protocol 30, 100% Real CPI)
- **VaneRouter:** `CCGE6SKW3CDJJVLDC4L4LMVGS63SUXL7TVURSZKRIBOPBJIJOELNDZTT`
- **4-Role Separation:** Owner (`GDKGQ6...XBCL`), Curator (`GA7ZQP...DWI2`), Allocator (`GAUQYE...CWOK`), Guardian (`GBVIE7...H3U6`)
- **Testnet Asset (XLM SAC):** `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` (Mainnet targets Circle USDC SAC `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75`)
- **Blend FixedV2 Pool Adapter:** `CDESEGG6YUUCJEBKDRL65FKGVDUKUD4XQLJRPBSCOLTFCVIEHQM2DRHK` (Live Blend V2 `CCEBVD...4HGF`, auto-isolated `WindDown` at `97.97%` util)
- **DeFindex XLM Vault Adapter:** `CCIMAOYTM4GVJK36CZLGOHGSNEAFTWKS6GAC62RXKZX6G6SAIYMBSBVO` (Live DeFindex `CCLV4H...FSF6`)
- **Soroswap XLM/USDC LP Adapter:** `CD522NYPNL4B5UNRDXHQPMDZNFTOYPTV7UX5VIZGN2AFK52DFGKSETJX` (Live Soroswap Pair `CCBX3N...7RQS`)
- **Soroswap XLM/bUSDC LP Adapter:** `CBAVW372WOXLSF4MIGD6ZEFFUOJIO2BYSRLWP6YRFGHRB2LLE7SIT76U` (Live Soroswap Pair `CBR76W...YM3V`)
- **Aquarius Stableswap LP Adapter:** `CDWYN6HSUUTVTS6JA3DC27QXCQQT5QSGEJZ7DUCWC55QJCMQJE7JUYBA` (Live Aquarius `CDYWN3...QJPB`)

---

## 60-Second Judge Verification Guide
1. Open `https://vane.aethereal.top/` and watch the live Soroban RPC Topology and Water-Filling table load from Protocol 30 Testnet.
2. Open `https://vane.aethereal.top/vaults/usdc`, connect Freighter (Stellar Testnet), and test `Deposit`, `Withdraw`, `Transfer`, `Breakdown`, `Position & P&L`, and `Activity`.
3. Open `https://vane.aethereal.top/risk` to inspect all 5 real-CPI adapter dependency stacks, Protocol 30 CAP-84/CAP-87 on-chain proofs, and run the live `x402` API Inspector (`402` -> `200` -> `402` replay protection).

## 2m30s Demo Video Recording Script (Shot List)
1. **0:00 - 0:25 (Hook & Problem):** Show `https://vane.aethereal.top/` Hero live metrics (`TVL`, `Net APY`, `4/5 Active Venues`) and explain fragmented Stellar yields + why 90%+ utilization traps depositors.
2. **0:25 - 0:55 (Live Real-CPI Routing & Auto-Isolation):** Scroll to `Where your USDC earns.` and toggle `$10K` -> `$100K`. Highlight Blend V2 automatically isolated at `WindDown (0% cap)` because live utilization is `97.97%`, while capital flows across DeFindex, Soroswap USDC, Soroswap bUSDC, and Aquarius.
3. **0:55 - 1:30 (Live Vault Deposit & Breakdown):** Switch to `/vaults/usdc`, connect Freighter, show live `XLM SAC` balance, preview `Est. Shares`, switch to `/vaults/breakdown` (`By Venue` / `By Risk Tier`), and `/vaults/position` (`AreaChart` live share price).
4. **1:30 - 2:05 (Protocol 30 CAP-84 + CAP-87 & x402 API):** Switch to `/risk`, click `DeFindex` and `Aquarius` dependency stacks, test `Free Exposure (Live RPC)` (`HTTP 200`), `x402 Challenge` (`HTTP 402`), and show the Stellar Expert `CAP-84` muxed + `CAP-87` ML-DSA-65 proof links.
5. **2:05 - 2:30 (Close & SCF Roadmap):** Show `/ops` role-gated Guardian controls and state the Mainnet Circle USDC launch + SCF Milestone 1 plan.
