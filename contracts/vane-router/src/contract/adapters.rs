//! Adding, limiting and removing venues.

use crate::constants::{MAX_ADAPTERS, MAX_UTIL_HARD_CAP_BPS, MIN_ROUTE_AMOUNT};
use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::{AdapterConfigured, AdapterRemoved, IdleBufferUpdated};
use crate::interfaces::YieldAdapterClient;
use crate::keys::DataKey;
use crate::types::{AdapterConfig, AdapterStatus};
use soroban_sdk::{contractimpl, Address, Env, Symbol, Vec};

#[contractimpl]
impl VaneRouter {
    /// Curator whitelists a new yield adapter with safe default caps (0 allocation, 0 absolute cap).
    pub fn add_adapter(
        env: Env,
        adapter: Address,
        risk_tier: u32,
        max_util_bps: u32,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();

        if !(1..=3).contains(&risk_tier)
            || max_util_bps == 0
            || max_util_bps > MAX_UTIL_HARD_CAP_BPS
        {
            return Err(RouterError::InvalidConfig);
        }

        let mut list = Self::adapters(&env);
        if list.len() >= MAX_ADAPTERS {
            return Err(RouterError::MaxAdaptersReached);
        }
        for i in 0..list.len() {
            if list.get(i).unwrap().adapter == adapter {
                return Err(RouterError::AdapterAlreadyExists);
            }
        }

        // The vault trusts a venue's own balance report. Under a timelock a new venue therefore counts for nothing
        // until its first cap has waited out the delay, or a false report could be cashed in at once.
        let status = if Self::timelock_seconds(env.clone()) > 0 {
            AdapterStatus::Removed
        } else {
            AdapterStatus::Active
        };
        list.push_back(AdapterConfig {
            adapter: adapter.clone(),
            status,
            max_allocation_bps: 0,
            max_absolute_cap: 0,
            risk_tier,
            max_util_bps,
        });
        Self::set_adapters(&env, &list);
        Self::bump_instance(&env);

        AdapterConfigured {
            adapter,
            max_allocation_bps: 0,
            max_absolute_cap: 0,
            status: status as u32,
        }
        .publish(&env);
        Ok(())
    }

    /// Curator configures allocation caps and lifecycle status for a whitelisted adapter.
    pub fn set_adapter_caps(
        env: Env,
        adapter: Address,
        max_allocation_bps: u32,
        max_absolute_cap: i128,
        status: AdapterStatus,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();

        if max_allocation_bps > 10_000 || max_absolute_cap < 0 {
            return Err(RouterError::InvalidConfig);
        }

        let timelock: u64 = env
            .storage()
            .instance()
            .get(&DataKey::TimelockSeconds)
            .unwrap_or(0);

        let mut list = Self::adapters(&env);
        let mut found = false;
        let mut status_changed = false;
        for i in 0..list.len() {
            let mut cfg = list.get(i).unwrap();
            if cfg.adapter == adapter {
                let is_increase = max_allocation_bps > cfg.max_allocation_bps
                    || max_absolute_cap > cfg.max_absolute_cap;
                if is_increase {
                    Self::assert_not_abdicated(&env, Symbol::new(&env, "cap_inc"))?;
                }
                let leaving_isolated = (cfg.status == AdapterStatus::Impaired
                    || cfg.status == AdapterStatus::Removed)
                    && status != cfg.status
                    && status != AdapterStatus::Removed;
                if status == AdapterStatus::Removed
                    && (cfg.status == AdapterStatus::Active
                        || cfg.status == AdapterStatus::WindDown)
                {
                    // Dropping a venue that still holds money would cut the share price at once.
                    let left = YieldAdapterClient::new(&env, &adapter).try_real_assets();
                    if !matches!(left, Ok(Ok(bal)) if bal < MIN_ROUTE_AMOUNT) {
                        return Err(RouterError::InvalidConfig);
                    }
                }
                if timelock > 0 && (is_increase || leaving_isolated) {
                    return Err(RouterError::TimelockRequired);
                }
                status_changed = cfg.status != status;
                cfg.max_allocation_bps = max_allocation_bps;
                cfg.max_absolute_cap = max_absolute_cap;
                cfg.status = status;
                list.set(i, cfg);
                found = true;
                break;
            }
        }
        if !found {
            return Err(RouterError::AdapterNotFound);
        }
        Self::set_adapters(&env, &list);
        // A direct change replaces any queued one, or anyone could accept the old one later and undo it.
        env.storage()
            .instance()
            .remove(&DataKey::PendingCap(adapter.clone()));
        if status_changed {
            Self::settle_loss(&env, Self::readable_total_assets(&env)?);
        }
        Self::bump_instance(&env);

        AdapterConfigured {
            adapter,
            max_allocation_bps,
            max_absolute_cap,
            status: status as u32,
        }
        .publish(&env);
        Ok(())
    }

    /// Curator permanently removes an empty, Removed-status adapter to free its slot in MAX_ADAPTERS.
    pub fn remove_adapter(env: Env, adapter: Address) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();

        let list = Self::adapters(&env);
        let mut new_list = Vec::<AdapterConfig>::new(&env);
        let mut removed = false;
        for i in 0..list.len() {
            let cfg = list.get(i).unwrap();
            if cfg.adapter == adapter {
                if cfg.status != AdapterStatus::Removed
                    || cfg.max_allocation_bps != 0
                    || cfg.max_absolute_cap != 0
                {
                    return Err(RouterError::InvalidConfig);
                }
                let client = YieldAdapterClient::new(&env, &adapter);
                if let Ok(Ok(bal)) = client.try_real_assets() {
                    if bal > 0 {
                        return Err(RouterError::InvalidConfig);
                    }
                }
                removed = true;
            } else {
                new_list.push_back(cfg);
            }
        }
        if !removed {
            return Err(RouterError::AdapterNotFound);
        }
        Self::set_adapters(&env, &new_list);
        env.storage()
            .instance()
            .remove(&DataKey::PendingCap(adapter.clone()));
        Self::bump_instance(&env);
        AdapterRemoved {
            curator: roles.curator,
            adapter,
        }
        .publish(&env);
        Ok(())
    }

    /// Curator updates the target idle liquidity buffer (0..=5000 bps).
    pub fn set_idle_buffer_bps(env: Env, idle_buffer_bps: u32) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if idle_buffer_bps > 5_000 {
            return Err(RouterError::InvalidConfig);
        }
        env.storage()
            .instance()
            .set(&DataKey::IdleBufferBps, &idle_buffer_bps);
        Self::bump_instance(&env);
        IdleBufferUpdated {
            curator: roles.curator,
            idle_buffer_bps,
        }
        .publish(&env);
        Ok(())
    }
}
