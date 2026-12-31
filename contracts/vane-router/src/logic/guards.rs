//! Tracked cash, the reentrancy lock and the share price anchor.

use crate::constants::{BPS_DENOM, SCALE};
use crate::contract::VaneRouter;
use crate::errors::RouterError;
use crate::keys::DataKey;
use soroban_sdk::Env;

impl VaneRouter {
    pub(crate) fn add_tracked_idle(env: &Env, delta: i128) -> Result<(), RouterError> {
        if delta < 0 {
            return Err(RouterError::InvalidAmount);
        }
        if delta == 0 {
            return Ok(());
        }
        let prev: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TrackedIdleAssets)
            .unwrap_or(0);
        let next = prev.checked_add(delta).ok_or(RouterError::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::TrackedIdleAssets, &next);
        Ok(())
    }

    pub(crate) fn sub_tracked_idle(env: &Env, delta: i128) -> Result<(), RouterError> {
        if delta < 0 {
            return Err(RouterError::InvalidAmount);
        }
        if delta == 0 {
            return Ok(());
        }
        let prev: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TrackedIdleAssets)
            .unwrap_or(0);
        let next = prev
            .checked_sub(delta)
            .ok_or(RouterError::InsufficientLiquidity)?;
        env.storage()
            .instance()
            .set(&DataKey::TrackedIdleAssets, &next);
        Ok(())
    }

    pub(crate) fn require_not_reentrant(env: &Env) -> Result<(), RouterError> {
        let locked: bool = env
            .storage()
            .instance()
            .get(&DataKey::ReentrancyLock)
            .unwrap_or(false);
        if locked {
            return Err(RouterError::Reentrancy);
        }
        Ok(())
    }

    pub(crate) fn run_nonreentrant<T, F: FnOnce() -> Result<T, RouterError>>(
        env: &Env,
        f: F,
    ) -> Result<T, RouterError> {
        let locked: bool = env
            .storage()
            .instance()
            .get(&DataKey::ReentrancyLock)
            .unwrap_or(false);
        if locked {
            return Err(RouterError::Reentrancy);
        }
        env.storage()
            .instance()
            .set(&DataKey::ReentrancyLock, &true);
        let res = f();
        env.storage()
            .instance()
            .set(&DataKey::ReentrancyLock, &false);
        res
    }

    pub(crate) fn verify_price_within_anchor(
        env: &Env,
        total_assets: i128,
        total_shares: i128,
    ) -> Result<(), RouterError> {
        if total_shares == 0 {
            return Ok(());
        }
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
            return Err(RouterError::PriceDeviationExceeded);
        }
        let diff = if current_price >= anchor {
            current_price - anchor
        } else {
            anchor - current_price
        };
        let dev_bps = diff.checked_mul(BPS_DENOM).ok_or(RouterError::Overflow)? / anchor;
        if dev_bps > max_dev_bps as i128 {
            return Err(RouterError::PriceDeviationExceeded);
        }
        Ok(())
    }
}
