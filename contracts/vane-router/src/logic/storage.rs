//! Storage lifetime and configuration reads.

use crate::constants::{
    INSTANCE_TTL_EXTEND, INSTANCE_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND, PERSISTENT_TTL_THRESHOLD,
};
use crate::contract::VaneRouter;
use crate::errors::RouterError;
use crate::keys::DataKey;
use crate::types::{AdapterConfig, Roles};
use soroban_sdk::{Address, Env, Symbol, Vec};

impl VaneRouter {
    pub(crate) fn bump_instance(env: &Env) {
        let max_ttl = env.storage().max_ttl();
        let ext = INSTANCE_TTL_EXTEND.min(max_ttl);
        let thr = INSTANCE_TTL_THRESHOLD.min(ext);
        env.storage().instance().extend_ttl(thr, ext);
    }

    pub(crate) fn bump_persistent(env: &Env, key: &DataKey) {
        let max_ttl = env.storage().max_ttl();
        let ext = PERSISTENT_TTL_EXTEND.min(max_ttl);
        let thr = PERSISTENT_TTL_THRESHOLD.min(ext);
        env.storage().persistent().extend_ttl(key, thr, ext);
    }

    pub(crate) fn roles(env: &Env) -> Result<Roles, RouterError> {
        env.storage()
            .instance()
            .get(&DataKey::Roles)
            .ok_or(RouterError::NotInitialized)
    }

    pub(crate) fn asset(env: &Env) -> Result<Address, RouterError> {
        env.storage()
            .instance()
            .get(&DataKey::Asset)
            .ok_or(RouterError::NotInitialized)
    }

    pub(crate) fn adapters(env: &Env) -> Vec<AdapterConfig> {
        env.storage()
            .instance()
            .get(&DataKey::Adapters)
            .unwrap_or(Vec::new(env))
    }

    pub(crate) fn set_adapters(env: &Env, list: &Vec<AdapterConfig>) {
        env.storage().instance().set(&DataKey::Adapters, list);
    }

    pub(crate) fn is_paused(env: &Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::Paused)
            .unwrap_or(false)
    }

    pub(crate) fn deposit_limit_val(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::DepositLimit)
            .unwrap_or(0)
    }

    pub(crate) fn adapter_group_opt(env: &Env, adapter: &Address) -> Option<Symbol> {
        env.storage()
            .instance()
            .get(&DataKey::AdapterGroup(adapter.clone()))
    }

    pub(crate) fn group_cap_bps_val(env: &Env, group: &Symbol) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::GroupCapBps(group.clone()))
            .unwrap_or(0)
    }
}
