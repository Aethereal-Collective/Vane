//! Performance fee changes.

use crate::constants::MAX_PERFORMANCE_FEE_BPS;
use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::{FeeChangeAccepted, FeeChangeRevoked, FeeChangeSubmitted};
use crate::keys::DataKey;
use soroban_sdk::{contractimpl, Env, Symbol};

#[contractimpl]
impl VaneRouter {
    /// Owner lowers performance fee immediately (hikes require timelock via submit_fee_increase).
    pub fn set_performance_fee_bps(env: Env, fee_bps: u32) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        Self::assert_not_abdicated(&env, Symbol::new(&env, "set_fee"))?;
        if fee_bps > MAX_PERFORMANCE_FEE_BPS {
            return Err(RouterError::InvalidConfig);
        }
        let current: u32 = env
            .storage()
            .instance()
            .get(&DataKey::PerformanceFeeBps)
            .unwrap_or(1_000);
        let timelock = Self::timelock_seconds(env.clone());
        if fee_bps > current {
            Self::assert_not_abdicated(&env, Symbol::new(&env, "fee_inc"))?;
            if timelock > 0 {
                return Err(RouterError::TimelockRequired);
            }
        }
        // Settle past gains at the old rate before the new one applies.
        Self::run_nonreentrant(&env, || Self::internal_harvest(&env).map(|_| ()))?;
        env.storage()
            .instance()
            .set(&DataKey::PerformanceFeeBps, &fee_bps);
        env.storage().instance().remove(&DataKey::PendingFeeBps);
        env.storage()
            .instance()
            .remove(&DataKey::PendingFeeExecutableAt);
        Self::bump_instance(&env);
        FeeChangeAccepted {
            new_fee_bps: fee_bps,
        }
        .publish(&env);
        Ok(())
    }

    /// Owner submits a timelocked performance fee increase (capped at MAX_PERFORMANCE_FEE_BPS).
    pub fn submit_fee_increase(env: Env, fee_bps: u32) -> Result<u64, RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        Self::assert_not_abdicated(&env, Symbol::new(&env, "fee_inc"))?;
        if fee_bps > MAX_PERFORMANCE_FEE_BPS {
            return Err(RouterError::InvalidConfig);
        }
        let timelock = Self::timelock_seconds(env.clone());
        let executable_at = env.ledger().timestamp().saturating_add(timelock);
        env.storage()
            .instance()
            .set(&DataKey::PendingFeeBps, &fee_bps);
        env.storage()
            .instance()
            .set(&DataKey::PendingFeeExecutableAt, &executable_at);
        Self::bump_instance(&env);
        FeeChangeSubmitted {
            new_fee_bps: fee_bps,
            executable_at,
        }
        .publish(&env);
        Ok(executable_at)
    }

    /// Permissionless execution of a timelocked fee increase after delay elapses.
    pub fn accept_fee_increase(env: Env) -> Result<(), RouterError> {
        Self::assert_not_abdicated(&env, Symbol::new(&env, "fee_inc"))?;
        Self::assert_not_abdicated(&env, Symbol::new(&env, "set_fee"))?;
        let fee_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::PendingFeeBps)
            .ok_or(RouterError::NoPendingFee)?;
        let executable_at: u64 = env
            .storage()
            .instance()
            .get(&DataKey::PendingFeeExecutableAt)
            .ok_or(RouterError::NoPendingFee)?;
        if env.ledger().timestamp() < executable_at {
            return Err(RouterError::TimelockNotElapsed);
        }
        // Settle past gains at the old rate before the new one applies.
        Self::run_nonreentrant(&env, || Self::internal_harvest(&env).map(|_| ()))?;
        env.storage()
            .instance()
            .set(&DataKey::PerformanceFeeBps, &fee_bps);
        env.storage().instance().remove(&DataKey::PendingFeeBps);
        env.storage()
            .instance()
            .remove(&DataKey::PendingFeeExecutableAt);
        Self::bump_instance(&env);
        FeeChangeAccepted {
            new_fee_bps: fee_bps,
        }
        .publish(&env);
        Ok(())
    }

    /// Guardian vetoes a pending performance fee increase.
    pub fn revoke_pending_fee(env: Env) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        if !env.storage().instance().has(&DataKey::PendingFeeBps) {
            return Err(RouterError::NoPendingFee);
        }
        env.storage().instance().remove(&DataKey::PendingFeeBps);
        env.storage()
            .instance()
            .remove(&DataKey::PendingFeeExecutableAt);
        Self::bump_instance(&env);
        FeeChangeRevoked {}.publish(&env);
        Ok(())
    }
}
