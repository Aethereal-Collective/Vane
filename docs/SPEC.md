# SPEC: Vane Smart Contract & Risk Engine Specification

## 1. Soroban Contracts (`contracts/`)
Toolchain: Stellar CLI `30.0.1`, Soroban Rust SDK `30.0.0`, target `wasm32v1-none`.

### A. `vane-adapter` (Standardized Yield Venue Adapter)
Every yield venue adapter exposes:
- `init(admin, router, asset, name, protocol_tag, risk_tier, base_apy_bps, initial_util_bps, backstop_bps)`
- `deposit(amount: i128) -> i128` (callable only by `router`)
- `withdraw(amount: i128) -> i128` (callable only by `router`)
- `real_assets() -> i128` (principal + accrued yield on-chain)
- `accrue_yield()` (realizes yield growth based on ledger time & APY)
- `metrics() -> VenueMetrics` (`apy_bps`, `utilization_bps`, `backstop_bps`, `risk_tier`, `real_assets`)
- `emergency_unwind() -> i128` (returns all liquid assets to `router`)

### B. `vane-router` (Core Curated Yield Router Vault)
#### Roles
- `owner: Address`
- `curator: Address`
- `allocator: Address`
- `guardian: Address`
- `fee_receiver: Address`
- `protocol_treasury: Address`

#### Adapter Config & Lifecycle
- `AdapterStatus`: `Active | WindDown | Impaired | Removed`
- `AdapterConfig`:
  - `adapter: Address`
  - `status: AdapterStatus`
  - `max_allocation_bps: u32` (0..=10000, default `0`)
  - `max_absolute_cap: i128` (default `0`)
  - `risk_tier: u32` (`1` = Tier A Low, `2` = Tier B Moderate, `3` = Tier C Elevated)
  - `max_util_bps: u32` (e.g. `9000` = 90% hard utilization guard)

#### Core Entrypoints
- `initialize(asset, roles, fee_bps, idle_buffer_bps)`
- `add_adapter(adapter, risk_tier, max_util_bps)` (`Curator`, starts with 0 caps)
- `set_adapter_caps(adapter, max_allocation_bps, max_absolute_cap, status)` (`Curator`)
- `deposit(user, amount) -> i128` (mints shares using virtual offset, routes excess over `idle_buffer_bps` to highest risk-adjusted eligible adapter)
- `withdraw(user, shares) -> i128` (burns shares, pays from idle buffer first, then pulls from adapters in withdrawal order)
- `rebalance(from_adapter, to_adapter, amount)` (`Allocator`, enforces caps, `Active` status, and `utilization <= max_util_bps`)
- `harvest_and_accrue() -> i128` (accrues adapter yields, enforces High-Water Mark fee split: 70% Curator / 30% Treasury)
- `emergency_pause(paused: bool)` (`Guardian`)
- `deposit_muxed(user, vault_subaccount: MuxedAddress, amount, min_shares_out) -> i128` (Protocol 30 CAP-84 `W...` sub-account deposit & volume attribution)
- `pq_emergency_pause(paused, nonce, deadline, signature: BytesN<3309>)` & `pq_force_mark_impaired(adapter, nonce, deadline, signature: BytesN<3309>)` (Protocol 30 CAP-87 NIST FIPS-204 `ML-DSA-65` Guardian kill-switch)
- `set_withdraw_queue(queue)` / `set_deposit_limit(limit)` / `set_group_cap(group, max_group_bps)` / `set_adapter_group(adapter, group)` (`Curator`, Morpho-V2/Yearn-V3 withdrawal ordering, guarded-launch TVL cap, and anti-contagion dependency caps)
- `force_deallocate(caller, adapter, amount) -> i128` (permissionless liquidity recovery from `WindDown`, over-utilized, or buffer-starved adapters)
- `mark_impaired_and_unwind(adapter)` (`Guardian`, sets `Impaired` and unwinds liquidity safely)
- Read getters: `total_assets()`, `total_shares()`, `share_price()`, `high_water_mark()`, `balance_of(user)`, `max_deposit()`, `max_withdraw(user)`, `get_adapters()`, `get_withdraw_queue()`, `get_vault_state()`

## 2. Share & High-Water Mark Math
- Scale factor: `SCALE = 10_000_000` (`1e7`, Stellar standard 7 decimals).
- Virtual offset: `VIRTUAL_OFFSET = 1_000_000`.
- `shares_out = amount * (total_shares + VIRTUAL_OFFSET) / (total_assets + VIRTUAL_OFFSET)`
- `assets_out = shares * (total_assets + VIRTUAL_OFFSET) / (total_shares + VIRTUAL_OFFSET)`
- `share_price = (total_assets + VIRTUAL_OFFSET) * SCALE / (total_shares + VIRTUAL_OFFSET)`
- If `share_price > high_water_mark`:
  - `gain_assets = (share_price - high_water_mark) * total_shares / SCALE`
  - `fee_assets = gain_assets * performance_fee_bps / 10_000`
  - Mint `fee_shares` split 70% to `fee_receiver` and 30% to `protocol_treasury`, then set `high_water_mark = share_price`.

## 3. Live Network Targets
- **Stellar Testnet RPC:** `https://soroban-testnet.stellar.org`
- **Stellar Mainnet RPC:** `https://mainnet.sorobanrpc.com`
- **Testnet USDC SAC:** `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`
- **Mainnet USDC SAC:** `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75`
