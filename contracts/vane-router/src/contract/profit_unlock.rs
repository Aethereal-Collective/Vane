//! Linear profit unlocking.

use crate::constants::MAX_PROFIT_UNLOCK_SECONDS;
use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::keys::DataKey;
use soroban_sdk::{contractimpl, Env};

#[contractimpl]
impl VaneRouter {
    // --- Linear Profit Unlocking (Anti-Sandwich) ---

    pub fn set_profit_unlock_period(env: Env, seconds: u64) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if seconds > MAX_PROFIT_UNLOCK_SECONDS {
            return Err(RouterError::InvalidConfig);
        }
        let remaining = Self::current_locked_profit(&env);
        if seconds == 0 && remaining > 0 {
            return Err(RouterError::InvalidConfig);
        }
        if remaining > 0 {
            let now = env.ledger().timestamp();
            let cur_end: u64 = env
                .storage()
                .instance()
                .get(&DataKey::ProfitUnlockEndTs)
                .unwrap_or(0);
            let rem_time = cur_end.saturating_sub(now);
            let next_rem_time = rem_time.min(seconds);
            env.storage()
                .instance()
                .set(&DataKey::LockedProfit, &remaining);
            env.storage()
                .instance()
                .set(&DataKey::LastProfitReportTs, &now);
            env.storage().instance().set(
                &DataKey::ProfitUnlockEndTs,
                &now.saturating_add(next_rem_time),
            );
        }
        env.storage()
            .instance()
            .set(&DataKey::ProfitUnlockPeriod, &seconds);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn profit_unlock_period(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::ProfitUnlockPeriod)
            .unwrap_or(0)
    }

    pub fn locked_profit(env: Env) -> i128 {
        Self::current_locked_profit(&env)
    }
}
