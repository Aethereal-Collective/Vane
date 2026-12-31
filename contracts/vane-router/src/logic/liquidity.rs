//! Reading venue balances and pulling cash from them.

use crate::contract::VaneRouter;
use crate::errors::RouterError;
use crate::interfaces::YieldAdapterClient;
use crate::types::AdapterStatus;
use soroban_sdk::Env;

impl VaneRouter {
    /// Cash plus every venue that answers. Isolating a venue must work while another one is down too.
    pub(crate) fn readable_total_assets(env: &Env) -> Result<i128, RouterError> {
        let mut total = Self::idle_balance(env)?;
        for cfg in Self::adapters(env).iter() {
            if cfg.status == AdapterStatus::Active || cfg.status == AdapterStatus::WindDown {
                if let Ok(Ok(bal)) = YieldAdapterClient::new(env, &cfg.adapter).try_real_assets() {
                    total = total.checked_add(bal).ok_or(RouterError::Overflow)?;
                }
            }
        }
        Ok(total)
    }

    /// Pulls cash from the venues until the vault holds `need`. The second pass asks for 5% extra to cover a
    /// venue that paid short; what is left over stays in the vault as cash.
    pub(crate) fn pull_from_venues(env: &Env, need: i128) -> Result<(), RouterError> {
        let mut shortfall = need - Self::idle_balance(env)?;
        if shortfall <= 0 {
            return Ok(());
        }
        let list = Self::ordered_withdraw_adapters(env);
        for pass in 0..2i128 {
            for cfg in list.iter() {
                if shortfall <= 0 {
                    return Ok(());
                }
                if cfg.status != AdapterStatus::Active && cfg.status != AdapterStatus::WindDown {
                    continue;
                }
                let client = YieldAdapterClient::new(env, &cfg.adapter);
                let Ok(Ok(adapter_bal)) = client.try_real_assets() else {
                    continue;
                };
                if adapter_bal <= 0 {
                    continue;
                }
                let bal_before = Self::raw_token_balance(env)?;
                let ask = shortfall + pass * (shortfall / 20 + 1);
                if client.try_withdraw(&adapter_bal.min(ask)).is_err() {
                    continue;
                }
                let got = Self::raw_token_balance(env)?
                    .checked_sub(bal_before)
                    .ok_or(RouterError::Overflow)?;
                Self::add_tracked_idle(env, got)?;
                shortfall -= got;
            }
        }
        if shortfall > 0 {
            return Err(RouterError::InsufficientLiquidity);
        }
        Ok(())
    }

    pub(crate) fn effective_total_assets(env: &Env) -> Result<i128, RouterError> {
        let raw = Self::compute_total_assets(env)?;
        let locked = Self::current_locked_profit(env);
        if locked >= raw {
            Ok(0)
        } else {
            Ok(raw - locked)
        }
    }
}
