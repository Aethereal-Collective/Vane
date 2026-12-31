//! SEP-56 read-only views and previews.

use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use soroban_sdk::{contractimpl, Address, Env};

#[contractimpl]
impl VaneRouter {
    // --- SEP-56 read-only views ---

    pub fn query_asset(env: Env) -> Result<Address, RouterError> {
        Self::asset(&env)
    }

    pub fn total_supply(env: Env) -> i128 {
        Self::total_shares(env)
    }

    /// Rounds down. Zero converts to zero.
    pub fn convert_to_shares(env: Env, assets: i128) -> Result<i128, RouterError> {
        if assets == 0 {
            return Ok(0);
        }
        Self::preview_deposit(env, assets)
    }

    /// Rounds down. Zero converts to zero.
    pub fn convert_to_assets(env: Env, shares: i128) -> Result<i128, RouterError> {
        if shares == 0 {
            return Ok(0);
        }
        Self::preview_redeem(env, shares)
    }

    pub fn preview_deposit(env: Env, assets: i128) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        if assets <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env);
        Self::shares_for(assets, ta, ts)
    }

    pub fn preview_redeem(env: Env, shares: i128) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        if shares <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env);
        Self::assets_for(shares, ta, ts)
    }

    pub fn preview_mint(env: Env, shares: i128) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        if shares <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env);
        Self::convert_to_assets_ceil(shares, ta, ts)
    }

    pub fn preview_withdraw(env: Env, assets: i128) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        if assets <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env);
        Self::convert_to_shares_ceil(assets, ta, ts)
    }
}
