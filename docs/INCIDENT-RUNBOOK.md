# Vane Incident Response & Mainnet Security Runbook

## 1. Role Matrix & Multisig Separation (Mainnet Standard)
| Role | Recommended Signer | Permitted Actions |
| --- | --- | --- |
| **Owner** | 3-of-5 Hardware Multisig (Cold) | `propose_owner`, `accept_owner`, `set_roles`, `set_timelock`, `submit_timelock_reduction`, `submit_fee_increase`, `submit_upgrade`, `accept_upgrade`, `abdicate`, `sweep_excess_tokens`, `sweep_other_token` |
| **Curator** | 2-of-3 Risk Committee Multisig | `add_adapter`, `set_adapter_caps` (instant cuts, timelocked hikes), `submit_cap_increase`, `set_supply_queue`, `set_withdraw_queue`, `set_group_cap`, `set_deposit_limit`, `set_min_exit_bps`, `set_idle_buffer_bps`, `set_max_rate_bps`, `set_profit_unlock_period`, `set_max_price_deviation_bps`, `set_max_rebalance_slippage_bps` |
| **Allocator** | Dedicated Keeper Hot Key (Bounded) | `rebalance`, `force_deallocate`, `route_idle`, `route_to`, `fulfill_redeem`, `fulfill_redeem_min` |
| **Guardian** | 2-of-3 Incident Response Multisig | `emergency_pause`, `mark_impaired_and_unwind`, `force_mark_impaired`, `reset_price_anchor`, `revoke_pending_cap`, `revoke_pending_fee`, `revoke_pending_timelock`, `revoke_pending_upgrade`, `set_guardian_pq_key` |

## 2. Severity Playbooks

### Scenario A: Underlying Protocol Exploit / Oracle Anomaly / Depeg
1. **Detect:** Keeper alert fires (`Price Anchor Deviation` or `Vault is PAUSED`), or external monitor flags abnormal utilization/drain on a venue.
2. **Contain (< 2 minutes):**
   - Guardian runs `emergency_pause(true)` via `/ops` or `@vane/cli` (`npm run vane -- pause true --send`) to halt all new deposits and rebalances. User withdrawals and `request_redeem` remain open.
3. **Isolate (< 5 minutes):**
   - Guardian runs `mark_impaired_and_unwind(adapter)` first to pull all liquid assets back to `TrackedIdleAssets` and clear any `PendingCap`.
   - If the external protocol is frozen or reverting (`emergency_unwind` fails), Guardian immediately runs `force_mark_impaired(adapter)` (zero external calls) to exclude the broken adapter from vault NAV and unbrick deposits/withdrawals.
4. **Recover & Resume:**
   - Verify vault solvency (`get_vault_state`) and healthy adapters.
   - If share price dropped beyond `MaxPriceDeviationBps` (`5%`), Guardian runs `reset_price_anchor()` while paused, publishes a signed post-mortem, and calls `emergency_pause(false)`.

### Scenario B: Malicious or Compromised Timelock Proposal
1. Guardian immediately calls the matching revoke: `revoke_pending_cap(adapter)`, `revoke_pending_fee()`, `revoke_pending_timelock()` or `revoke_pending_upgrade()`.
2. Owner rotates compromised `Curator` or `Allocator` key via `set_roles()`.

### Scenario C: Adapter High Utilization / Liquidity Crunch
1. Allocator or Keeper moves money out of the congested venue with `rebalance`, or with `force_deallocate` and then `route_to` when a rebalance is too large for one transaction. The Curator can also set its status to `WindDown` via `set_adapter_caps(..., 0, 0, WindDown)` (0-second delay).
2. Users needing immediate liquidity exit from cash (35% target) and healthy adapters in one transaction. If those run short, exits queue via `request_redeem` and settle via `fulfill_redeem_min`. If a venue does not answer at all, `withdraw_degraded` pays a holder's share of the rest.

### Scenario D: The Keeper Stops
1. **Notice:** the allocator account sends no transaction for more than an hour while a venue is over its cap or cash is far from 35%.
2. **Effect:** deposits and withdrawals keep working. Only rebalancing and refilling cash stop.
3. **Fix:** restart the keeper container (`services/keeper/Dockerfile`). Do not start a second copy with the same allocator key while the first one runs.

## 3. Post-Mortem Template
- **Incident ID & UTC Window:**
- **Root Cause & Affected Adapter:**
- **Timeline (Detect -> Pause -> Impair -> Anchor Reset -> Unpause):**
- **Financial Impact (Recovered vs Written-Off USDC):**
- **Preventive Action Items:**
