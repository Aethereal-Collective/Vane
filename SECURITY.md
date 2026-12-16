# Security Architecture & Policy

## Threat Model & Protections Built Into Vane

Vane's security architecture synthesizes audited patterns from Morpho Vaults V2, Kamino Earn Vaults, Yearn V3, and post-mortem lessons from the July 2026 Lazy Summer Protocol exploit.

### 1. Four-Role Separation of Privileges
- **Owner:** Assigns or rotates `Curator`, `Guardian`, and `FeeReceiver`. Cannot directly move user funds or bypass caps.
- **Curator:** Whitelists yield adapters, configures absolute and relative allocation caps (`max_allocation_bps`), sets performance fee rates (hard-capped at 20% = 2000 bps), and appoints `Allocator`.
- **Allocator:** Moves liquidity strictly between whitelisted, active adapters within Curator-defined caps. Cannot withdraw user funds to external addresses.
- **Guardian:** Holds emergency-only powers (`pause()`, `mark_impaired()`, `emergency_unwind()`). Cannot redirect funds to arbitrary recipients.

### 2. Share-Price Inflation / First-Depositor Attack Prevention
- Vane uses virtual offset accounting (`VIRTUAL_SHARES` / `VIRTUAL_ASSETS` offset) in share-to-asset conversions, making donation-based share-price manipulation economically unviable.

### 3. Safe Strategy Offboarding (Anti-Stale-NAV Protection)
- Setting an adapter's cap to `0` is not enough if an underlying pool is impaired.
- Vane tracks explicit adapter lifecycle states (`Active`, `WindDown`, `Impaired`, `Removed`).
- Impaired adapters are quarantined from new deposits and explicitly accounted for during emergency unwinds so broken venues cannot distort vault NAV or enable share inflation drains.

### 4. High-Water Mark (HWM) Performance Fees
- Performance fees accrue only when `current_share_price > high_water_mark`.
- Drawdowns must fully recover before any new fee shares are minted. Principal is never taxed.

### 5. Soroban-Specific Protections
- **Authorization:** Every privileged call verifies `caller.require_auth()` against the exact role address.
- **Checks-Effects-Interactions (CEI):** All state updates occur before external SEP-41 token transfers or adapter invocations.
- **Self-Extending TTL:** Mutating calls automatically extend instance and persistent storage TTL so user balances and vault state cannot silently archive.
- **Checked Arithmetic:** All share, fee, and cap calculations use checked `i128` math with explicit overflow/underflow errors.

## Reporting a Vulnerability
Please open a private security advisory on the repository or contact the maintainers directly before public disclosure. Never commit secret keys (`S...`) or `.env` files.
