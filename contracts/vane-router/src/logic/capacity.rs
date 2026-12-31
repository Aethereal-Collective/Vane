//! Withdrawal order and group limits.

use crate::constants::BPS_DENOM;
use crate::contract::VaneRouter;
use crate::errors::RouterError;
use crate::interfaces::YieldAdapterClient;
use crate::keys::DataKey;
use crate::types::{AdapterConfig, AdapterStatus};
use soroban_sdk::{Address, Env, Vec};

impl VaneRouter {
    pub(crate) fn ordered_withdraw_adapters(env: &Env) -> Vec<AdapterConfig> {
        let list = Self::adapters(env);
        let queue: Vec<Address> = env
            .storage()
            .instance()
            .get(&DataKey::WithdrawQueue)
            .unwrap_or(Vec::new(env));
        if queue.is_empty() {
            return list;
        }
        let mut out = Vec::new(env);
        for qi in 0..queue.len() {
            let target = queue.get(qi).unwrap();
            for li in 0..list.len() {
                let cfg = list.get(li).unwrap();
                if cfg.adapter == target {
                    out.push_back(cfg);
                    break;
                }
            }
        }
        for li in 0..list.len() {
            let cfg = list.get(li).unwrap();
            let mut seen = false;
            for oi in 0..out.len() {
                if out.get(oi).unwrap().adapter == cfg.adapter {
                    seen = true;
                    break;
                }
            }
            if !seen {
                out.push_back(cfg);
            }
        }
        out
    }

    pub(crate) fn group_remaining_capacity_from_cached(
        env: &Env,
        adapter: &Address,
        total_assets: i128,
        list: &Vec<AdapterConfig>,
        cached: &[(u32, i128, u32, u32); 12],
        cached_len: usize,
    ) -> Result<i128, RouterError> {
        let Some(group) = Self::adapter_group_opt(env, adapter) else {
            return Ok(i128::MAX);
        };
        let cap_bps = Self::group_cap_bps_val(env, &group);
        if cap_bps == 0 {
            return Ok(i128::MAX);
        }
        let group_cap = total_assets
            .checked_mul(cap_bps as i128)
            .ok_or(RouterError::Overflow)?
            / BPS_DENOM;
        let mut group_used: i128 = 0;
        for pos in 0..cached_len {
            let (idx, real_assets, _, _) = cached[pos];
            let cfg = list.get(idx).unwrap();
            if let Some(g) = Self::adapter_group_opt(env, &cfg.adapter) {
                if g == group {
                    group_used = group_used
                        .checked_add(real_assets)
                        .ok_or(RouterError::Overflow)?;
                }
            }
        }
        if group_cap <= group_used {
            Ok(0)
        } else {
            Ok(group_cap - group_used)
        }
    }

    pub(crate) fn group_remaining_capacity_live(
        env: &Env,
        adapter: &Address,
        total_assets: i128,
    ) -> Result<i128, RouterError> {
        let Some(group) = Self::adapter_group_opt(env, adapter) else {
            return Ok(i128::MAX);
        };
        let cap_bps = Self::group_cap_bps_val(env, &group);
        if cap_bps == 0 {
            return Ok(i128::MAX);
        }
        let group_cap = total_assets
            .checked_mul(cap_bps as i128)
            .ok_or(RouterError::Overflow)?
            / BPS_DENOM;
        let list = Self::adapters(env);
        let mut group_used: i128 = 0;
        for i in 0..list.len() {
            let cfg = list.get(i).unwrap();
            if cfg.status == AdapterStatus::Active || cfg.status == AdapterStatus::WindDown {
                if let Some(g) = Self::adapter_group_opt(env, &cfg.adapter) {
                    if g == group {
                        let client = YieldAdapterClient::new(env, &cfg.adapter);
                        let bal = client.real_assets();
                        group_used = group_used.checked_add(bal).ok_or(RouterError::Overflow)?;
                    }
                }
            }
        }
        if group_cap <= group_used {
            Ok(0)
        } else {
            Ok(group_cap - group_used)
        }
    }
}
