//! Queued redemptions.

use crate::constants::SCALE;
use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::{RedeemCancelled, RedeemFulfilled, RedeemRequested};
use crate::keys::DataKey;
use soroban_sdk::{contractimpl, token, Address, Env};

#[contractimpl]
impl VaneRouter {
    /// Queues shares into the asynchronous redemption queue (remains open even when paused).
    pub fn request_redeem(env: Env, user: Address, shares: i128) -> Result<i128, RouterError> {
        user.require_auth();
        if shares <= 0 {
            return Err(RouterError::InvalidAmount);
        }

        let user_shares = Self::get_shares(&env, &user);
        if shares > user_shares {
            return Err(RouterError::InsufficientShares);
        }

        let prev_pending = Self::get_pending_redeem(&env, &user);
        let next_pending = prev_pending
            .checked_add(shares)
            .ok_or(RouterError::Overflow)?;

        Self::set_shares(&env, &user, user_shares - shares);
        Self::set_pending_redeem(&env, &user, next_pending);
        Self::bump_instance(&env);

        RedeemRequested { user, shares }.publish(&env);
        Ok(next_pending)
    }

    /// Allocator fulfills queued asynchronous redemption after unwinding underlying adapters.
    pub fn fulfill_redeem(env: Env, user: Address) -> Result<i128, RouterError> {
        Self::fulfill_redeem_core(&env, user, 1)
    }

    /// Allocator fulfills queued asynchronous redemption with explicit `min_assets_out` slippage guard.
    pub fn fulfill_redeem_min(
        env: Env,
        user: Address,
        min_assets_out: i128,
    ) -> Result<i128, RouterError> {
        if min_assets_out < 0 {
            return Err(RouterError::InvalidAmount);
        }
        Self::fulfill_redeem_core(&env, user, min_assets_out)
    }

    pub(crate) fn fulfill_redeem_core(
        env: &Env,
        user: Address,
        min_assets_out: i128,
    ) -> Result<i128, RouterError> {
        let roles = Self::roles(env)?;
        roles.allocator.require_auth();

        Self::run_nonreentrant(env, || {
            let pending_shares = Self::get_pending_redeem(env, &user);
            if pending_shares <= 0 {
                return Err(RouterError::NoPendingRedeem);
            }

            let (_, _, _, raw_total_assets, _, _) = Self::internal_harvest(env)?;

            let total_shares: i128 = env
                .storage()
                .instance()
                .get(&DataKey::TotalShares)
                .unwrap_or(0);
            let is_full_vault_exit = pending_shares == total_shares && total_shares > 0;
            let (assets_out, curator_fee, protocol_fee) = if is_full_vault_exit {
                Self::compute_full_exit_fee_split(env, raw_total_assets, total_shares)?
            } else {
                let locked_now = Self::current_locked_profit(env);
                let total_assets = if locked_now >= raw_total_assets {
                    0
                } else {
                    raw_total_assets - locked_now
                };
                (
                    Self::assets_for(pending_shares, total_assets, total_shares)?,
                    0,
                    0,
                )
            };
            let total_payout = assets_out
                .checked_add(curator_fee)
                .ok_or(RouterError::Overflow)?
                .checked_add(protocol_fee)
                .ok_or(RouterError::Overflow)?;
            if assets_out <= 0 {
                return Err(RouterError::InvalidAmount);
            }
            if assets_out < min_assets_out {
                return Err(RouterError::SlippageExceeded);
            }

            let next_total_shares = total_shares
                .checked_sub(pending_shares)
                .ok_or(RouterError::Overflow)?;
            let total_user_shares_before = Self::get_shares(env, &user)
                .checked_add(pending_shares)
                .ok_or(RouterError::Overflow)?;
            Self::reduce_cost_basis_proportional(
                env,
                &user,
                pending_shares,
                total_user_shares_before,
            )?;
            Self::set_pending_redeem(env, &user, 0);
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

            Self::pull_from_venues(env, total_payout)?;

            Self::sub_tracked_idle(env, total_payout)?;
            Self::adjust_last_accounted(env, -total_payout)?;
            let asset = Self::asset(env)?;
            let token_client = token::Client::new(env, &asset);
            token_client.transfer(&env.current_contract_address(), &user, &assets_out);
            if curator_fee > 0 || protocol_fee > 0 {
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
            Self::bump_instance(env);

            RedeemFulfilled {
                user,
                shares: pending_shares,
                assets: assets_out,
            }
            .publish(env);
            Ok(assets_out)
        })
    }

    pub fn pending_redeem_of(env: Env, user: Address) -> i128 {
        Self::get_pending_redeem(&env, &user)
    }

    // --- Cancel Async Redeem ---

    pub fn cancel_redeem(env: Env, user: Address) -> Result<i128, RouterError> {
        user.require_auth();
        let pending = Self::get_pending_redeem(&env, &user);
        if pending <= 0 {
            return Err(RouterError::NoPendingRedeem);
        }
        let prev_shares = Self::get_shares(&env, &user);
        let next_shares = prev_shares
            .checked_add(pending)
            .ok_or(RouterError::Overflow)?;
        Self::set_pending_redeem(&env, &user, 0);
        Self::set_shares(&env, &user, next_shares);
        Self::bump_instance(&env);

        RedeemCancelled {
            user,
            shares: pending,
        }
        .publish(&env);
        Ok(pending)
    }
}
