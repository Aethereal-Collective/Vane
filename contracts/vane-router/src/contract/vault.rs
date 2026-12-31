//! Deposits and withdrawals.

use crate::constants::{BPS_DENOM, CURATOR_FEE_SPLIT_BPS, MAX_AUTO_ROUTE_HOPS, SCALE};
use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::{Deposited, MuxedDeposited, PartnerDeposit, PartnerWithdraw, Withdrawn};
use crate::keys::DataKey;
use soroban_sdk::{contractimpl, token, Address, Env, MuxedAddress};

#[contractimpl]
impl VaneRouter {
    /// Depositor supplies underlying SEP-41 asset, receives proportional shares, and triggers risk-capped auto-routing.
    pub fn deposit(env: Env, user: Address, amount: i128) -> Result<i128, RouterError> {
        Self::deposit_core(&env, user, amount, 1)
    }

    /// Partner Gateway deposit with explicit slippage guard (`min_shares_out`) and on-chain `partner_id` volume attribution.
    pub fn deposit_with_partner(
        env: Env,
        user: Address,
        amount: i128,
        min_shares_out: i128,
        partner_id: u32,
    ) -> Result<i128, RouterError> {
        if min_shares_out < 0 {
            return Err(RouterError::InvalidAmount);
        }
        let shares = Self::deposit_core(&env, user.clone(), amount, min_shares_out)?;
        if partner_id > 0 {
            let key = DataKey::PartnerVolume(partner_id);
            let prev: i128 = env.storage().persistent().get(&key).unwrap_or(0);
            let next = prev.checked_add(amount).ok_or(RouterError::Overflow)?;
            env.storage().persistent().set(&key, &next);
            Self::bump_persistent(&env, &key);
        }
        PartnerDeposit {
            user,
            partner_id,
            assets: amount,
            shares,
        }
        .publish(&env);
        Ok(shares)
    }

    /// Protocol 30 CAP-84: Deposit attributed to a Muxed Contract Sub-Account (`W...`) with zero extra contract deployment.
    pub fn deposit_muxed(
        env: Env,
        user: Address,
        vault_subaccount: MuxedAddress,
        amount: i128,
        min_shares_out: i128,
    ) -> Result<i128, RouterError> {
        if min_shares_out < 0 {
            return Err(RouterError::InvalidAmount);
        }
        let vault_contract = vault_subaccount.address();
        if vault_contract != env.current_contract_address() {
            return Err(RouterError::InvalidConfig);
        }
        let muxed_id = vault_subaccount.id().ok_or(RouterError::InvalidConfig)?;
        let shares = Self::deposit_core(&env, user.clone(), amount, min_shares_out)?;

        let key = DataKey::MuxedVolume(muxed_id);
        let prev: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        let next = prev.checked_add(amount).ok_or(RouterError::Overflow)?;
        env.storage().persistent().set(&key, &next);
        Self::bump_persistent(&env, &key);

        MuxedDeposited {
            user,
            vault_contract,
            muxed_id,
            assets: amount,
            shares,
        }
        .publish(&env);
        Ok(shares)
    }

    pub(crate) fn deposit_core(
        env: &Env,
        user: Address,
        amount: i128,
        min_shares_out: i128,
    ) -> Result<i128, RouterError> {
        if Self::is_paused(env) {
            return Err(RouterError::Paused);
        }
        user.require_auth();
        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }

        Self::run_nonreentrant(env, || {
            Self::assert_oracle_healthy(env)?;
            // Accrue pending yield and HWM fees before minting new shares.
            let (_, _, _, raw_total_before, cached, cached_len) = Self::internal_harvest(env)?;
            let locked_now = Self::current_locked_profit(env);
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
            Self::verify_price_within_anchor(env, total_assets_before, total_shares_before)?;

            // Pull assets from user into vault and measure actual balance delta
            let asset = Self::asset(env)?;
            let bal_before = Self::raw_token_balance(env)?;
            let token_client = token::Client::new(env, &asset);
            token_client.transfer(&user, &env.current_contract_address(), &amount);
            let bal_after = Self::raw_token_balance(env)?;
            let received = bal_after
                .checked_sub(bal_before)
                .ok_or(RouterError::Overflow)?;
            if received <= 0 {
                return Err(RouterError::InvalidAmount);
            }
            let dep_limit = Self::deposit_limit_val(env);
            if dep_limit > 0 {
                let projected = raw_total_before
                    .checked_add(received)
                    .ok_or(RouterError::Overflow)?;
                if projected > dep_limit {
                    return Err(RouterError::DepositLimitExceeded);
                }
            }

            let shares = Self::shares_for(received, total_assets_before, total_shares_before)?;
            if shares <= 0 {
                return Err(RouterError::InvalidAmount);
            }
            if shares < min_shares_out {
                return Err(RouterError::SlippageExceeded);
            }

            // Update share & asset accounting
            let new_total_shares = total_shares_before
                .checked_add(shares)
                .ok_or(RouterError::Overflow)?;
            env.storage()
                .instance()
                .set(&DataKey::TotalShares, &new_total_shares);
            let prev_user_shares = Self::get_shares(env, &user);
            let next_user_shares = prev_user_shares
                .checked_add(shares)
                .ok_or(RouterError::Overflow)?;
            Self::set_shares(env, &user, next_user_shares);

            Self::add_tracked_idle(env, received)?;
            Self::adjust_last_accounted(env, received)?;
            Self::add_cost_basis(env, &user, received)?;

            // Auto-route excess over idle buffer to highest risk-adjusted eligible venues
            let post_deposit_raw = raw_total_before
                .checked_add(received)
                .ok_or(RouterError::Overflow)?;
            let routed_count = Self::auto_route_idle(
                env,
                post_deposit_raw,
                &cached,
                cached_len,
                MAX_AUTO_ROUTE_HOPS,
                None,
            )?;
            Self::bump_instance(env);

            Deposited {
                user,
                assets: received,
                shares,
                routed_adapter_count: routed_count,
            }
            .publish(env);
            Ok(shares)
        })
    }

    /// Burns shares and withdraws underlying assets (served from idle buffer first, then adapters).
    pub fn withdraw(env: Env, user: Address, shares: i128) -> Result<i128, RouterError> {
        Self::withdraw_core(&env, user, shares, 1, false)
    }

    /// Exit while a venue is broken. Unreadable venues are valued at zero, so the caller gives up their claim
    /// on them and must state the least they accept. Remaining depositors keep any later recovery.
    pub fn withdraw_degraded(
        env: Env,
        user: Address,
        shares: i128,
        min_assets_out: i128,
    ) -> Result<i128, RouterError> {
        if min_assets_out <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        Self::withdraw_core(&env, user, shares, min_assets_out, true)
    }

    /// Partner Gateway withdraw with explicit minimum assets slippage guard (`min_assets_out`).
    pub fn withdraw_min(
        env: Env,
        user: Address,
        shares: i128,
        min_assets_out: i128,
        partner_id: u32,
    ) -> Result<i128, RouterError> {
        if min_assets_out < 0 {
            return Err(RouterError::InvalidAmount);
        }
        let assets_out = Self::withdraw_core(&env, user.clone(), shares, min_assets_out, false)?;
        PartnerWithdraw {
            user,
            partner_id,
            shares,
            assets: assets_out,
        }
        .publish(&env);
        Ok(assets_out)
    }

    pub(crate) fn compute_full_exit_fee_split(
        env: &Env,
        raw_total_assets: i128,
        total_shares: i128,
    ) -> Result<(i128, i128, i128), RouterError> {
        if raw_total_assets <= 0 || total_shares <= 0 {
            return Ok((raw_total_assets, 0, 0));
        }
        let raw_price = Self::compute_share_price(raw_total_assets, total_shares)?;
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
        if fee_bps == 0 || raw_price <= hwm {
            return Ok((raw_total_assets, 0, 0));
        }
        let gain_per_share = raw_price - hwm;
        let total_gain_assets = gain_per_share
            .checked_mul(total_shares)
            .ok_or(RouterError::Overflow)?
            / SCALE;
        let raw_fee = total_gain_assets
            .checked_mul(fee_bps as i128)
            .ok_or(RouterError::Overflow)?
            / BPS_DENOM;
        let max_fee = raw_total_assets.saturating_sub(1);
        let fee_assets = if raw_fee > max_fee { max_fee } else { raw_fee };
        if fee_assets <= 0 {
            return Ok((raw_total_assets, 0, 0));
        }
        let curator_fee = fee_assets
            .checked_mul(CURATOR_FEE_SPLIT_BPS)
            .ok_or(RouterError::Overflow)?
            / BPS_DENOM;
        let protocol_fee = fee_assets - curator_fee;
        let user_assets = raw_total_assets
            .checked_sub(fee_assets)
            .ok_or(RouterError::Overflow)?;
        Ok((user_assets, curator_fee, protocol_fee))
    }

    pub(crate) fn withdraw_core(
        env: &Env,
        user: Address,
        shares: i128,
        min_assets_out: i128,
        degraded: bool,
    ) -> Result<i128, RouterError> {
        user.require_auth();
        if shares <= 0 {
            return Err(RouterError::InvalidAmount);
        }

        Self::run_nonreentrant(env, || {
            let raw_total_assets = if degraded {
                Self::degraded_total_assets(env)?
            } else {
                Self::internal_harvest(env)?.3
            };

            let user_shares = Self::get_shares(env, &user);
            if shares > user_shares {
                return Err(RouterError::InsufficientShares);
            }

            let total_shares: i128 = env
                .storage()
                .instance()
                .get(&DataKey::TotalShares)
                .unwrap_or(0);
            let is_full_vault_exit = !degraded && shares == total_shares && total_shares > 0;
            let (assets_out, curator_fee, protocol_fee) = if is_full_vault_exit {
                Self::compute_full_exit_fee_split(env, raw_total_assets, total_shares)?
            } else {
                let locked_now = Self::current_locked_profit(env);
                let total_assets = if locked_now >= raw_total_assets {
                    0
                } else {
                    raw_total_assets - locked_now
                };
                (Self::assets_for(shares, total_assets, total_shares)?, 0, 0)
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

            // Effects first (CEI)
            let pending_shares = Self::get_pending_redeem(env, &user);
            let total_user_shares_before = user_shares
                .checked_add(pending_shares)
                .ok_or(RouterError::Overflow)?;
            Self::reduce_cost_basis_proportional(env, &user, shares, total_user_shares_before)?;

            let next_user_shares = user_shares
                .checked_sub(shares)
                .ok_or(RouterError::Overflow)?;
            let next_total_shares = total_shares
                .checked_sub(shares)
                .ok_or(RouterError::Overflow)?;
            Self::set_shares(env, &user, next_user_shares);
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

            // Serve from idle buffer first, then pull shortfall from active/wind-down adapters
            Self::pull_from_venues(env, total_payout)?;

            Self::sub_tracked_idle(env, total_payout)?;
            Self::adjust_last_accounted(env, -total_payout)?;
            let asset = Self::asset(env)?;
            let token_client = token::Client::new(env, &asset);
            token_client.transfer(&env.current_contract_address(), &user, &assets_out);
            if curator_fee > 0 || protocol_fee > 0 {
                let roles = Self::roles(env)?;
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

            Withdrawn {
                user,
                shares,
                assets: assets_out,
            }
            .publish(env);
            Ok(assets_out)
        })
    }
}
