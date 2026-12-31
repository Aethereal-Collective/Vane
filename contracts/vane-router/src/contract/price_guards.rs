//! Oracle guard settings and the share price anchor that pauses the vault on a sudden move.

use crate::constants::{BPS_DENOM, SCALE};
use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::{CircuitBreakerTripped, OracleGuardUpdated, PriceAnchorReset};
use crate::keys::DataKey;
use crate::types::OracleGuardConfig;
use soroban_sdk::{contractimpl, Env};

#[contractimpl]
impl VaneRouter {
    /// Curator configures the Reflector SEP-40 on-chain depeg/staleness guard (blocks deposits/rebalances on depeg, never exits).
    pub fn set_oracle_guard(env: Env, config: OracleGuardConfig) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if config.min_price_1e7 <= 0
            || config.max_price_1e7 < config.min_price_1e7
            || config.max_staleness_secs == 0
            || config.max_twap_deviation_bps > 2_000
            || config.max_oracle_divergence_bps > 2_000
        {
            return Err(RouterError::InvalidConfig);
        }
        env.storage().instance().set(&DataKey::OracleGuard, &config);
        Self::bump_instance(&env);
        OracleGuardUpdated {
            primary_oracle: config.primary_oracle,
            asset_symbol: config.asset_symbol,
            min_price_1e7: config.min_price_1e7,
            max_price_1e7: config.max_price_1e7,
        }
        .publish(&env);
        Ok(())
    }

    pub fn clear_oracle_guard(env: Env) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        env.storage().instance().remove(&DataKey::OracleGuard);
        Self::bump_instance(&env);
        Ok(())
    }

    /// Curator configures the maximum allowed share-price deviation (bps) before auto-pausing.
    pub fn set_max_price_deviation_bps(
        env: Env,
        max_deviation_bps: u32,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if !(10..=5_000).contains(&max_deviation_bps) {
            return Err(RouterError::InvalidConfig);
        }
        env.storage()
            .instance()
            .set(&DataKey::MaxPriceDeviationBps, &max_deviation_bps);
        Self::bump_instance(&env);
        Ok(())
    }

    /// Rolling Price Anchor guard: auto-pauses vault if share price deviates beyond threshold or drops <= 0.
    pub fn check_price_anchor(env: Env) -> Result<bool, RouterError> {
        let total_assets = Self::effective_total_assets(&env)?;
        let total_shares = Self::total_shares(env.clone());
        let current_price = Self::compute_share_price(total_assets, total_shares)?;
        let anchor: i128 = env
            .storage()
            .instance()
            .get(&DataKey::AnchorSharePrice)
            .unwrap_or(SCALE);
        let max_dev_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::MaxPriceDeviationBps)
            .unwrap_or(500);

        if current_price <= 0 || anchor <= 0 {
            env.storage().instance().set(&DataKey::Paused, &true);
            CircuitBreakerTripped {
                anchor_price: anchor,
                observed_price: current_price,
                max_deviation_bps: max_dev_bps,
            }
            .publish(&env);
            Self::bump_instance(&env);
            return Ok(false);
        }

        let diff = if current_price >= anchor {
            current_price - anchor
        } else {
            anchor - current_price
        };
        let dev_bps = diff.checked_mul(BPS_DENOM).ok_or(RouterError::Overflow)? / anchor;

        if dev_bps > max_dev_bps as i128 {
            env.storage().instance().set(&DataKey::Paused, &true);
            CircuitBreakerTripped {
                anchor_price: anchor,
                observed_price: current_price,
                max_deviation_bps: max_dev_bps,
            }
            .publish(&env);
            Self::bump_instance(&env);
            return Ok(false);
        }

        let now_ts = env.ledger().timestamp();
        let last_roll_ts: u64 = env
            .storage()
            .instance()
            .get(&DataKey::LastAnchorRollTs)
            .unwrap_or(0);
        if now_ts >= last_roll_ts.saturating_add(3_600) {
            env.storage()
                .instance()
                .set(&DataKey::AnchorSharePrice, &current_price);
            env.storage()
                .instance()
                .set(&DataKey::LastAnchorRollTs, &now_ts);
        }
        Self::bump_instance(&env);
        Ok(true)
    }

    /// Guardian resets the price anchor while paused after a verified loss/impairment recovery.
    pub fn reset_price_anchor(env: Env) -> Result<i128, RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        if !Self::is_paused(&env) {
            return Err(RouterError::InvalidConfig);
        }
        let ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env.clone());
        let price = Self::compute_share_price(ta, ts)?;
        if price <= 0 {
            return Err(RouterError::InvalidConfig);
        }
        env.storage()
            .instance()
            .set(&DataKey::AnchorSharePrice, &price);
        env.storage()
            .instance()
            .set(&DataKey::LastAnchorRollTs, &env.ledger().timestamp());
        Self::bump_instance(&env);
        PriceAnchorReset {
            guardian: roles.guardian,
            new_anchor_price: price,
        }
        .publish(&env);
        Ok(price)
    }
}
