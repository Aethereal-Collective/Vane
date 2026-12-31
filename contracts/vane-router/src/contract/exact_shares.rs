//! Minting, withdrawing and burning exact amounts.

use crate::constants::{MAX_AUTO_ROUTE_HOPS, SCALE};
use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::{Burned, Deposited, Withdrawn};
use crate::keys::DataKey;
use soroban_sdk::{contractimpl, token, Address, Env};

#[contractimpl]
impl VaneRouter {
    /// ERC-4626 exact-shares mint with `max_assets_in` slippage guard.
    pub fn mint(
        env: Env,
        user: Address,
        shares: i128,
        max_assets_in: i128,
    ) -> Result<i128, RouterError> {
        if Self::is_paused(&env) {
            return Err(RouterError::Paused);
        }
        Self::assert_oracle_healthy(&env)?;
        user.require_auth();
        if shares <= 0 || max_assets_in < 0 {
            return Err(RouterError::InvalidAmount);
        }

        Self::run_nonreentrant(&env, || {
            let (_, _, _, raw_total_before, cached, cached_len) = Self::internal_harvest(&env)?;
            let locked_now = Self::current_locked_profit(&env);
            let total_assets_before = if locked_now >= raw_total_before {
                0
            } else {
                raw_total_before - locked_now
            };
            let total_shares_before: i128 = env
                .storage()
                .instance()
                .get(&DataKey::TotalShares)
                .unwrap_or(0);
            Self::verify_price_within_anchor(&env, total_assets_before, total_shares_before)?;

            let assets_needed =
                Self::convert_to_assets_ceil(shares, total_assets_before, total_shares_before)?;
            if assets_needed <= 0 {
                return Err(RouterError::InvalidAmount);
            }
            if assets_needed > max_assets_in {
                return Err(RouterError::SlippageExceeded);
            }
            let dep_limit = Self::deposit_limit_val(&env);
            if dep_limit > 0 {
                let projected = raw_total_before
                    .checked_add(assets_needed)
                    .ok_or(RouterError::Overflow)?;
                if projected > dep_limit {
                    return Err(RouterError::DepositLimitExceeded);
                }
            }

            let asset = Self::asset(&env)?;
            let bal_before = Self::raw_token_balance(&env)?;
            let token_client = token::Client::new(&env, &asset);
            token_client.transfer(&user, &env.current_contract_address(), &assets_needed);
            let bal_after = Self::raw_token_balance(&env)?;
            let received = bal_after
                .checked_sub(bal_before)
                .ok_or(RouterError::Overflow)?;
            if received < assets_needed {
                return Err(RouterError::SlippageExceeded);
            }

            let new_total_shares = total_shares_before
                .checked_add(shares)
                .ok_or(RouterError::Overflow)?;
            env.storage()
                .instance()
                .set(&DataKey::TotalShares, &new_total_shares);
            let prev_user_shares = Self::get_shares(&env, &user);
            let next_user_shares = prev_user_shares
                .checked_add(shares)
                .ok_or(RouterError::Overflow)?;
            Self::set_shares(&env, &user, next_user_shares);

            Self::add_tracked_idle(&env, received)?;
            Self::adjust_last_accounted(&env, received)?;
            Self::add_cost_basis(&env, &user, received)?;

            let post_deposit_raw = raw_total_before
                .checked_add(received)
                .ok_or(RouterError::Overflow)?;
            let routed_count = Self::auto_route_idle(
                &env,
                post_deposit_raw,
                &cached,
                cached_len,
                MAX_AUTO_ROUTE_HOPS,
                None,
            )?;
            Self::bump_instance(&env);

            Deposited {
                user,
                assets: received,
                shares,
                routed_adapter_count: routed_count,
            }
            .publish(&env);
            Ok(received)
        })
    }

    /// ERC-4626 exact-assets withdrawal with `max_shares_in` slippage guard.
    pub fn withdraw_assets(
        env: Env,
        user: Address,
        assets: i128,
        max_shares_in: i128,
    ) -> Result<i128, RouterError> {
        user.require_auth();
        if assets <= 0 || max_shares_in <= 0 {
            return Err(RouterError::InvalidAmount);
        }

        Self::run_nonreentrant(&env, || {
            let (_, _, _, raw_total_assets, _, _) = Self::internal_harvest(&env)?;
            let locked_now = Self::current_locked_profit(&env);
            let total_assets = if locked_now >= raw_total_assets {
                0
            } else {
                raw_total_assets - locked_now
            };
            let total_shares: i128 = env
                .storage()
                .instance()
                .get(&DataKey::TotalShares)
                .unwrap_or(0);
            let shares_needed = Self::convert_to_shares_ceil(assets, total_assets, total_shares)?;
            if shares_needed <= 0 {
                return Err(RouterError::InvalidAmount);
            }
            if shares_needed > max_shares_in {
                return Err(RouterError::SlippageExceeded);
            }

            let user_shares = Self::get_shares(&env, &user);
            if shares_needed > user_shares {
                return Err(RouterError::InsufficientShares);
            }

            // The last holder also takes what is still locked, as in `withdraw`: nobody else is left to earn it.
            let (assets, curator_fee, protocol_fee) = if shares_needed == total_shares {
                Self::compute_full_exit_fee_split(&env, raw_total_assets, total_shares)?
            } else {
                (assets, 0, 0)
            };
            let total_payout = assets
                .checked_add(curator_fee)
                .and_then(|v| v.checked_add(protocol_fee))
                .ok_or(RouterError::Overflow)?;

            let pending_shares = Self::get_pending_redeem(&env, &user);
            let total_user_shares_before = user_shares
                .checked_add(pending_shares)
                .ok_or(RouterError::Overflow)?;
            Self::reduce_cost_basis_proportional(
                &env,
                &user,
                shares_needed,
                total_user_shares_before,
            )?;

            let next_user_shares = user_shares
                .checked_sub(shares_needed)
                .ok_or(RouterError::Overflow)?;
            let next_total_shares = total_shares
                .checked_sub(shares_needed)
                .ok_or(RouterError::Overflow)?;
            Self::set_shares(&env, &user, next_user_shares);
            env.storage()
                .instance()
                .set(&DataKey::TotalShares, &next_total_shares);

            if next_total_shares == 0 {
                env.storage().instance().set(&DataKey::LockedProfit, &0i128);
                env.storage()
                    .instance()
                    .set(&DataKey::ProfitUnlockEndTs, &0u64);
                env.storage()
                    .instance()
                    .set(&DataKey::HighWaterMark, &SCALE);
                env.storage()
                    .instance()
                    .set(&DataKey::AnchorSharePrice, &SCALE);
            }

            Self::pull_from_venues(&env, total_payout)?;

            Self::sub_tracked_idle(&env, total_payout)?;
            Self::adjust_last_accounted(&env, -total_payout)?;
            let asset = Self::asset(&env)?;
            let token_client = token::Client::new(&env, &asset);
            token_client.transfer(&env.current_contract_address(), &user, &assets);
            if curator_fee > 0 || protocol_fee > 0 {
                let roles = Self::roles(&env)?;
                if curator_fee > 0 {
                    token_client.transfer(
                        &env.current_contract_address(),
                        &roles.fee_receiver,
                        &curator_fee,
                    );
                }
                if protocol_fee > 0 {
                    token_client.transfer(
                        &env.current_contract_address(),
                        &roles.protocol_treasury,
                        &protocol_fee,
                    );
                }
            }
            Self::bump_instance(&env);

            Withdrawn {
                user,
                shares: shares_needed,
                assets,
            }
            .publish(&env);
            Ok(shares_needed)
        })
    }

    pub(crate) fn burn_shares_core(
        env: &Env,
        from: &Address,
        amount: i128,
    ) -> Result<(), RouterError> {
        if Self::is_paused(env) {
            return Err(RouterError::Paused);
        }
        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        // Charge the fee on past gains first: the burn raises the high-water mark below.
        Self::run_nonreentrant(env, || Self::internal_harvest(env).map(|_| ()))?;
        let user_shares = Self::get_shares(env, from);
        if amount > user_shares {
            return Err(RouterError::InsufficientShares);
        }
        let total_shares: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalShares)
            .unwrap_or(0);
        let raw_total_assets = Self::compute_total_assets(env)?;
        let locked_now = Self::current_locked_profit(env);
        let effective_total_assets = raw_total_assets.saturating_sub(locked_now);
        let next_total_shares = total_shares
            .checked_sub(amount)
            .ok_or(RouterError::Overflow)?;
        if next_total_shares == 0 && raw_total_assets > 0 {
            return Err(RouterError::InvalidAmount);
        }
        if next_total_shares > 0 {
            Self::verify_price_within_anchor(env, effective_total_assets, next_total_shares)?;
            let new_price = Self::compute_share_price(effective_total_assets, next_total_shares)?;
            let hwm: i128 = env
                .storage()
                .instance()
                .get(&DataKey::HighWaterMark)
                .unwrap_or(SCALE);
            if new_price > hwm {
                env.storage()
                    .instance()
                    .set(&DataKey::HighWaterMark, &new_price);
            }
        }
        let pending_shares = Self::get_pending_redeem(env, from);
        let total_user_shares_before = user_shares
            .checked_add(pending_shares)
            .ok_or(RouterError::Overflow)?;
        Self::reduce_cost_basis_proportional(env, from, amount, total_user_shares_before)?;

        let next_user_shares = user_shares
            .checked_sub(amount)
            .ok_or(RouterError::Overflow)?;
        Self::set_shares(env, from, next_user_shares);
        env.storage()
            .instance()
            .set(&DataKey::TotalShares, &next_total_shares);

        if next_total_shares == 0 {
            env.storage().instance().set(&DataKey::LockedProfit, &0i128);
            env.storage()
                .instance()
                .set(&DataKey::ProfitUnlockEndTs, &0u64);
            env.storage()
                .instance()
                .set(&DataKey::HighWaterMark, &SCALE);
            env.storage()
                .instance()
                .set(&DataKey::AnchorSharePrice, &SCALE);
        }
        Self::bump_instance(env);
        Burned {
            from: from.clone(),
            amount,
        }
        .publish(env);
        Ok(())
    }

    pub fn burn(env: Env, from: Address, amount: i128) -> Result<(), RouterError> {
        from.require_auth();
        Self::burn_shares_core(&env, &from, amount)
    }

    pub fn burn_from(
        env: Env,
        spender: Address,
        from: Address,
        amount: i128,
    ) -> Result<(), RouterError> {
        spender.require_auth();
        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let entry = Self::get_allowance_entry(&env, &from, &spender);
        if amount > entry.amount {
            return Err(RouterError::InsufficientAllowance);
        }
        let next_allowance = entry.amount - amount;
        Self::set_allowance_entry(
            &env,
            &from,
            &spender,
            next_allowance,
            entry.expiration_ledger,
        );
        Self::burn_shares_core(&env, &from, amount)
    }
}
