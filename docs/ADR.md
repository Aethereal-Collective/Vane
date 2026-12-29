# ADR: Architectural Decisions

## ADR-001: Universal Strategy Adapter Trait (Morpho V2 + DeFindex Pattern)
- **Decision:** The core `vane-router` vault never hardcodes Blend, DeFindex, or Spectra internals. Every yield venue implements a uniform Soroban adapter interface (`deposit`, `withdraw`, `real_assets`, `current_apy_bps`, `utilization_bps`, `risk_tier`, `emergency_unwind`).
- **Rationale:** Matches Morpho Vaults V2 and DeFindex composability. Adding a new Stellar protocol requires auditing only a small adapter contract rather than modifying the core vault.

## ADR-002: Four-Role Separation (`Owner`, `Curator`, `Allocator`, `Guardian`)
- **Decision:** Separate administrative authority, risk policy, daily rebalancing, and emergency response into four distinct Soroban addresses.
- **Rationale:** Prevents single-key catastrophic compromise. Even a compromised `Allocator` key can only move funds between Curator-whitelisted adapters within strict caps.

## ADR-003: Virtual Shares Offset & Explicit `Impaired` Lifecycle State
- **Decision:** Use ERC-4626 virtual share/asset offset (`VIRTUAL_OFFSET = 1_000_000`) and four explicit adapter states (`Active`, `WindDown`, `Impaired`, `Removed`).
- **Rationale:** Prevents first-depositor share-price inflation attacks and directly eliminates the stale-NAV offboarding flaw behind the July 2026 Lazy Summer exploit.

## ADR-004: High-Water Mark (HWM) Fee Accounting
- **Decision:** Track `high_water_mark` (scaled `1e7`) per vault. Performance fees (default `1000 bps` = 10%, hard-capped at `2000 bps` = 20%) mint fee shares only when `share_price > high_water_mark`.
- **Rationale:** Aligns protocol/curator revenue strictly with depositor profit (Kamino Earn model).

## ADR-005: Protocol 30 ("Bell") Target & Self-Extending TTL
- **Decision:** Target Soroban Rust SDK `30.0.0` (Protocol 30 "Bell") using deterministic ledger timestamps (`env.ledger().timestamp()`) and extend instance + persistent TTL on every mutating call.
- **Rationale:** Ensures deterministic timelock/profit-unlock accounting and prevents Soroban state archival from interrupting vault operations.

## ADR-006: CAP-84 Muxed Contract Sub-Account Routing (`W...`)
- **Decision:** Support Protocol 30 `MuxedAddress` (`W...`) in `deposit_muxed` and SEP-41 `transfer` so partners and institutions can route deposits into distinct sub-accounts (`muxed_id: u64`) on a single `vane-router` contract.
- **Rationale:** Eliminates per-partner contract deployment overhead while preserving clean on-chain volume attribution (`MuxedVolume(u64)`) and event indexing.

## ADR-007: CAP-87 Post-Quantum `ML-DSA-65` Guardian Kill-Switch
- **Decision:** Allow the vault `Owner` to register a 1,952-byte NIST FIPS-204 `ML-DSA-65` public key (`set_guardian_pq_key`) and verify 3,309-byte PQ signatures on-chain via `env.crypto().ml_dsa_65_verify` for `pq_emergency_pause` and `pq_force_mark_impaired`, bound to `current_contract_address`, `network_id`, monotonic nonces, and deadlines.
- **Rationale:** Provides quantum-resistant emergency halt and venue isolation authority with cross-network and same-chain replay protection.

## ADR-008: Rehearse the Exit Before Funding a Venue
- **Decision:** A venue receives money only after the router has rehearsed the full trip (deposit, complete withdrawal) in the same transaction and measured at least `min_exit_bps` coming back. The adapter always fails at the end of the rehearsal, which rolls everything back, and carries the result in the error code.
- **Rationale:** APY, utilization and risk scores describe a venue. A rehearsal tests the one thing a depositor needs, which is that the money can leave. Rolling back by failing needs no trusted cleanup code.
- **Consequences:** Compute cost limits this to one venue per transaction, so deposits wait in cash for the allocator. The test covers the present moment only and says nothing about later price moves.

## ADR-009: A Broken Venue Must Not Trap Everyone
- **Decision:** `withdraw_degraded` lets a depositor leave while a venue cannot be read. That venue counts as zero for the person leaving, who states the minimum they accept.
- **Rationale:** Normal withdrawals need every venue to report a balance, so one failing venue could block all exits. Those who leave early give up their claim on it, and those who stay keep any later recovery.
