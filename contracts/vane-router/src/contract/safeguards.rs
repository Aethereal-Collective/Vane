//! Flash-deposit anchor, abdication, yield ceiling and exit floor.

use crate::constants::{BPS_DENOM, MAX_MAX_RATE_BPS};
use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::{MaxRateUpdated, MinExitUpdated, SelectorAbdicatedEvent};
use crate::interfaces::YieldAdapterClient;
use crate::keys::DataKey;
use crate::types::ExitLeg;
use soroban_sdk::{contractimpl, Address, Env, Symbol};

#[contractimpl]
impl VaneRouter {
    // --- Morpho Vault V2 Primitives: firstTotalAssets, abdicate, maxRate ---

    pub(crate) fn anchor_first_total_assets(env: &Env, current_total_assets: i128) -> i128 {
        let seq = env.ledger().sequence();
        if let Some((stored_seq, stored_assets)) = env
            .storage()
            .instance()
            .get::<_, (u32, i128)>(&DataKey::FirstTotalAssets)
        {
            if stored_seq == seq && stored_assets > 0 {
                return stored_assets;
            }
        }
        if current_total_assets > 0 {
            env.storage()
                .instance()
                .set(&DataKey::FirstTotalAssets, &(seq, current_total_assets));
        }
        current_total_assets
    }

    pub fn first_total_assets(env: Env) -> i128 {
        let seq = env.ledger().sequence();
        if let Some((stored_seq, stored_assets)) = env
            .storage()
            .instance()
            .get::<_, (u32, i128)>(&DataKey::FirstTotalAssets)
        {
            if stored_seq == seq {
                return stored_assets;
            }
        }
        0
    }

    pub(crate) fn assert_not_abdicated(env: &Env, selector: Symbol) -> Result<(), RouterError> {
        let abdicated: bool = env
            .storage()
            .instance()
            .get(&DataKey::Abdicated(selector))
            .unwrap_or(false);
        if abdicated {
            return Err(RouterError::SelectorAbdicated);
        }
        Ok(())
    }

    pub fn abdicate(env: Env, selector: Symbol) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::Abdicated(selector.clone()), &true);
        Self::bump_instance(&env);
        SelectorAbdicatedEvent {
            selector,
            by: roles.owner,
        }
        .publish(&env);
        Ok(())
    }

    pub fn is_abdicated(env: Env, selector: Symbol) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::Abdicated(selector))
            .unwrap_or(false)
    }

    pub fn set_max_rate_bps(env: Env, max_rate_bps: u32) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        Self::assert_not_abdicated(&env, Symbol::new(&env, "max_rate"))?;
        if max_rate_bps > MAX_MAX_RATE_BPS {
            return Err(RouterError::InvalidConfig);
        }
        env.storage()
            .instance()
            .set(&DataKey::MaxRateBps, &max_rate_bps);
        env.storage()
            .instance()
            .set(&DataKey::LastRateAccrualTs, &env.ledger().timestamp());
        Self::bump_instance(&env);
        MaxRateUpdated { max_rate_bps }.publish(&env);
        Ok(())
    }

    /// Curator sets the share of a position that a rehearsed exit must return before a venue gets money.
    /// Once a timelock is active the floor can only be raised.
    pub fn set_min_exit_bps(env: Env, min_exit_bps: u32) -> Result<(), RouterError> {
        Self::roles(&env)?.curator.require_auth();
        if min_exit_bps > BPS_DENOM as u32 {
            return Err(RouterError::InvalidConfig);
        }
        if min_exit_bps < Self::min_exit_bps(env.clone()) && Self::timelock_seconds(env.clone()) > 0
        {
            return Err(RouterError::TimelockRequired);
        }
        env.storage()
            .instance()
            .set(&DataKey::MinExitBps, &min_exit_bps);
        Self::bump_instance(&env);
        MinExitUpdated { min_exit_bps }.publish(&env);
        Ok(())
    }

    pub fn min_exit_bps(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::MinExitBps)
            .unwrap_or(0)
    }

    /// Rehearses a full exit from one venue: what the vault books there, and what comes back right now.
    /// Anyone can simulate it. No state changes, because the rehearsal is rolled back.
    pub fn exit_leg(env: Env, adapter: Address) -> Result<ExitLeg, RouterError> {
        Self::run_nonreentrant(&env, || {
            if !Self::adapters(&env)
                .iter()
                .any(|cfg| cfg.adapter == adapter)
            {
                return Err(RouterError::AdapterNotFound);
            }
            let claimed = match YieldAdapterClient::new(&env, &adapter).try_real_assets() {
                Ok(Ok(v)) => v,
                _ => 0,
            };
            let recoverable_bps = Self::rehearse_exit(&env, &adapter, 0)?;
            Ok(ExitLeg {
                claimed,
                recoverable: claimed
                    .checked_mul(recoverable_bps as i128)
                    .ok_or(RouterError::Overflow)?
                    / BPS_DENOM,
                recoverable_bps,
                adapter,
            })
        })
    }

    pub fn max_rate_bps(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::MaxRateBps)
            .unwrap_or(0)
    }
}
