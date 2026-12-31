//! Share transfers, queued redemptions and cost basis.

use crate::contract::VaneRouter;
use crate::errors::RouterError;
use crate::keys::DataKey;
use soroban_sdk::{token, Address, Env};

impl VaneRouter {
    pub(crate) fn move_shares(
        env: &Env,
        from: &Address,
        to: &Address,
        amount: i128,
    ) -> Result<(), RouterError> {
        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let from_bal = Self::get_shares(env, from);
        if amount > from_bal {
            return Err(RouterError::InsufficientShares);
        }
        if from == to {
            return Ok(());
        }
        let from_pending = Self::get_pending_redeem(env, from);
        let from_total = from_bal
            .checked_add(from_pending)
            .ok_or(RouterError::Overflow)?;
        let from_cb = Self::get_cost_basis(env, from);
        if from_cb > 0 && from_total > 0 {
            let cb_move = if amount >= from_total {
                from_cb
            } else {
                from_cb.checked_mul(amount).ok_or(RouterError::Overflow)? / from_total
            };
            if cb_move > 0 {
                let next_from_cb = if from_cb > cb_move {
                    from_cb - cb_move
                } else {
                    0
                };
                Self::set_cost_basis(env, from, next_from_cb);
                Self::add_cost_basis(env, to, cb_move)?;
            }
        }
        let next_from = from_bal.checked_sub(amount).ok_or(RouterError::Overflow)?;
        let to_bal = Self::get_shares(env, to);
        let next_to = to_bal.checked_add(amount).ok_or(RouterError::Overflow)?;
        Self::set_shares(env, from, next_from);
        Self::set_shares(env, to, next_to);
        Ok(())
    }

    pub(crate) fn get_pending_redeem(env: &Env, user: &Address) -> i128 {
        let key = DataKey::PendingRedeem(user.clone());
        let bal: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        if bal > 0 {
            Self::bump_persistent(env, &key);
        }
        bal
    }

    pub(crate) fn set_pending_redeem(env: &Env, user: &Address, amount: i128) {
        let key = DataKey::PendingRedeem(user.clone());
        if amount <= 0 {
            env.storage().persistent().remove(&key);
        } else {
            env.storage().persistent().set(&key, &amount);
            Self::bump_persistent(env, &key);
        }
    }

    pub(crate) fn get_cost_basis(env: &Env, user: &Address) -> i128 {
        let key = DataKey::UserCostBasis(user.clone());
        let bal: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        if bal > 0 {
            Self::bump_persistent(env, &key);
        }
        bal
    }

    pub(crate) fn set_cost_basis(env: &Env, user: &Address, amount: i128) {
        let key = DataKey::UserCostBasis(user.clone());
        if amount <= 0 {
            env.storage().persistent().remove(&key);
        } else {
            env.storage().persistent().set(&key, &amount);
            Self::bump_persistent(env, &key);
        }
    }

    pub(crate) fn add_cost_basis(
        env: &Env,
        user: &Address,
        delta: i128,
    ) -> Result<(), RouterError> {
        if delta <= 0 {
            return Ok(());
        }
        let prev = Self::get_cost_basis(env, user);
        let next = prev.checked_add(delta).ok_or(RouterError::Overflow)?;
        Self::set_cost_basis(env, user, next);
        Ok(())
    }

    pub(crate) fn reduce_cost_basis_proportional(
        env: &Env,
        user: &Address,
        burned_shares: i128,
        total_user_shares_before: i128,
    ) -> Result<(), RouterError> {
        let prev = Self::get_cost_basis(env, user);
        if prev <= 0 || burned_shares <= 0 || total_user_shares_before <= 0 {
            return Ok(());
        }
        if burned_shares >= total_user_shares_before {
            Self::set_cost_basis(env, user, 0);
            return Ok(());
        }
        let reduction = prev
            .checked_mul(burned_shares)
            .ok_or(RouterError::Overflow)?
            / total_user_shares_before;
        let next = if prev > reduction {
            prev - reduction
        } else {
            0
        };
        Self::set_cost_basis(env, user, next);
        Ok(())
    }

    pub(crate) fn idle_balance(env: &Env) -> Result<i128, RouterError> {
        let tracked: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TrackedIdleAssets)
            .unwrap_or(0);
        Ok(tracked)
    }

    pub(crate) fn raw_token_balance(env: &Env) -> Result<i128, RouterError> {
        let asset = Self::asset(env)?;
        let client = token::Client::new(env, &asset);
        Ok(client.balance(&env.current_contract_address()))
    }

    pub(crate) fn quarantine_total_val(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::QuarantineTotal)
            .unwrap_or(0)
    }
}
