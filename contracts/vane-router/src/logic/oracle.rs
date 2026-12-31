//! Oracle price checks.

use crate::constants::BPS_DENOM;
use crate::contract::VaneRouter;
use crate::errors::RouterError;
use crate::interfaces::ReflectorClient;
use crate::keys::DataKey;
use crate::types::{OracleAsset, OracleGuardConfig, OracleHealth};
use soroban_sdk::Env;

impl VaneRouter {
    pub(crate) fn scale_price_to_1e7(price: i128, decimals: u32) -> Result<i128, RouterError> {
        if price <= 0 {
            return Err(RouterError::OracleStale);
        }
        if decimals == 7 {
            return Ok(price);
        }
        if decimals > 7 {
            let exp = decimals - 7;
            if exp > 18 {
                return Err(RouterError::Overflow);
            }
            let div = 10i128.pow(exp);
            Ok(price / div)
        } else {
            let exp = 7 - decimals;
            if exp > 18 {
                return Err(RouterError::Overflow);
            }
            let mul = 10i128.pow(exp);
            price.checked_mul(mul).ok_or(RouterError::Overflow)
        }
    }

    pub(crate) fn eval_oracle_health(
        env: &Env,
        cfg: &OracleGuardConfig,
    ) -> Result<OracleHealth, RouterError> {
        let primary = ReflectorClient::new(env, &cfg.primary_oracle);
        let dec = primary.decimals();
        let asset = OracleAsset::Other(cfg.asset_symbol.clone());
        let spot = primary.lastprice(&asset).ok_or(RouterError::OracleStale)?;
        let spot_1e7 = Self::scale_price_to_1e7(spot.price, dec)?;
        let now = env.ledger().timestamp();
        if now.saturating_sub(spot.timestamp) > cfg.max_staleness_secs {
            return Err(RouterError::OracleStale);
        }
        if spot_1e7 < cfg.min_price_1e7 || spot_1e7 > cfg.max_price_1e7 {
            return Err(RouterError::OracleDepeg);
        }

        let twap_1e7 = match primary.prices(&asset, &5u32) {
            Some(list) if !list.is_empty() => {
                let mut sum: i128 = 0;
                let mut cnt: i128 = 0;
                for i in 0..list.len() {
                    let item = list.get(i).unwrap();
                    if item.price > 0 {
                        sum = sum
                            .checked_add(Self::scale_price_to_1e7(item.price, dec)?)
                            .ok_or(RouterError::Overflow)?;
                        cnt += 1;
                    }
                }
                if cnt > 0 {
                    sum / cnt
                } else {
                    spot_1e7
                }
            }
            _ => spot_1e7,
        };

        if twap_1e7 <= 0 {
            return Err(RouterError::OracleStale);
        }
        let twap_diff = (spot_1e7 - twap_1e7).abs();
        let twap_dev_bps = twap_diff
            .checked_mul(BPS_DENOM)
            .ok_or(RouterError::Overflow)?
            / twap_1e7;
        if twap_dev_bps > cfg.max_twap_deviation_bps as i128 {
            return Err(RouterError::OracleDivergence);
        }

        if let Some(sec_addr) = cfg.secondary_oracle.clone() {
            let sec = ReflectorClient::new(env, &sec_addr);
            let sec_dec = sec.decimals();
            let sec_spot = sec.lastprice(&asset).ok_or(RouterError::OracleStale)?;
            if now.saturating_sub(sec_spot.timestamp) > cfg.max_staleness_secs {
                return Err(RouterError::OracleStale);
            }
            let sec_1e7 = Self::scale_price_to_1e7(sec_spot.price, sec_dec)?;
            if sec_1e7 < cfg.min_price_1e7 || sec_1e7 > cfg.max_price_1e7 {
                return Err(RouterError::OracleDepeg);
            }
            let cross_diff = (spot_1e7 - sec_1e7).abs();
            let cross_bps = cross_diff
                .checked_mul(BPS_DENOM)
                .ok_or(RouterError::Overflow)?
                / spot_1e7;
            if cross_bps > cfg.max_oracle_divergence_bps as i128 {
                return Err(RouterError::OracleDivergence);
            }
        }

        Ok(OracleHealth {
            spot_price_1e7: spot_1e7,
            twap_price_1e7: twap_1e7,
            timestamp: spot.timestamp,
            healthy: true,
        })
    }

    pub(crate) fn assert_oracle_healthy(env: &Env) -> Result<(), RouterError> {
        let cfg: Option<OracleGuardConfig> = env.storage().instance().get(&DataKey::OracleGuard);
        if let Some(c) = cfg {
            let _ = Self::eval_oracle_health(env, &c)?;
        }
        Ok(())
    }
}
