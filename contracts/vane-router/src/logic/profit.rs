//! Profit unlocking and loss accounting.

use crate::contract::VaneRouter;
use crate::errors::RouterError;
use crate::keys::DataKey;
use soroban_sdk::Env;

impl VaneRouter {
    pub(crate) fn current_locked_profit(env: &Env) -> i128 {
        let locked: i128 = env
            .storage()
            .instance()
            .get(&DataKey::LockedProfit)
            .unwrap_or(0);
        if locked <= 0 {
            return 0;
        }
        let last_ts: u64 = env
            .storage()
            .instance()
            .get(&DataKey::LastProfitReportTs)
            .unwrap_or(0);
        let end_ts: u64 = env
            .storage()
            .instance()
            .get(&DataKey::ProfitUnlockEndTs)
            .unwrap_or(0);
        let now = env.ledger().timestamp();
        if end_ts <= now || end_ts <= last_ts {
            return 0;
        }
        if now <= last_ts {
            return locked;
        }
        let remaining = (end_ts - now) as i128;
        let duration = (end_ts - last_ts) as i128;
        locked.checked_mul(remaining).unwrap_or(0) / duration
    }

    pub(crate) fn set_last_accounted(env: &Env, val: i128) {
        let clamped = if val < 0 { 0 } else { val };
        env.storage()
            .instance()
            .set(&DataKey::LastAccountedTotalAssets, &clamped);
    }

    pub(crate) fn adjust_last_accounted(env: &Env, delta: i128) -> Result<(), RouterError> {
        let prev: i128 = env
            .storage()
            .instance()
            .get(&DataKey::LastAccountedTotalAssets)
            .unwrap_or(0);
        let next = if delta >= 0 {
            prev.checked_add(delta).ok_or(RouterError::Overflow)?
        } else {
            let sub = delta.checked_neg().ok_or(RouterError::Overflow)?;
            if prev > sub {
                prev - sub
            } else {
                0
            }
        };
        Self::set_last_accounted(env, next);
        Ok(())
    }

    /// Lowers the accounted total to `total` and lets locked profit absorb the loss first. A higher `total` is left
    /// for the next harvest, which locks the gain so nobody can deposit just ahead of it.
    pub(crate) fn settle_loss(env: &Env, total: i128) -> i128 {
        let s = env.storage().instance();
        let loss = s
            .get(&DataKey::LastAccountedTotalAssets)
            .unwrap_or(0i128)
            .saturating_sub(total);
        if loss <= 0 {
            return 0;
        }
        let locked = Self::current_locked_profit(env);
        if locked > 0 {
            s.set(&DataKey::LockedProfit, &(locked - loss).max(0));
            s.set(&DataKey::LastProfitReportTs, &env.ledger().timestamp());
        }
        Self::set_last_accounted(env, total);
        loss
    }
}
