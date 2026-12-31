//! Timelocked cap and timelock changes.

use crate::constants::MAX_TIMELOCK_SECONDS;
use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::{
    CapIncreaseAccepted, CapIncreaseRevoked, CapIncreaseSubmitted, TimelockReductionAccepted,
    TimelockReductionRevoked, TimelockReductionSubmitted,
};
use crate::keys::DataKey;
use crate::types::{AdapterStatus, PendingCapChange};
use soroban_sdk::{contractimpl, Address, Env, Symbol};

#[contractimpl]
impl VaneRouter {
    // --- Asymmetric Cap Timelock (Instant cuts, Timelocked hikes) ---

    pub fn set_timelock(env: Env, seconds: u64) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        if seconds > MAX_TIMELOCK_SECONDS {
            return Err(RouterError::InvalidConfig);
        }
        let current = Self::timelock_seconds(env.clone());
        if seconds < current {
            return Err(RouterError::TimelockRequired);
        }
        env.storage()
            .instance()
            .set(&DataKey::TimelockSeconds, &seconds);
        env.storage()
            .instance()
            .remove(&DataKey::PendingTimelockSeconds);
        env.storage()
            .instance()
            .remove(&DataKey::PendingTimelockExecutableAt);
        if seconds > current {
            // Changes queued under the shorter delay would skip the new one. They must be submitted again.
            let s = env.storage().instance();
            s.remove(&DataKey::PendingFeeBps);
            s.remove(&DataKey::PendingFeeExecutableAt);
            s.remove(&DataKey::PendingUpgrade);
            s.remove(&DataKey::PendingGuardian);
            s.remove(&DataKey::PendingGuardianExecutableAt);
            for cfg in Self::adapters(&env).iter() {
                s.remove(&DataKey::PendingCap(cfg.adapter));
            }
        }
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn submit_timelock_reduction(env: Env, new_seconds: u64) -> Result<u64, RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        Self::assert_not_abdicated(&env, Symbol::new(&env, "tl_red"))?;
        if new_seconds > MAX_TIMELOCK_SECONDS {
            return Err(RouterError::InvalidConfig);
        }
        let current = Self::timelock_seconds(env.clone());
        if new_seconds >= current {
            return Err(RouterError::InvalidConfig);
        }
        let executable_at = env.ledger().timestamp().saturating_add(current);
        env.storage()
            .instance()
            .set(&DataKey::PendingTimelockSeconds, &new_seconds);
        env.storage()
            .instance()
            .set(&DataKey::PendingTimelockExecutableAt, &executable_at);
        Self::bump_instance(&env);
        TimelockReductionSubmitted {
            new_seconds,
            executable_at,
        }
        .publish(&env);
        Ok(executable_at)
    }

    pub fn accept_timelock_reduction(env: Env) -> Result<(), RouterError> {
        Self::assert_not_abdicated(&env, Symbol::new(&env, "tl_red"))?;
        let new_seconds: u64 = env
            .storage()
            .instance()
            .get(&DataKey::PendingTimelockSeconds)
            .ok_or(RouterError::NoPendingTimelock)?;
        let executable_at: u64 = env
            .storage()
            .instance()
            .get(&DataKey::PendingTimelockExecutableAt)
            .ok_or(RouterError::NoPendingTimelock)?;
        if env.ledger().timestamp() < executable_at {
            return Err(RouterError::TimelockNotElapsed);
        }
        env.storage()
            .instance()
            .set(&DataKey::TimelockSeconds, &new_seconds);
        env.storage()
            .instance()
            .remove(&DataKey::PendingTimelockSeconds);
        env.storage()
            .instance()
            .remove(&DataKey::PendingTimelockExecutableAt);
        Self::bump_instance(&env);
        TimelockReductionAccepted { new_seconds }.publish(&env);
        Ok(())
    }

    pub fn revoke_pending_timelock(env: Env) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        if !env
            .storage()
            .instance()
            .has(&DataKey::PendingTimelockSeconds)
        {
            return Err(RouterError::NoPendingTimelock);
        }
        env.storage()
            .instance()
            .remove(&DataKey::PendingTimelockSeconds);
        env.storage()
            .instance()
            .remove(&DataKey::PendingTimelockExecutableAt);
        Self::bump_instance(&env);
        TimelockReductionRevoked {}.publish(&env);
        Ok(())
    }

    pub fn timelock_seconds(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::TimelockSeconds)
            .unwrap_or(0)
    }

    pub fn get_pending_cap(env: Env, adapter: Address) -> Option<PendingCapChange> {
        env.storage().instance().get(&DataKey::PendingCap(adapter))
    }

    pub fn submit_cap_increase(
        env: Env,
        adapter: Address,
        max_allocation_bps: u32,
        max_absolute_cap: i128,
        status: AdapterStatus,
    ) -> Result<u64, RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        Self::assert_not_abdicated(&env, Symbol::new(&env, "cap_inc"))?;
        if max_allocation_bps > 10_000 || max_absolute_cap < 0 {
            return Err(RouterError::InvalidConfig);
        }

        let list = Self::adapters(&env);
        let mut exists = false;
        for i in 0..list.len() {
            if list.get(i).unwrap().adapter == adapter {
                exists = true;
                break;
            }
        }
        if !exists {
            return Err(RouterError::AdapterNotFound);
        }

        let timelock = Self::timelock_seconds(env.clone());
        let executable_at = env.ledger().timestamp().saturating_add(timelock);
        let pending = PendingCapChange {
            adapter: adapter.clone(),
            max_allocation_bps,
            max_absolute_cap,
            status,
            executable_at,
        };
        env.storage()
            .instance()
            .set(&DataKey::PendingCap(adapter.clone()), &pending);
        Self::bump_instance(&env);

        CapIncreaseSubmitted {
            adapter,
            max_allocation_bps,
            max_absolute_cap,
            executable_at,
        }
        .publish(&env);
        Ok(executable_at)
    }

    pub fn accept_cap_increase(env: Env, adapter: Address) -> Result<(), RouterError> {
        Self::assert_not_abdicated(&env, Symbol::new(&env, "cap_inc"))?;
        let key = DataKey::PendingCap(adapter.clone());
        let pending: PendingCapChange = env
            .storage()
            .instance()
            .get(&key)
            .ok_or(RouterError::NoPendingCap)?;
        if env.ledger().timestamp() < pending.executable_at {
            return Err(RouterError::TimelockNotElapsed);
        }

        let mut list = Self::adapters(&env);
        let mut found = false;
        for i in 0..list.len() {
            let mut cfg = list.get(i).unwrap();
            if cfg.adapter == adapter {
                cfg.max_allocation_bps = pending.max_allocation_bps;
                cfg.max_absolute_cap = pending.max_absolute_cap;
                cfg.status = pending.status;
                list.set(i, cfg);
                found = true;
                break;
            }
        }
        if !found {
            return Err(RouterError::AdapterNotFound);
        }
        Self::set_adapters(&env, &list);
        env.storage().instance().remove(&key);
        Self::settle_loss(&env, Self::readable_total_assets(&env)?);
        Self::bump_instance(&env);

        CapIncreaseAccepted {
            adapter,
            max_allocation_bps: pending.max_allocation_bps,
            max_absolute_cap: pending.max_absolute_cap,
        }
        .publish(&env);
        Ok(())
    }

    pub fn revoke_pending_cap(env: Env, adapter: Address) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        let key = DataKey::PendingCap(adapter.clone());
        if !env.storage().instance().has(&key) {
            return Err(RouterError::NoPendingCap);
        }
        env.storage().instance().remove(&key);
        Self::bump_instance(&env);
        CapIncreaseRevoked { adapter }.publish(&env);
        Ok(())
    }
}
