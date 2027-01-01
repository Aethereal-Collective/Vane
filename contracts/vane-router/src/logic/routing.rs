//! Venue caps, the exit rehearsal and automatic funding.

use crate::constants::{BPS_DENOM, EXIT_RETRY_SECS, MIN_ROUTE_AMOUNT, REHEARSAL_BPS_BITS};
use crate::contract::VaneRouter;
use crate::errors::RouterError;
use crate::events::ExitRefused;
use crate::interfaces::YieldAdapterClient;
use crate::keys::DataKey;
use crate::types::{AdapterConfig, AdapterStatus, CachedVenue};
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    vec,
    xdr::ScErrorType,
    Address, Env, IntoVal, Symbol, Vec,
};

impl VaneRouter {
    /// Computes max deployable capacity for an adapter under both relative and absolute caps.
    pub(crate) fn dynamic_effective_cap(
        cfg: &AdapterConfig,
        util_bps: u32,
        total_assets: i128,
    ) -> Result<i128, RouterError> {
        if cfg.status != AdapterStatus::Active
            || cfg.max_allocation_bps == 0
            || cfg.max_absolute_cap <= 0
            || util_bps > cfg.max_util_bps
        {
            return Ok(0);
        }
        let rel_cap = total_assets
            .checked_mul(cfg.max_allocation_bps as i128)
            .ok_or(RouterError::Overflow)?
            / BPS_DENOM;
        let hard_cap = if rel_cap < cfg.max_absolute_cap {
            rel_cap
        } else {
            cfg.max_absolute_cap
        };
        let kink_bps = (cfg.max_util_bps as u64 * 75) / 100;
        let taper_bps: i128 = if (util_bps as u64) <= kink_bps {
            BPS_DENOM
        } else {
            let span = (cfg.max_util_bps as u64).saturating_sub(kink_bps).max(1);
            let headroom = (cfg.max_util_bps as u64).saturating_sub(util_bps as u64);
            2_000 + ((8_000 * headroom) / span) as i128
        };
        Ok(hard_cap
            .checked_mul(taper_bps)
            .ok_or(RouterError::Overflow)?
            / BPS_DENOM)
    }

    pub(crate) fn adapter_remaining_capacity(
        env: &Env,
        cfg: &AdapterConfig,
        total_assets: i128,
    ) -> Result<i128, RouterError> {
        let client = YieldAdapterClient::new(env, &cfg.adapter);
        let m = client.metrics();
        let effective_cap = Self::dynamic_effective_cap(cfg, m.utilization_bps, total_assets)?;
        if effective_cap <= m.real_assets {
            Ok(0)
        } else {
            Ok(effective_cap - m.real_assets)
        }
    }

    /// Risk-adjusted score: favors higher APY while penalizing elevated risk tiers.
    /// Tier 1 (Low): 100% APY weight; Tier 2 (Moderate): 85%; Tier 3 (Elevated): 70%.
    pub(crate) fn risk_adjusted_score(apy_bps: u32, risk_tier: u32) -> i128 {
        let weight = match risk_tier {
            1 => 100,
            2 => 85,
            _ => 70,
        };
        (apy_bps as i128) * weight
    }

    /// Deposits `amount` into the venue, withdraws the vault's whole position, measures what came back,
    /// then rolls everything back. Returns recovered / claimed in bps; any failure to exit counts as 0.
    pub(crate) fn rehearse_exit(
        env: &Env,
        adapter: &Address,
        amount: i128,
    ) -> Result<u32, RouterError> {
        if amount > 0 {
            Self::authorize_token_transfer(env, &Self::asset(env)?, adapter, amount);
        }
        // An error raised inside the venue can surface with its own code. The one-time salt tells the
        // adapter's measurement apart from a code the venue made up.
        let salt = env.prng().gen_range::<u64>(1..=0x1_FFFF) as u32;
        Ok(
            match YieldAdapterClient::new(env, adapter).try_rehearse_exit(&amount, &salt) {
                Err(Ok(e))
                    if e.is_type(ScErrorType::Contract)
                        && e.get_code() >> REHEARSAL_BPS_BITS == salt =>
                {
                    let bps = e.get_code() & ((1 << REHEARSAL_BPS_BITS) - 1);
                    if bps <= BPS_DENOM as u32 {
                        bps
                    } else {
                        0
                    }
                }
                _ => 0,
            },
        )
    }

    /// True when the venue may receive `amount`: the guard is off, or the rehearsed exit clears the floor.
    pub(crate) fn exit_is_proven(
        env: &Env,
        adapter: &Address,
        amount: i128,
    ) -> Result<bool, RouterError> {
        let required_bps = Self::min_exit_bps(env.clone());
        if required_bps == 0 {
            return Ok(true);
        }
        let recovered_bps = Self::rehearse_exit(env, adapter, amount)?;
        if recovered_bps >= required_bps {
            return Ok(true);
        }
        env.storage().temporary().set(
            &DataKey::ExitRefusedAt(adapter.clone()),
            &env.ledger().timestamp(),
        );
        ExitRefused {
            adapter: adapter.clone(),
            amount,
            recovered_bps,
            required_bps,
        }
        .publish(env);
        Ok(false)
    }

    pub(crate) fn exit_recently_refused(env: &Env, adapter: &Address) -> bool {
        let at: Option<u64> = env
            .storage()
            .temporary()
            .get(&DataKey::ExitRefusedAt(adapter.clone()));
        at.is_some_and(|t| env.ledger().timestamp() < t + EXIT_RETRY_SECS)
    }

    /// Values only the venues that still answer. Errors unless at least one venue is unreadable, so this
    /// path cannot be used to skip a normal harvest and its fee.
    pub(crate) fn degraded_total_assets(env: &Env) -> Result<i128, RouterError> {
        let mut total = Self::idle_balance(env)?;
        let mut degraded = false;
        for cfg in Self::adapters(env).iter() {
            if cfg.status != AdapterStatus::Active && cfg.status != AdapterStatus::WindDown {
                continue;
            }
            let client = YieldAdapterClient::new(env, &cfg.adapter);
            let accrued = matches!(client.try_accrue_yield(), Ok(Ok(_)));
            match client.try_metrics() {
                Ok(Ok(m)) if accrued => {
                    total = total
                        .checked_add(m.real_assets)
                        .ok_or(RouterError::Overflow)?;
                }
                _ => degraded = true,
            }
        }
        if !degraded {
            return Err(RouterError::VaultNotDegraded);
        }
        Ok(total)
    }

    pub(crate) fn authorize_token_transfer(env: &Env, asset: &Address, to: &Address, amount: i128) {
        let from = env.current_contract_address();
        env.authorize_as_current_contract(vec![
            env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: asset.clone(),
                    fn_name: Symbol::new(env, "transfer"),
                    args: (from, to.clone(), amount).into_val(env),
                },
                sub_invocations: vec![env],
            }),
        ]);
    }

    /// Routes idle liquidity above `idle_buffer_bps` into eligible active adapters ordered by risk-adjusted score.
    /// Uses pre-fetched metrics from `internal_harvest` and bounds hops to `max_hops` for Mainnet CPU budget safety.
    pub(crate) fn auto_route_idle(
        env: &Env,
        total_assets: i128,
        cached: &[CachedVenue; 12],
        cached_len: usize,
        max_hops: u32,
        only: Option<(Address, i128)>,
    ) -> Result<u32, RouterError> {
        // Rehearsing several venues does not fit one transaction. With the exit guard on, each call funds the
        // one venue that can take the most, so later deposits fill the others (score breaks ties).
        // A supply queue limits this to the venues in it: the curator leaves out any venue whose rehearsal
        // is too heavy to run inside a deposit. Those are funded through `route_to`.
        let pick_one = only.is_none() && Self::min_exit_bps(env.clone()) > 0;
        let mut best_room: i128 = 0;
        let idle = Self::idle_balance(env)?;
        let buffer_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::IdleBufferBps)
            .unwrap_or(1_000);
        let target_buffer = total_assets
            .checked_mul(buffer_bps as i128)
            .ok_or(RouterError::Overflow)?
            / BPS_DENOM;

        if idle <= target_buffer || max_hops == 0 {
            return Ok(0);
        }
        let anchored = Self::anchor_first_total_assets(env, total_assets);
        let cap_basis = if anchored > 0 && anchored < total_assets {
            anchored
        } else {
            total_assets
        };
        let mut to_deploy = idle - target_buffer;
        if let Some((_, max_amount)) = &only {
            to_deploy = to_deploy.min(*max_amount);
        }
        if to_deploy < MIN_ROUTE_AMOUNT {
            return Ok(0);
        }
        let list = Self::adapters(env);
        let mut routed_count: u32 = 0;

        // Compute remaining dynamic capacity and risk+headroom weight in-memory (0 extra metrics() calls)
        let mut cached_mut = *cached;
        // (list_idx, cached_pos, remaining_adapter_cap, score_or_weight)
        let mut candidates: [(u32, usize, i128, i128); 12] = [(0, 0, 0, -1); 12];
        let mut cand_len: usize = 0;
        let supply_queue: Vec<Address> = env
            .storage()
            .instance()
            .get(&DataKey::SupplyQueue)
            .unwrap_or_else(|| Vec::new(env));
        let sq_len = supply_queue.len();
        for pos in 0..cached_len {
            let (idx, real_assets, apy_bps, util_bps) = cached_mut[pos];
            let cfg = list.get(idx).unwrap();
            // WindDown venues are listed only so their balance counts towards the group cap.
            if cfg.status != AdapterStatus::Active
                || matches!(&only, Some((adapter, _)) if *adapter != cfg.adapter)
            {
                continue;
            }
            let effective_cap = Self::dynamic_effective_cap(&cfg, util_bps, cap_basis)?;
            if effective_cap <= real_assets {
                continue;
            }
            let adapter_cap = effective_cap - real_assets;
            let group_cap = Self::group_remaining_capacity_from_cached(
                env,
                &cfg.adapter,
                cap_basis,
                &list,
                &cached_mut,
                cached_len,
            )?;
            let cap = if adapter_cap < group_cap {
                adapter_cap
            } else {
                group_cap
            };
            if cap < MIN_ROUTE_AMOUNT {
                continue;
            }
            let base_score = Self::risk_adjusted_score(apy_bps, cfg.risk_tier);
            let headroom = (BPS_DENOM - util_bps as i128).max(1);
            let mut score = (base_score * headroom) / BPS_DENOM;
            if score <= 0 {
                score = 1;
            }
            if sq_len > 0 {
                if pick_one && !supply_queue.contains(&cfg.adapter) {
                    continue;
                }
                for r in 0..sq_len {
                    if supply_queue.get(r).unwrap() == cfg.adapter {
                        score = ((sq_len - r) as i128) * 1_000_000_000i128 + base_score;
                        break;
                    }
                }
            }
            if pick_one {
                let room = cap.min(to_deploy);
                if (room, score) <= (best_room, candidates[0].3)
                    || Self::exit_recently_refused(env, &cfg.adapter)
                {
                    continue;
                }
                best_room = room;
                cand_len = 0;
            }
            candidates[cand_len] = (idx, pos, adapter_cap, score);
            cand_len += 1;
        }

        let asset = Self::asset(env)?;
        let mut cur_bal = Self::raw_token_balance(env)?;
        if sq_len > 0 {
            let mut used: [bool; 12] = [false; 12];
            while to_deploy >= MIN_ROUTE_AMOUNT && routed_count < max_hops {
                let mut best_pos: Option<usize> = None;
                let mut best_score: i128 = -1;
                for pos in 0..cand_len {
                    if !used[pos] && candidates[pos].3 > best_score {
                        best_score = candidates[pos].3;
                        best_pos = Some(pos);
                    }
                }
                let Some(pos) = best_pos else {
                    break;
                };
                used[pos] = true;
                let (idx, c_pos, best_cap, _) = candidates[pos];
                let cfg = list.get(idx).unwrap();
                let group_cap = Self::group_remaining_capacity_from_cached(
                    env,
                    &cfg.adapter,
                    cap_basis,
                    &list,
                    &cached_mut,
                    cached_len,
                )?;
                let cap = best_cap.min(group_cap);
                let deploy_now = to_deploy.min(cap);
                if deploy_now >= MIN_ROUTE_AMOUNT {
                    if !Self::exit_is_proven(env, &cfg.adapter, deploy_now)? {
                        continue;
                    }
                    Self::authorize_token_transfer(env, &asset, &cfg.adapter, deploy_now);
                    let client = YieldAdapterClient::new(env, &cfg.adapter);
                    if !matches!(client.try_deposit(&deploy_now), Ok(Ok(_))) {
                        continue;
                    }
                    let bal_after = Self::raw_token_balance(env)?;
                    let spent = cur_bal
                        .checked_sub(bal_after)
                        .ok_or(RouterError::Overflow)?;
                    cur_bal = bal_after;
                    Self::sub_tracked_idle(env, spent)?;
                    cached_mut[c_pos].1 += deploy_now;
                    to_deploy -= deploy_now;
                    routed_count += 1;
                }
            }
        } else {
            // Dynamic proportional water-filling across all eligible active venues (in-memory plan -> 1 CPI/venue)
            // Sort candidates descending by weight so highest-conviction venues are prioritized within max_hops
            for i in 0..cand_len {
                for j in (i + 1)..cand_len {
                    if candidates[j].3 > candidates[i].3 {
                        candidates.swap(i, j);
                    }
                }
            }
            let active_len = cand_len.min(max_hops as usize);
            let mut planned: [i128; 12] = [0; 12];
            for _pass in 0..3 {
                if to_deploy <= 0 {
                    break;
                }
                let mut sum_weights: i128 = 0;
                for &(_, _, rem_adapter_cap, weight) in candidates.iter().take(active_len) {
                    if rem_adapter_cap > 0 {
                        sum_weights = sum_weights
                            .checked_add(weight)
                            .ok_or(RouterError::Overflow)?;
                    }
                }
                if sum_weights <= 0 {
                    break;
                }
                let pass_budget = to_deploy;
                let mut planned_this_pass: i128 = 0;
                for pos in 0..active_len {
                    if to_deploy <= 0 {
                        break;
                    }
                    let (idx, c_pos, rem_adapter_cap, weight) = candidates[pos];
                    if rem_adapter_cap <= 0 || weight <= 0 {
                        continue;
                    }
                    let cfg = list.get(idx).unwrap();
                    let group_cap = Self::group_remaining_capacity_from_cached(
                        env,
                        &cfg.adapter,
                        cap_basis,
                        &list,
                        &cached_mut,
                        cached_len,
                    )?;
                    let max_here = rem_adapter_cap.min(group_cap).min(to_deploy);
                    if max_here <= 0 {
                        candidates[pos].2 = 0;
                        continue;
                    }
                    let mut share = (pass_budget * weight) / sum_weights;
                    if share <= 0 {
                        share = max_here;
                    }
                    let add = share.min(max_here);
                    if add > 0 {
                        planned[pos] += add;
                        candidates[pos].2 = rem_adapter_cap - add;
                        cached_mut[c_pos].1 += add;
                        to_deploy -= add;
                        planned_this_pass += add;
                    }
                }
                if planned_this_pass == 0 {
                    break;
                }
            }
            for pos in 0..active_len {
                let deploy_now = planned[pos];
                if deploy_now >= MIN_ROUTE_AMOUNT {
                    let cfg = list.get(candidates[pos].0).unwrap();
                    if !Self::exit_is_proven(env, &cfg.adapter, deploy_now)? {
                        continue;
                    }
                    Self::authorize_token_transfer(env, &asset, &cfg.adapter, deploy_now);
                    let client = YieldAdapterClient::new(env, &cfg.adapter);
                    if !matches!(client.try_deposit(&deploy_now), Ok(Ok(_))) {
                        continue;
                    }
                    let bal_after = Self::raw_token_balance(env)?;
                    let spent = cur_bal
                        .checked_sub(bal_after)
                        .ok_or(RouterError::Overflow)?;
                    cur_bal = bal_after;
                    Self::sub_tracked_idle(env, spent)?;
                    routed_count += 1;
                }
            }
        }
        Ok(routed_count)
    }
}
