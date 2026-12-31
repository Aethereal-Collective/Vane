//! Share price and share conversion math.

use crate::constants::{SCALE, VIRTUAL_OFFSET};
use crate::contract::VaneRouter;
use crate::errors::RouterError;
use crate::interfaces::YieldAdapterClient;
use crate::types::AdapterStatus;
use soroban_sdk::Env;

impl VaneRouter {
    /// Computes live NAV across idle vault balance + non-impaired adapters.
    /// Impaired/Removed adapters are explicitly excluded from active NAV (safe offboarding).
    pub(crate) fn compute_total_assets(env: &Env) -> Result<i128, RouterError> {
        let mut total = Self::idle_balance(env)?;
        let list = Self::adapters(env);
        for i in 0..list.len() {
            let cfg = list.get(i).unwrap();
            if cfg.status == AdapterStatus::Active || cfg.status == AdapterStatus::WindDown {
                let client = YieldAdapterClient::new(env, &cfg.adapter);
                let adapter_assets = client.real_assets();
                total = total
                    .checked_add(adapter_assets)
                    .ok_or(RouterError::Overflow)?;
            }
        }
        Ok(total)
    }

    pub(crate) fn compute_share_price(
        total_assets: i128,
        total_shares: i128,
    ) -> Result<i128, RouterError> {
        let num = total_assets
            .checked_add(VIRTUAL_OFFSET)
            .and_then(|v| v.checked_mul(SCALE))
            .ok_or(RouterError::Overflow)?;
        let den = total_shares
            .checked_add(VIRTUAL_OFFSET)
            .ok_or(RouterError::Overflow)?;
        Ok(num / den)
    }

    pub(crate) fn shares_for(
        assets: i128,
        total_assets: i128,
        total_shares: i128,
    ) -> Result<i128, RouterError> {
        let num = assets
            .checked_mul(
                total_shares
                    .checked_add(VIRTUAL_OFFSET)
                    .ok_or(RouterError::Overflow)?,
            )
            .ok_or(RouterError::Overflow)?;
        let den = total_assets
            .checked_add(VIRTUAL_OFFSET)
            .ok_or(RouterError::Overflow)?;
        Ok(num / den)
    }

    pub(crate) fn assets_for(
        shares: i128,
        total_assets: i128,
        total_shares: i128,
    ) -> Result<i128, RouterError> {
        let num = shares
            .checked_mul(
                total_assets
                    .checked_add(VIRTUAL_OFFSET)
                    .ok_or(RouterError::Overflow)?,
            )
            .ok_or(RouterError::Overflow)?;
        let den = total_shares
            .checked_add(VIRTUAL_OFFSET)
            .ok_or(RouterError::Overflow)?;
        // Below a price of 1 the virtual offset would promise the last holder more than the vault has.
        Ok((num / den).min(total_assets))
    }

    pub(crate) fn div_ceil_pos(num: i128, den: i128) -> Result<i128, RouterError> {
        if num <= 0 || den <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let adjusted = num.checked_add(den - 1).ok_or(RouterError::Overflow)?;
        Ok(adjusted / den)
    }

    pub(crate) fn convert_to_shares_ceil(
        assets: i128,
        total_assets: i128,
        total_shares: i128,
    ) -> Result<i128, RouterError> {
        let num = assets
            .checked_mul(
                total_shares
                    .checked_add(VIRTUAL_OFFSET)
                    .ok_or(RouterError::Overflow)?,
            )
            .ok_or(RouterError::Overflow)?;
        let den = total_assets
            .checked_add(VIRTUAL_OFFSET)
            .ok_or(RouterError::Overflow)?;
        Self::div_ceil_pos(num, den)
    }

    pub(crate) fn convert_to_assets_ceil(
        shares: i128,
        total_assets: i128,
        total_shares: i128,
    ) -> Result<i128, RouterError> {
        let num = shares
            .checked_mul(
                total_assets
                    .checked_add(VIRTUAL_OFFSET)
                    .ok_or(RouterError::Overflow)?,
            )
            .ok_or(RouterError::Overflow)?;
        let den = total_shares
            .checked_add(VIRTUAL_OFFSET)
            .ok_or(RouterError::Overflow)?;
        Self::div_ceil_pos(num, den)
    }
}
