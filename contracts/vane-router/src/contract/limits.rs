//! Queues, deposit limit, group caps and rebalance cooldown.

use crate::constants::BPS_DENOM;
use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::{
    DepositLimitUpdated, GroupCapUpdated, SupplyQueueUpdated, WithdrawQueueUpdated,
};
use crate::interfaces::YieldAdapterClient;
use crate::keys::DataKey;
use soroban_sdk::{contractimpl, Address, Env, Symbol, Vec};

#[contractimpl]
impl VaneRouter {
    // --- Morpho V2 / Yearn V3 Vault Controls: Withdraw Queue, Deposit Limit, Group Caps, Force Deallocate ---

    pub fn set_withdraw_queue(env: Env, queue: Vec<Address>) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        let adapters = Self::adapters(&env);
        for i in 0..queue.len() {
            let addr = queue.get(i).unwrap();
            let mut exists = false;
            for j in 0..adapters.len() {
                if adapters.get(j).unwrap().adapter == addr {
                    exists = true;
                    break;
                }
            }
            if !exists {
                return Err(RouterError::AdapterNotFound);
            }
            for k in (i + 1)..queue.len() {
                if queue.get(k).unwrap() == addr {
                    return Err(RouterError::InvalidConfig);
                }
            }
        }
        let len = queue.len();
        env.storage()
            .instance()
            .set(&DataKey::WithdrawQueue, &queue);
        Self::bump_instance(&env);
        WithdrawQueueUpdated {
            curator: roles.curator,
            length: len,
        }
        .publish(&env);
        Ok(())
    }

    pub fn get_withdraw_queue(env: Env) -> Vec<Address> {
        env.storage()
            .instance()
            .get(&DataKey::WithdrawQueue)
            .unwrap_or(Vec::new(&env))
    }

    pub fn set_deposit_limit(env: Env, limit: i128) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if limit < 0 {
            return Err(RouterError::InvalidConfig);
        }
        env.storage().instance().set(&DataKey::DepositLimit, &limit);
        Self::bump_instance(&env);
        DepositLimitUpdated {
            curator: roles.curator,
            limit,
        }
        .publish(&env);
        Ok(())
    }

    pub fn get_deposit_limit(env: Env) -> i128 {
        Self::deposit_limit_val(&env)
    }

    pub fn max_deposit(env: Env) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        if Self::is_paused(&env) {
            return Ok(0);
        }
        let lim = Self::deposit_limit_val(&env);
        if lim == 0 {
            return Ok(i128::MAX);
        }
        let ta = Self::compute_total_assets(&env)?;
        if lim <= ta {
            Ok(0)
        } else {
            Ok(lim - ta)
        }
    }

    pub fn max_withdraw(env: Env, user: Address) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        let shares = Self::get_shares(&env, &user);
        if shares <= 0 {
            return Ok(0);
        }
        let ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env.clone());
        let user_assets = Self::assets_for(shares, ta, ts)?;
        let liquid = Self::compute_total_assets(&env)?;
        Ok(if user_assets < liquid {
            user_assets
        } else {
            liquid
        })
    }

    pub fn max_mint(env: Env) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        if Self::is_paused(&env) {
            return Ok(0);
        }
        let lim = Self::deposit_limit_val(&env);
        if lim == 0 {
            return Ok(i128::MAX);
        }
        let ta = Self::compute_total_assets(&env)?;
        if lim <= ta {
            return Ok(0);
        }
        let eff_ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env);
        Self::shares_for(lim - ta, eff_ta, ts)
    }

    pub fn max_redeem(env: Env, user: Address) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        let shares = Self::get_shares(&env, &user);
        if shares <= 0 {
            return Ok(0);
        }
        let eff_ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env.clone());
        let liquid = Self::compute_total_assets(&env)?;
        let liquid_shares = Self::shares_for(liquid, eff_ta, ts)?;
        Ok(if shares < liquid_shares {
            shares
        } else {
            liquid_shares
        })
    }

    pub fn set_supply_queue(env: Env, queue: Vec<Address>) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        let list = Self::adapters(&env);
        for i in 0..queue.len() {
            let addr = queue.get(i).unwrap();
            let mut found = false;
            for j in 0..list.len() {
                if list.get(j).unwrap().adapter == addr {
                    found = true;
                    break;
                }
            }
            if !found {
                return Err(RouterError::AdapterNotFound);
            }
            for k in (i + 1)..queue.len() {
                if queue.get(k).unwrap() == addr {
                    return Err(RouterError::InvalidConfig);
                }
            }
        }
        let length = queue.len();
        env.storage().instance().set(&DataKey::SupplyQueue, &queue);
        Self::bump_instance(&env);
        SupplyQueueUpdated {
            curator: roles.curator,
            length,
        }
        .publish(&env);
        Ok(())
    }

    pub fn get_supply_queue(env: Env) -> Vec<Address> {
        env.storage()
            .instance()
            .get(&DataKey::SupplyQueue)
            .unwrap_or_else(|| Vec::new(&env))
    }

    pub fn lost_assets(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::LostAssets)
            .unwrap_or(0)
    }

    pub fn set_rebalance_cooldown(env: Env, cooldown_secs: u64) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if cooldown_secs > 86_400 {
            return Err(RouterError::InvalidConfig);
        }
        env.storage()
            .instance()
            .set(&DataKey::RebalanceCooldownSecs, &cooldown_secs);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn rebalance_cooldown(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::RebalanceCooldownSecs)
            .unwrap_or(0)
    }

    /// Returns the live utilization-tapered effective cap in stroops for `adapter`.
    pub fn get_dynamic_cap(env: Env, adapter: Address) -> Result<i128, RouterError> {
        let list = Self::adapters(&env);
        let ta = Self::compute_total_assets(&env)?;
        for i in 0..list.len() {
            let cfg = list.get(i).unwrap();
            if cfg.adapter == adapter {
                let m = YieldAdapterClient::new(&env, &adapter).metrics();
                return Self::dynamic_effective_cap(&cfg, m.utilization_bps, ta);
            }
        }
        Err(RouterError::AdapterNotFound)
    }

    /// Returns live dynamic target allocations in stroops across all active adapters based on APY, risk tier, utilization headroom, and dynamic caps.
    pub fn get_dynamic_targets(env: Env) -> Result<Vec<(Address, i128)>, RouterError> {
        let list = Self::adapters(&env);
        let ta = Self::compute_total_assets(&env)?;
        let buffer_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::IdleBufferBps)
            .unwrap_or(1_000);
        let deployable = ta.saturating_sub(
            ta.checked_mul(buffer_bps as i128)
                .ok_or(RouterError::Overflow)?
                / BPS_DENOM,
        );
        let mut caps: [i128; 12] = [0; 12];
        let mut weights: [i128; 12] = [0; 12];
        let mut sum_w: i128 = 0;
        let len = (list.len() as usize).min(12);
        for i in 0..len {
            let cfg = list.get(i as u32).unwrap();
            let m = YieldAdapterClient::new(&env, &cfg.adapter).metrics();
            let dcap = Self::dynamic_effective_cap(&cfg, m.utilization_bps, ta)?;
            caps[i] = dcap;
            if dcap > 0 {
                let w = ((Self::risk_adjusted_score(m.apy_bps, cfg.risk_tier)
                    * (BPS_DENOM - m.utilization_bps as i128).max(1))
                    / BPS_DENOM)
                    .max(1);
                weights[i] = w;
                sum_w = sum_w.checked_add(w).ok_or(RouterError::Overflow)?;
            }
        }
        let mut out = Vec::new(&env);
        for i in 0..len {
            let cfg = list.get(i as u32).unwrap();
            let target = if sum_w > 0 && weights[i] > 0 {
                (deployable * weights[i] / sum_w).min(caps[i])
            } else {
                0
            };
            out.push_back((cfg.adapter, target));
        }
        Ok(out)
    }

    pub fn set_group_cap(env: Env, group: Symbol, max_group_bps: u32) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if max_group_bps > 10_000 {
            return Err(RouterError::InvalidConfig);
        }
        // 0 means no limit. Under a timelock a group limit can only be added or tightened.
        let current = Self::group_cap_bps_val(&env, &group);
        if Self::timelock_seconds(env.clone()) > 0
            && current > 0
            && (max_group_bps == 0 || max_group_bps > current)
        {
            return Err(RouterError::TimelockRequired);
        }
        env.storage()
            .instance()
            .set(&DataKey::GroupCapBps(group.clone()), &max_group_bps);
        Self::bump_instance(&env);
        GroupCapUpdated {
            curator: roles.curator,
            group,
            max_group_bps,
        }
        .publish(&env);
        Ok(())
    }

    pub fn set_adapter_group(env: Env, adapter: Address, group: Symbol) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        let adapters = Self::adapters(&env);
        let mut found = false;
        for i in 0..adapters.len() {
            if adapters.get(i).unwrap().adapter == adapter {
                found = true;
                break;
            }
        }
        if !found {
            return Err(RouterError::AdapterNotFound);
        }
        // Moving a venue out of its group would lift that group's limit from it.
        if Self::timelock_seconds(env.clone()) > 0
            && Self::adapter_group_opt(&env, &adapter).is_some_and(|g| g != group)
        {
            return Err(RouterError::TimelockRequired);
        }
        env.storage()
            .instance()
            .set(&DataKey::AdapterGroup(adapter), &group);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn get_group_cap(env: Env, group: Symbol) -> u32 {
        Self::group_cap_bps_val(&env, &group)
    }

    pub(crate) fn start_rebalance_cooldown(env: &Env) -> Result<(), RouterError> {
        let cooldown: u64 = env
            .storage()
            .instance()
            .get(&DataKey::RebalanceCooldownSecs)
            .unwrap_or(0);
        let last: u64 = env
            .storage()
            .instance()
            .get(&DataKey::LastRebalanceTs)
            .unwrap_or(0);
        let now = env.ledger().timestamp();
        if cooldown > 0 && last > 0 && now < last.saturating_add(cooldown) {
            return Err(RouterError::CooldownActive);
        }
        env.storage()
            .instance()
            .set(&DataKey::LastRebalanceTs, &now);
        Ok(())
    }
}
