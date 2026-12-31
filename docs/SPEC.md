# SPEC: Vane Smart Contract & Risk Engine Specification

## 1. Soroban Contracts (`contracts/`)
Toolchain: Stellar CLI `30.0.1`, Soroban Rust SDK `30.0.0`, target `wasm32v1-none`.

### A. Venue Adapters
Live: `vane-adapter-blend`, `vane-adapter-defindex`, `vane-adapter-soroswap`, `vane-adapter-aquarius`. `vane-adapter` is a reference adapter for tests and holds no live money. Every adapter exposes:
- `__constructor(admin, router, asset, <venue address>, name, protocol_tag, risk_tier, apy_bps, utilization_bps, backstop_bps)` (Blend also takes `reserve_index`)
- `deposit(amount: i128) -> i128` (callable only by `router`)
- `withdraw(amount: i128) -> i128` (callable only by `router`)
- `real_assets() -> i128` (current value of the position)
- `accrue_yield() -> i128` (updates the recorded value from the venue)
- `metrics() -> VenueMetrics` (`name`, `protocol_tag`, `risk_tier`, `apy_bps`, `utilization_bps`, `backstop_bps`, `real_assets`, `principal`). Blend reads rate, utilization and backstop live. The others return curator estimates set with `update_metrics`.
- `emergency_unwind() -> i128` (returns all liquid assets to `router`)
- `propose_admin` / `accept_admin`, `sweep_reward_token`. Adapters cannot be upgraded.
- `rehearse_exit(amount: i128, salt: u32)` (callable only by `router`; deposits `amount`, runs `emergency_unwind`, then always fails with contract error `(salt << 14) | recovered_bps`, so every step is rolled back)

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
- `__constructor(asset, roles, performance_fee_bps, idle_buffer_bps)`
- `add_adapter(adapter, risk_tier, max_util_bps)` (`Curator`, starts with 0 caps)
- `set_adapter_caps(adapter, max_allocation_bps, max_absolute_cap, status)` (`Curator`)
- `deposit(user, amount) -> i128` (mints shares using virtual offset, then tests and funds one venue with the cash above `idle_buffer_bps`, see the rehearsal rules below)
- `withdraw(user, shares) -> i128` (burns shares, pays from idle buffer first, then pulls from adapters in withdrawal order)
- `rebalance(from_adapter, to_adapter, amount)` (`Allocator`, enforces caps, `Active` status, and `utilization <= max_util_bps`)
- `harvest_and_accrue() -> i128` (accrues adapter yields, enforces High-Water Mark fee split: 70% Curator / 30% Treasury)
- `mint(user, shares, max_assets_in)`, `withdraw_min(user, shares, min_assets_out, partner_id)`, `withdraw_assets(user, assets, max_shares_in)` (the same actions with a limit set by the caller)
- `deposit_with_partner(user, amount, min_shares_out, partner_id: u32) -> i128` and `partner_volume(partner_id)` (partner attribution)
- `request_redeem(user, shares)`, `cancel_redeem(user)` (user), `fulfill_redeem(user)`, `fulfill_redeem_min(user, min_assets_out)` (`Allocator`)
- `submit_cap_increase` (`Curator`), `submit_fee_increase`, `submit_timelock_reduction`, `submit_upgrade` (`Owner`): each waits out the timelock before its `accept_*`, and the `Guardian` can cancel it with `revoke_pending_*`
- `abdicate(selector)` (`Owner`, gives up a governance action for good)
- `route_idle(max_hops) -> u32` (`Allocator`, funds the next venue from cash)
- `emergency_pause(paused: bool)` (`Guardian`)
- `deposit_muxed(user, vault_subaccount: MuxedAddress, amount, min_shares_out) -> i128` (Protocol 30 CAP-84 `W...` sub-account deposit & volume attribution)
- `pq_emergency_pause(paused, nonce, deadline, signature: BytesN<3309>)` & `pq_force_mark_impaired(adapter, nonce, deadline, signature: BytesN<3309>)` (Protocol 30 CAP-87 NIST FIPS-204 `ML-DSA-65` Guardian kill-switch)
- `set_supply_queue(queue)` / `set_withdraw_queue(queue)` / `set_deposit_limit(limit)` / `set_group_cap(group, max_group_bps)` / `set_adapter_group(adapter, group)` (`Curator`, Morpho-V2/Yearn-V3 withdrawal ordering, guarded-launch TVL cap, and anti-contagion dependency caps)
- `force_deallocate(caller, adapter, amount) -> i128` (liquidity recovery from `WindDown`, over-utilized, or buffer-starved adapters. Open to anyone for tiers 1 and 2 within the rebalance loss limit; only the `Allocator` may call it on a tier 3 venue or accept a larger loss)
- `mark_impaired_and_unwind(adapter)` (`Guardian`, sets `Impaired` and unwinds liquidity safely)
- `route_to(adapter, max_amount) -> i128` (`Allocator`, funds one venue from idle cash after a passing exit rehearsal; returns the amount sent, `0` when refused)
- `set_min_exit_bps(min_exit_bps)` (`Curator`, exit floor; while a timelock is active it can only be raised, otherwise `TimelockRequired` #19)
- `min_exit_bps() -> u32`, `exit_leg(adapter) -> ExitLeg { adapter, claimed, recoverable, recoverable_bps }` (live rehearsal of the current position, simulate to read)
- `withdraw_degraded(user, shares, min_assets_out) -> i128` (exit while a venue cannot be read; that venue is valued at zero for the caller; `VaultNotDegraded` #43 when every venue answers)
- Read getters: `total_assets()`, `total_shares()`, `share_price()`, `high_water_mark()`, `balance_of(user)`, `max_deposit()`, `max_withdraw(user)`, `get_adapters()`, `get_supply_queue()`, `get_withdraw_queue()`, `get_dynamic_cap(adapter)`, `get_user_position(user)`, `get_vault_state()`, and the SEP-56 names in ADR-014

#### Limits in Code
- At most 12 adapters. Performance fee at most 20%. Utilization ceiling at most 90%. Timelock at most 7 days.
- A venue's cap is the lower of its percentage and its absolute cap. Above 75% of the venue's utilization ceiling the cap shrinks in a straight line to a fifth of its size, and it is zero past the ceiling.

#### Exit Rehearsal Rules
- With `min_exit_bps > 0`, no venue receives money unless a rehearsal of that exact amount returns at least the floor. A trap, a wrong salt or any other error counts as `0`.
- The router draws a new salt (`1..=0x1FFFF`) per call from `env.prng()`, so a venue cannot pass by raising a guessed code.
- `rebalance` into a venue that fails reverts with `ExitNotProven` #42. `route_to` keeps the cash and emits `ExitRefused { adapter, amount, recovered_bps, required_bps }`.
- With the floor on, `deposit` and `route_idle` rehearse and fund one venue per call: the one with the most room under its caps, score breaking ties. With a supply queue set, only venues in the queue are eligible. A refused venue is skipped by this automatic path for 3,600 seconds. `route_to` can retry it at any time.
- `route_to` can fund Aquarius from cash. `rebalance` into it does not fit the transaction budget.
- vXLM queues: supply = DeFindex, Blend, Soroswap, Soroswap bUSDC. Withdraw = the same order, then Aquarius. A withdrawal that empties Aquarius together with other venues exceeds the transaction budget, so callers split it.
- Clients must add headroom to simulated `writeBytes`: the network counts entries that a rolled-back rehearsal touched, simulation does not. The CLI, keeper, SDK, MCP server and web app add 2,048 bytes. Any other client that calls `deposit` must do the same.
- The vault picks its venue when the transaction runs. A deposit that lands first can change the pick, and Stellar rejects any entry the later transaction did not declare. The web app and MCP server therefore declare the entries of every venue, read by simulating `exit_leg` for each one. In a test with four simultaneous depositors, 5 of 12 deposits landed without this and 12 of 12 with it. The CLI, keeper and SDK do not do this yet, so on failure they must simulate and sign again.
- A first deposit into DeFindex has one check less than Blend. On Blend the contract also reads live utilization. On DeFindex the curator enters it, so the exit test could miss a lending pool with no free cash. The 35% cap limits the loss.

### C. `vane-zapper` (Swap and Deposit)
Swaps through Soroswap pairs and deposits the result into a vault in one transaction. It holds no funds between calls.
- `zap_deposit(user, token_in, amount_in, target_vault, pair, min_swapped_out, min_shares_out) -> i128`
- `zap_deposit_multi_hop(...)` goes through `pair_a`, `mid_token` and `pair_b`. `zap_deposit_split(...)` sends `direct_bps` of the amount through the direct pair and the rest through the two hops.
- Quotes: `preview_zap_deposit`, `preview_zap_multi_hop`, `preview_zap_split`, and `quote_best_route`, which compares all three.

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

## 3. Public API Rules
- An unknown `vault` is refused (`400`, or a tool error over MCP). `usdc`, `xlm`, `eur`, `eurc` and the share names are accepted. Leaving it out means vXLM.
- `blendedApyBps` is measured against all vault assets, so idle cash lowers it, and the performance fee is already taken off. It matches the app.
- Risk scores and grades use utilization and backstop only where they are read live (Blend). Two-asset pools lose 20 points. There is no loss-probability field: the earlier one was a fixed table with no data behind it.
- `idleBufferPct` is the cash held now. `targetBufferPct` is the share the vault aims for.
- Clients must also declare the share balances of `fee_receiver` and `protocol_treasury` as writable. A gain that appears between simulation and execution mints the fee to them, and Stellar rejects undeclared entries.
- `rebalance` tests both venues and can exceed the size of one transaction on the five-venue vXLM vault. The keeper then uses `force_deallocate` (same cooldown and loss limit) followed by `route_to`.
- One withdrawal of nearly the whole vXLM vault does not fit either: 79% of it did, 100% did not. Leave in two steps or use `request_redeem`.
- Reads are repeated up to 5 times when the RPC says it is full. A refusal by the contract is never repeated.
- `totalAssetsUsd`, `idleAssetsUsd`, `realAssetsUsd` and `usdPerUnit` are `null` when the price oracle does not answer. USDC is counted at one dollar.
- `quote_smart_route` compares the zapper routes with the Stellar order book and returns the best. A zapper route is one transaction. The order book route takes two: the swap, then the deposit.
- `poolTvlUsd` is `null` on testnet. `mainnetReferenceTvlUsd` holds the mainnet figure of the same protocol.
- `/api/v1/vault/history` returns only prices the chain reported, plus the current one. The public RPC keeps about a week of events.
- MCP transaction builders always set a minimum. The default is the preview less 0.5%. `slippageBps` must be a whole number from 1 to 2000.
- An `x402` proof is marked used only when the data is ready. Two parallel uses on one server instance give one answer and one `409`. Two instances hit at the same moment can both answer, because the shared cache has no atomic insert.

## 4. Contract Review (29 December 2026)
Fixed, tested and live since the deployment of 30 December 2026.

| Finding | Fix |
| :--- | :--- |
| The adapter admin could sweep the position token of Soroswap, DeFindex and Aquarius adapters as a "reward" | `sweep_reward_token` refuses the pair, vault or share token |
| Assets sent to a venue while the vault had no shares were charged as profit to the next depositor, who lost about 10% | The high-water mark follows the price while no shares exist |
| Anyone could accept an old queued cap, fee or timelock change after a newer direct change | A direct change deletes the queued one |
| Burning one share unit raised the high-water mark without charging the fee | `burn` settles the fee first |
| The last holder lost locked profit when leaving through `withdraw_assets` | It pays out in full, as `withdraw` does |
| An Aquarius pool that could not quote still reported its last value, which blocked `withdraw_degraded` | It now returns `PoolQuoteFailed` (#11) |

A second review the same day found more. These are also fixed and live:

| Finding | Fix |
| :--- | :--- |
| Within one transaction an attacker could move a Soroswap pool, make the vault deposit at that price and move it back, keeping the difference | The adapter keeps a reference price that follows the pool by at most 1% every 5 minutes, and refuses a deposit when the pool is more than 1% away from it |
| Anyone could force the vault out of a two-asset pool at a price they had just moved | `force_deallocate` on tier 3 venues is allocator only |
| Two broken venues at once blocked the guardian from isolating either | Isolation counts the venues that answer |
| A new venue counted at once under a timelock, so a false balance could be cashed in the same day | It counts for nothing until its first cap has waited out the timelock |
| An `Impaired` venue could never be reopened under a timelock | It can, through a queued cap that the guardian can revoke |
| A venue could be set to `Removed` while it still held money, which cut the share price | Refused above 0.1 token, or when the venue does not answer |
| The last holder could not leave in full after a loss | The payout is limited to what the vault holds |
| Assets recovered after everyone left went to the next depositor | They become shares of the protocol treasury |
| Group caps could be loosened without the timelock, and raising the timelock kept changes queued under the shorter one | Under a timelock group caps only tighten; raising it clears the queue |
| Blend's emergency unwind failed when the pool was partly borrowed | It takes what is there and keeps the rest on the books |
| An Aquarius deposit could succeed while the pool gave no price | It now fails |
| The Soroswap admin could sweep the pool's second token, or change the oracle guard while the adapter held money | Both are refused |

The fresh deployment showed one more: a second transfer into a Soroswap venue ran out of the 40 MB a transaction may use, because the adapter asked the pool for its two tokens before every step. They never change, so it now remembers them.

Still open:
- LP value is still read from the pool's current reserves, so a large trade can move the share price for a moment. The reference price protects deposits into Soroswap, not the share price itself. Aquarius has no such check and stays outside the deposit queue. This needs an oracle before mainnet.
- Do not enable `set_oracle_guard` yet. It has not been proven safe against a stale or wrong oracle price.
- The guardian's emergency unwind has no minimum-received limit. It is meant for leaving fast, and it can sell into a bad price.
- BLND and AQUA rewards cannot be claimed by the adapters.
- A complete exit can fail when venues pay less than they reported. The holder can then withdraw in two steps.
- An x402 payment is not tied to the sender, and two server instances hit in the same second could both answer one payment on the hosted API.
- One transaction that swaps and deposits into vXLM exceeds the network computation limit, because that vault has five venues. The app then uses two transactions: an order book swap, then the deposit.
- `npm audit` reports 35 issues in packages used by the Stellar SDK and the wallet kit. The offered fixes are breaking changes.

## 5. Live Network Targets

| Vault | Venue | Tier | Cap | Absolute cap |
| :--- | :--- | :--- | :--- | :--- |
| vXLM | Blend v2.1 | 1 | 20% | 20,000 XLM |
| vXLM | DeFindex | 1 | 35% | 40,000 XLM |
| vXLM | Soroswap XLM/USDC | 3 | 20% | 20,000 XLM |
| vXLM | Soroswap XLM/bUSDC | 3 | 10% | 160 XLM |
| vXLM | Aquarius | 3 | 15% | 240 XLM |
| vUSDC | Blend v2.1 | 1 | 40% | 5,000 USDC |
| vUSDC | Blend TestnetV2 | 2 | 35% | 5,000 USDC |
| vEUR | Soroswap EURC/XLM | 3 | 35% | 1.3 EURC |
| vEUR | Soroswap EURC/USDC | 3 | 30% | 1 EURC |

Read from the chain on 30 December 2026. All three vaults: cash target 35%, exit floor 99%, timelock 24 hours, rebalance cooldown 60 seconds, loss limit 1%, profit unlock 6 hours, deposit limit 5,000,000 units. vUSDC and vEUR set no queues, so every venue is eligible.

- **Routers:** vXLM `CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3`, vUSDC `CAXIWTB5HO66ECSXEYCJX4VM7ELJEWTIULR23I7MMDDR3FCWQMEOFFY2`, vEUR `CC4ESP5TO3GQG2TGBZ7NKYKU7UBXC3ZYZIRE3ZQJVPRSJBNFBQURC2PT`. Adapter addresses are in [MEMORY.md](MEMORY.md).
- **Zapper:** `CBNGQQMKT4TV76SXFQHWBNXKPDGLBT5GVOT72RSPDMY2MCA27T7OBHB7`
- **Stellar Testnet RPC:** `https://soroban-testnet.stellar.org`
- **Stellar Mainnet RPC:** `https://mainnet.sorobanrpc.com`
- **Testnet USDC used by vUSDC (issued by Blend):** `CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU`
- **Circle testnet USDC (x402 payments only):** `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`
- **Mainnet USDC SAC:** `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75`
