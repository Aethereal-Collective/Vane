//! Yield accrual and the performance fee.

use crate::constants::{BPS_DENOM, CURATOR_FEE_SPLIT_BPS, SCALE, SECONDS_PER_YEAR, VIRTUAL_OFFSET};
use crate::contract::VaneRouter;
use crate::errors::RouterError;
use crate::events::Harvested;
use crate::interfaces::YieldAdapterClient;
use crate::keys::DataKey;
use crate::types::AdapterStatus;
use soroban_sdk::Env;

impl VaneRouter {
    pub(crate) fn internal_harvest(
        env: &Env,
    ) -> Result<(i128, i128, i128, i128, [(u32, i128, u32, u32); 12], usize), RouterError> {
        let list = Self::adapters(env);
        let mut reported_yield: i128 = 0;
        let mut adapter_total: i128 = 0;
        let mut cached: [(u32, i128, u32, u32); 12] = [(0, 0, 0, 0); 12];
        let mut cached_len: usize = 0;

        for i in 0..list.len() {
            let cfg = list.get(i).unwrap();
            if cfg.status == AdapterStatus::Active || cfg.status == AdapterStatus::WindDown {
                let client = YieldAdapterClient::new(env, &cfg.adapter);
                let gain = client.accrue_yield();
                if gain > 0 {
                    reported_yield = reported_yield
                        .checked_add(gain)
                        .ok_or(RouterError::Overflow)?;
                }
                let m = client.metrics();
                let bal = m.real_assets;
                adapter_total = adapter_total
                    .checked_add(bal)
                    .ok_or(RouterError::Overflow)?;
                if cached_len < 12 {
                    cached[cached_len] = (i, bal, m.apy_bps, m.utilization_bps);
                    cached_len += 1;
                }
            }
        }

        let raw_total_assets = Self::idle_balance(env)?
            .checked_add(adapter_total)
            .ok_or(RouterError::Overflow)?;
        Self::anchor_first_total_assets(env, raw_total_assets);
        let last_accounted: i128 = env
            .storage()
            .instance()
            .get(&DataKey::LastAccountedTotalAssets)
            .unwrap_or(0);
        let nav_delta = if raw_total_assets > last_accounted {
            raw_total_assets - last_accounted
        } else {
            0
        };
        let _ = reported_yield;
        let realized_total = nav_delta;
        Self::settle_loss(env, raw_total_assets);
        Self::set_last_accounted(env, raw_total_assets);

        // Morpho Vault V2 maxRate: cap yield velocity per second when enabled
        let max_rate_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::MaxRateBps)
            .unwrap_or(0);
        let now_ts = env.ledger().timestamp();
        let mut rate_excess: i128 = 0;
        let mut rate_dur: u64 = 0;
        if max_rate_bps > 0 && last_accounted > 0 && realized_total > 0 {
            let last_ts: u64 = env
                .storage()
                .instance()
                .get(&DataKey::LastRateAccrualTs)
                .unwrap_or(now_ts);
            let elapsed = now_ts.saturating_sub(last_ts);
            let max_allowed_gain = last_accounted
                .checked_mul(max_rate_bps as i128)
                .ok_or(RouterError::Overflow)?
                .checked_mul(elapsed as i128)
                .ok_or(RouterError::Overflow)?
                / (BPS_DENOM * SECONDS_PER_YEAR);
            if realized_total > max_allowed_gain {
                rate_excess = realized_total - max_allowed_gain;
                let denom = last_accounted
                    .checked_mul(max_rate_bps as i128)
                    .ok_or(RouterError::Overflow)?;
                let needed_secs = if denom > 0 {
                    (rate_excess
                        .checked_mul(BPS_DENOM * SECONDS_PER_YEAR)
                        .ok_or(RouterError::Overflow)?
                        / denom) as u64
                } else {
                    3_600
                };
                rate_dur = needed_secs.clamp(3_600, 30 * 86_400);
            }
        }
        if realized_total > 0 || !env.storage().instance().has(&DataKey::LastRateAccrualTs) {
            env.storage()
                .instance()
                .set(&DataKey::LastRateAccrualTs, &now_ts);
        }

        let period: u64 = env
            .storage()
            .instance()
            .get(&DataKey::ProfitUnlockPeriod)
            .unwrap_or(0);
        if period > 0 {
            let remaining_locked = Self::current_locked_profit(env);
            if realized_total > 0 {
                let now = now_ts;
                let cur_end: u64 = env
                    .storage()
                    .instance()
                    .get(&DataKey::ProfitUnlockEndTs)
                    .unwrap_or(0);
                let rem_time = if remaining_locked > 0 && cur_end > now {
                    cur_end - now
                } else {
                    0
                };
                let next_locked = remaining_locked
                    .checked_add(realized_total)
                    .ok_or(RouterError::Overflow)?;
                let weighted_num = remaining_locked
                    .checked_mul(rem_time as i128)
                    .ok_or(RouterError::Overflow)?
                    .checked_add(
                        realized_total
                            .checked_mul(period as i128)
                            .ok_or(RouterError::Overflow)?,
                    )
                    .ok_or(RouterError::Overflow)?;
                let mut weighted_dur = (weighted_num / next_locked) as u64;
                if weighted_dur == 0 {
                    weighted_dur = 1;
                }
                if weighted_dur > period {
                    weighted_dur = period;
                }
                if rate_dur > weighted_dur {
                    weighted_dur = rate_dur;
                }
                env.storage()
                    .instance()
                    .set(&DataKey::LockedProfit, &next_locked);
                env.storage()
                    .instance()
                    .set(&DataKey::LastProfitReportTs, &now);
                env.storage().instance().set(
                    &DataKey::ProfitUnlockEndTs,
                    &now.saturating_add(weighted_dur),
                );
            } else if remaining_locked == 0 {
                env.storage().instance().set(&DataKey::LockedProfit, &0i128);
                env.storage()
                    .instance()
                    .set(&DataKey::ProfitUnlockEndTs, &0u64);
            }
        } else if rate_excess > 0 {
            let remaining_locked = Self::current_locked_profit(env);
            let next_locked = remaining_locked
                .checked_add(rate_excess)
                .ok_or(RouterError::Overflow)?;
            env.storage()
                .instance()
                .set(&DataKey::LockedProfit, &next_locked);
            env.storage()
                .instance()
                .set(&DataKey::LastProfitReportTs, &now_ts);
            let cur_end: u64 = env
                .storage()
                .instance()
                .get(&DataKey::ProfitUnlockEndTs)
                .unwrap_or(0);
            let target_end = cur_end.max(now_ts.saturating_add(rate_dur));
            env.storage()
                .instance()
                .set(&DataKey::ProfitUnlockEndTs, &target_end);
        }

        let mut total_shares: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalShares)
            .unwrap_or(0);
        if total_shares == 0 && raw_total_assets > VIRTUAL_OFFSET {
            // Money that turns up after everyone left, such as a recovered venue, belongs to the treasury to
            // return to them. Without this the next depositor would own it.
            let treasury = Self::roles(env)?.protocol_treasury;
            Self::set_shares(env, &treasury, raw_total_assets);
            total_shares = raw_total_assets;
            let s = env.storage().instance();
            s.set(&DataKey::TotalShares, &total_shares);
            s.set(&DataKey::LockedProfit, &0i128);
            s.set(&DataKey::ProfitUnlockEndTs, &0u64);
            s.set(&DataKey::HighWaterMark, &SCALE);
            s.set(&DataKey::AnchorSharePrice, &SCALE);
        }
        let locked_now = Self::current_locked_profit(env);
        let total_assets = if locked_now >= raw_total_assets {
            0
        } else {
            raw_total_assets - locked_now
        };
        let current_price = Self::compute_share_price(total_assets, total_shares)?;
        let hwm: i128 = env
            .storage()
            .instance()
            .get(&DataKey::HighWaterMark)
            .unwrap_or(SCALE);
        let fee_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::PerformanceFeeBps)
            .unwrap_or(1_000);

        let mut fee_curator: i128 = 0;
        let mut fee_treasury: i128 = 0;

        if total_shares == 0 && current_price > hwm {
            // Assets left in an empty vault are not a gain of the next depositor, who must not pay a fee on them.
            env.storage()
                .instance()
                .set(&DataKey::HighWaterMark, &current_price);
        }
        if current_price > hwm && total_shares > 0 && fee_bps == 0 {
            // Gains earned at a zero fee stay fee-free if a fee is introduced later.
            env.storage()
                .instance()
                .set(&DataKey::HighWaterMark, &current_price);
        }
        if current_price > hwm && total_shares > 0 && fee_bps > 0 {
            let gain_per_share = current_price - hwm;
            let total_gain_assets = gain_per_share
                .checked_mul(total_shares)
                .ok_or(RouterError::Overflow)?
                / SCALE;
            let fee_assets = total_gain_assets
                .checked_mul(fee_bps as i128)
                .ok_or(RouterError::Overflow)?
                / BPS_DENOM;

            if fee_assets > 0 && total_assets > fee_assets {
                let fee_shares =
                    Self::shares_for(fee_assets, total_assets - fee_assets, total_shares)?;
                if fee_shares > 0 {
                    fee_curator = fee_shares
                        .checked_mul(CURATOR_FEE_SPLIT_BPS)
                        .ok_or(RouterError::Overflow)?
                        / BPS_DENOM;
                    fee_treasury = fee_shares - fee_curator;

                    let roles = Self::roles(env)?;
                    if fee_curator > 0 {
                        let cur_bal = Self::get_shares(env, &roles.fee_receiver);
                        Self::set_shares(env, &roles.fee_receiver, cur_bal + fee_curator);
                    }
                    if fee_treasury > 0 {
                        let tre_bal = Self::get_shares(env, &roles.protocol_treasury);
                        Self::set_shares(env, &roles.protocol_treasury, tre_bal + fee_treasury);
                    }
                    let new_total_shares = total_shares
                        .checked_add(fee_shares)
                        .ok_or(RouterError::Overflow)?;
                    env.storage()
                        .instance()
                        .set(&DataKey::TotalShares, &new_total_shares);

                    let prev_minted: i128 = env
                        .storage()
                        .instance()
                        .get(&DataKey::TotalFeesMinted)
                        .unwrap_or(0);
                    env.storage()
                        .instance()
                        .set(&DataKey::TotalFeesMinted, &(prev_minted + fee_shares));

                    let post_fee_price = Self::compute_share_price(total_assets, new_total_shares)?;
                    if post_fee_price > hwm {
                        env.storage()
                            .instance()
                            .set(&DataKey::HighWaterMark, &post_fee_price);
                    }
                }
            }
        }

        let final_shares: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalShares)
            .unwrap_or(0);
        let final_price = Self::compute_share_price(total_assets, final_shares)?;
        Harvested {
            realized_yield: realized_total,
            new_share_price: final_price,
            fee_shares_curator: fee_curator,
            fee_shares_treasury: fee_treasury,
        }
        .publish(env);

        Ok((
            realized_total,
            fee_curator,
            fee_treasury,
            raw_total_assets,
            cached,
            cached_len,
        ))
    }
}
