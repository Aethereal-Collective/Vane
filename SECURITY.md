# Security Architecture & Policy

## Threat Model & Protections Built Into Vane

Vane's security architecture combines defense-in-depth vault accounting guards with Stellar Protocol 30 ("Bell") cryptographic primitives.

### 1. Four-Role Separation & 2-Step Ownership
- **Owner:** Proposes/accepts ownership (`propose_owner` / `accept_owner`), assigns or rotates `Curator`, `Allocator`, `Guardian`, and `FeeReceiver`, sets performance fee rates (hard-capped at `20%` = `2,000 bps`), and can `abdicate(selector)` governance entrypoints permanently. Cannot directly move user funds or bypass caps.
- **Curator:** Whitelists yield adapters, configures absolute/relative/group allocation caps, the exit floor, `max_rate_bps` and `idle_buffer_bps`.
- **Allocator:** Moves liquidity between whitelisted, active adapters and cash within Curator-defined caps, a 60-second cooldown and a 1% loss limit, and fulfills queued async redemptions (`fulfill_redeem`). Cannot withdraw user funds to external addresses.
- **Guardian:** Holds emergency-only powers (`emergency_pause()`, `force_mark_impaired()`, `mark_impaired_and_unwind()`, `revoke_pending_*`, `reset_price_anchor()`, `set_guardian_pq_key()`, `clear_guardian_pq_key()`). Cannot redirect funds to arbitrary recipients.

### 2. Flash-Loan, Governance & Velocity Protections
- **Intra-Transaction Flash-Loan Cap Anchor (`first_total_assets`):** Anchors `total_assets` on first entry into `run_nonreentrant` so same-transaction flash deposits cannot inflate `relativeCap` or `group_cap` limits.
- **Irreversible Governance Abdication (`abdicate`):** Permanently locks sensitive governance selectors (`roles`, `set_fee`, `fee_inc`, `tl_red`, `cap_inc`, `upgrade`, `max_rate`, `set_meta`) with `RouterError::SelectorAbdicated`.
- **Yield Velocity Ceiling (`set_max_rate_bps`):** Caps yield velocity per second up to `MAX_MAX_RATE_BPS = 20_000` (`200% APR`), locking excess yield spikes into `LockedProfit`.
- **Asymmetric Timelocks:** `0s` instant cap cuts and fee reductions; `24h` (`86,400s`) timelocked cap hikes, fee increases, timelock reductions, and WASM upgrades (`submit_upgrade` / `accept_upgrade`) with Guardian revocation.

### 3. Protocol 30 ("Bell") Post-Quantum Guardian (`CAP-87`)
- Active on the main vault (`vXLM`) with a `1,952`-byte NIST FIPS-204 `ML-DSA-65` public key.
- `pq_emergency_pause` and `pq_force_mark_impaired` bind `network_id`, contract address, `nonce` (`InvalidPqNonce`), and `deadline` (`SignatureExpired`) and verify signatures directly via `env.crypto().ml_dsa_65_verify`.

### 4. Share-Price Inflation, Reentrancy & Safe Offboarding
- **Virtual Offset Accounting:** `VIRTUAL_SHARES` / `VIRTUAL_ASSETS` offset neutralizes first-depositor donation inflation attacks.
- **Read-Only & Mutating Reentrancy Guards:** `ReentrancyLock` blocks both callback reentrancy and read-only NAV view manipulation (`share_price`, `total_assets`, `get_vault_state`).
- **Safe Strategy Offboarding:** Explicit adapter lifecycle states (`Active`, `WindDown`, `Impaired`, `Removed`) plus `90%` utilization hard cap (`MAX_UTIL_HARD_CAP_BPS = 9_000`) and `force_deallocate` when an adapter is `WindDown`, over-utilized, or cash is below target. Anyone may call it on tier 1 and 2 venues. Tier 3 venues are allocator only.
- **High-Water Mark (HWM) Fees:** Performance fees accrue strictly above `high_water_mark`.

- **Exit Rehearsal (`min_exit_bps`):** No venue is funded unless a rolled-back deposit and full withdrawal returns at least 99% in the same transaction. Results carry a one-time salt, so a venue cannot forge a pass. The floor can only rise while the timelock is active.
- **Degraded Withdrawals (`withdraw_degraded`):** A venue that stops answering cannot block withdrawals from the rest of the vault.
- **Fees Never Reach Old Gains:** The high-water mark advances while the fee is zero, and gains are settled at the old rate before a new rate applies.

### 5. Soroban-Specific Protections
- **Authorization & CEI:** Every privileged call verifies `caller.require_auth()` and follows Checks-Effects-Interactions before external SEP-41 or adapter CPI calls.
- **Self-Extending TTL & Checked Math:** Mutating calls extend instance/persistent storage TTL; all arithmetic uses checked `i128` math.

### 6. Automated Verification & Mutation Testing
- Commands and current results are kept in one place: [docs/UAT.md](docs/UAT.md).
- Not audited by an external firm. Known limits are listed in the [README](README.md#limits).

## Reporting a Vulnerability
Please open a private security advisory on the repository or contact the maintainers directly before public disclosure. Never commit secret keys (`S...`) or `.env` files.
