# ADR: Architectural Decisions

## ADR-001: Universal Strategy Adapter Trait (Morpho V2 + DeFindex Pattern)
- **Decision:** The core `vane-router` vault never hardcodes Blend, DeFindex, or Spectra internals. Every yield venue implements a uniform Soroban adapter interface (`deposit`, `withdraw`, `real_assets`, `current_apy_bps`, `utilization_bps`, `risk_tier`, `emergency_unwind`).
- **Rationale:** Matches Morpho Vaults V2 and DeFindex composability. Adding a new Stellar protocol requires auditing only a small adapter contract rather than modifying the core vault.

## ADR-002: Four-Role Separation (`Owner`, `Curator`, `Allocator`, `Guardian`)
- **Decision:** Separate administrative authority, risk policy, daily rebalancing, and emergency response into four distinct Soroban addresses.
- **Rationale:** Prevents single-key catastrophic compromise. Even a compromised `Allocator` key can only move funds between Curator-whitelisted adapters within strict caps.

## ADR-003: Virtual Shares Offset & Explicit `Impaired` Lifecycle State
- **Decision:** Use ERC-4626 virtual share/asset offset (`VIRTUAL_OFFSET = 1_000`) and four explicit adapter states (`Active`, `WindDown`, `Impaired`, `Removed`).
- **Rationale:** Prevents first-depositor share-price inflation attacks and directly eliminates the stale-NAV offboarding flaw behind the July 2026 Lazy Summer exploit.

## ADR-004: High-Water Mark (HWM) Fee Accounting
- **Decision:** Track `high_water_mark` (scaled `1e7`) per vault. Performance fees (default `1000 bps` = 10%, hard-capped at `2000 bps` = 20%) mint fee shares only when `share_price > high_water_mark`.
- **Rationale:** Aligns protocol/curator revenue strictly with depositor profit (Kamino Earn model).

## ADR-005: Protocol 30 Millisecond Timestamps & Self-Extending TTL
- **Decision:** Target Soroban Rust SDK `30.0.0` (Protocol 30 "Bell") and extend instance + persistent TTL on every mutating call.
- **Rationale:** Ensures exact settlement/rebalance telemetry and prevents Soroban state archival from interrupting vault operations.
