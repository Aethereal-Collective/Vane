//! Read-only balances and totals.

use crate::constants::SCALE;
use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::keys::DataKey;
use crate::types::{
    AdapterConfig, OracleGuardConfig, OracleHealth, Roles, UserPosition, VaultState,
};
use soroban_sdk::{contractimpl, Address, BytesN, Env, Vec};

#[contractimpl]
impl VaneRouter {
    // --- Read-only getters ---

    pub fn oracle_guard(env: Env) -> Option<OracleGuardConfig> {
        env.storage().instance().get(&DataKey::OracleGuard)
    }

    pub fn check_oracle_health(env: Env) -> Result<OracleHealth, RouterError> {
        let cfg: OracleGuardConfig = env
            .storage()
            .instance()
            .get(&DataKey::OracleGuard)
            .ok_or(RouterError::NotInitialized)?;
        Self::eval_oracle_health(&env, &cfg)
    }

    pub fn muxed_owner(env: Env, muxed_id: u64) -> Option<Address> {
        let key = DataKey::MuxedOwner(muxed_id);
        env.storage().persistent().get(&key)
    }

    pub fn quarantined_balance(env: Env, muxed_id: u64) -> i128 {
        let key = DataKey::QuarantinedDeposit(muxed_id);
        env.storage().persistent().get(&key).unwrap_or(0)
    }

    pub fn quarantine_total(env: Env) -> i128 {
        Self::quarantine_total_val(&env)
    }

    pub fn total_assets(env: Env) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        Self::compute_total_assets(&env)
    }

    pub fn total_shares(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::TotalShares)
            .unwrap_or(0)
    }

    pub fn share_price(env: Env) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        let ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env);
        Self::compute_share_price(ta, ts)
    }

    pub fn high_water_mark(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::HighWaterMark)
            .unwrap_or(SCALE)
    }

    pub fn balance_of(env: Env, user: Address) -> i128 {
        Self::get_shares(&env, &user)
    }

    pub fn partner_volume(env: Env, partner_id: u32) -> i128 {
        let key = DataKey::PartnerVolume(partner_id);
        let vol: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        if vol > 0 {
            Self::bump_persistent(&env, &key);
        }
        vol
    }

    pub fn muxed_volume(env: Env, muxed_id: u64) -> i128 {
        let key = DataKey::MuxedVolume(muxed_id);
        let vol: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        if vol > 0 {
            Self::bump_persistent(&env, &key);
        }
        vol
    }

    pub fn guardian_pq_key(env: Env) -> Option<BytesN<1952>> {
        env.storage().instance().get(&DataKey::GuardianPqKey)
    }

    pub fn guardian_pq_nonce(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::GuardianPqNonce)
            .unwrap_or(0)
    }

    pub fn get_user_position(env: Env, user: Address) -> Result<UserPosition, RouterError> {
        Self::require_not_reentrant(&env)?;
        let shares = Self::get_shares(&env, &user);
        let pending_redeem_shares = Self::get_pending_redeem(&env, &user);
        let cost_basis_assets = Self::get_cost_basis(&env, &user);
        let total_user_shares = shares
            .checked_add(pending_redeem_shares)
            .ok_or(RouterError::Overflow)?;
        let current_value_assets = if total_user_shares > 0 {
            let ta = Self::effective_total_assets(&env)?;
            let ts = Self::total_shares(env.clone());
            Self::assets_for(total_user_shares, ta, ts)?
        } else {
            0
        };
        let unrealized_pnl_assets = current_value_assets
            .checked_sub(cost_basis_assets)
            .ok_or(RouterError::Overflow)?;
        Ok(UserPosition {
            shares,
            pending_redeem_shares,
            cost_basis_assets,
            current_value_assets,
            unrealized_pnl_assets,
        })
    }

    /// Curator configures the maximum allowed share-price deviation (bps) before auto-pausing.

    pub fn get_adapters(env: Env) -> Vec<AdapterConfig> {
        Self::adapters(&env)
    }

    pub fn get_roles(env: Env) -> Result<Roles, RouterError> {
        Self::roles(&env)
    }

    pub fn get_vault_state(env: Env) -> Result<VaultState, RouterError> {
        Self::require_not_reentrant(&env)?;
        let total_assets = Self::compute_total_assets(&env)?;
        let effective_assets = Self::effective_total_assets(&env)?;
        let idle_assets = Self::idle_balance(&env)?;
        let total_shares = Self::total_shares(env.clone());
        let share_price = Self::compute_share_price(effective_assets, total_shares)?;
        Ok(VaultState {
            asset: Self::asset(&env)?,
            paused: Self::is_paused(&env),
            total_assets,
            idle_assets,
            total_shares,
            share_price,
            high_water_mark: Self::high_water_mark(env.clone()),
            performance_fee_bps: env
                .storage()
                .instance()
                .get(&DataKey::PerformanceFeeBps)
                .unwrap_or(1_000),
            idle_buffer_bps: env
                .storage()
                .instance()
                .get(&DataKey::IdleBufferBps)
                .unwrap_or(1_000),
            adapter_count: Self::adapters(&env).len(),
            total_fees_minted: env
                .storage()
                .instance()
                .get(&DataKey::TotalFeesMinted)
                .unwrap_or(0),
            last_rebalance_ts: env
                .storage()
                .instance()
                .get(&DataKey::LastRebalanceTs)
                .unwrap_or(0),
        })
    }
}
