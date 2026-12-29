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
- **Consequences:** Each transaction rehearses at most one venue. See ADR-010 for how deposits use it. The test covers the present moment only and says nothing about later price moves.

## ADR-009: A Broken Venue Must Not Trap Everyone
- **Decision:** `withdraw_degraded` lets a depositor leave while a venue cannot be read. That venue counts as zero for the person leaving, who states the minimum they accept.
- **Rationale:** Normal withdrawals need every venue to report a balance, so one failing venue could block all exits. Those who leave early give up their claim on it, and those who stay keep any later recovery. An adapter must therefore fail when it cannot price its position. Reporting the last known value would hide the problem and let the first to leave take everyone's share.

## ADR-010: A Deposit Funds One Tested Venue by Itself
- **Decision:** With the exit floor on, `deposit` and `route_idle` rehearse and fund the one venue with the most room under its caps. Score breaks ties. A refused venue is skipped for one hour. When a supply queue is set, only venues in it take part.
- **Rationale:** An earlier version left new deposits in cash until an operator called `route_to`. Morpho Vault V2 forwards each deposit to one `liquidityAdapter` (`VaultV2.enter`), and Yearn V3 with `auto_allocate` sends it to `default_queue[0]`. Vane does the same with the exit test in front. MetaMorpho V1 likewise supplies deposits only to markets in its `supplyQueue`. Choosing by room instead of a fixed venue lets later deposits fill the rest, because every deposit also raises the first venue's cap.
- **Consequences:** The curator must leave out any venue whose rehearsal does not fit inside a deposit, because a budget error cannot be caught and would fail the whole deposit. On vXLM that is Aquarius, which made every deposit of 200 XLM or more fail in simulation before the queue applied. It is also last in the withdraw queue. The deposit succeeds even when the venue is refused. If the vault changes between simulation and execution, a deposit can fail without moving money and must be sent again. Extra cash from a large deposit waits for the next deposit or for `route_to`.

## ADR-011: A Pool's Price Must Have Been There for a While
- **Decision:** The Soroswap adapter stores a reference price. It follows the pool by at most 1% every 5 minutes, and a deposit is refused when the pool is more than 1% away from it. The adapter's own trades move the reference by the same factor.
- **Rationale:** Slippage limits compare a trade with the pool's current price, so they pass when an attacker moved that price earlier in the same transaction. A price that changes slowly cannot be moved in one transaction. An oracle is not usable on testnet, where pool prices sit far from it.
- **Consequences:** After a real price jump, deposits into that pool wait until the reference catches up, about 5 minutes per 1%. The money goes to another venue or stays as cash. Withdrawals never depend on this check.

## ADR-012: Rebalance Before Routing Cash
- **Decision:** The keeper moves money out of venues that are over their limit first and routes new cash second. When the price anchor check fails it sends `check_price_anchor`, which pauses the vault, and does nothing else. Without an oracle answer it moves nothing.
- **Rationale:** On a testnet vault the old order filled every free cap with cash and left the over-limit venue with nowhere to drain.
