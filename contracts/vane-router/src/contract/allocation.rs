//! Moving money between cash and venues.

use crate::constants::{BPS_DENOM, MAX_ADAPTERS};
use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::Rebalanced;
use crate::interfaces::YieldAdapterClient;
use crate::keys::DataKey;
use crate::types::{AdapterConfig, AdapterStatus};
use soroban_sdk::{contractimpl, Address, Env};

#[contractimpl]
impl VaneRouter {
    /// Allocator rebalances capital from one adapter to another strictly within Curator caps, utilization, and NAV slippage guards.
    pub fn rebalance(
        env: Env,
        from_adapter: Address,
        to_adapter: Address,
        amount: i128,
    ) -> Result<(), RouterError> {
        if Self::is_paused(&env) {
            return Err(RouterError::Paused);
        }
        let roles = Self::roles(&env)?;
        roles.allocator.require_auth();

        if from_adapter == to_adapter {
            return Err(RouterError::SameAdapter);
        }
        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }

        Self::run_nonreentrant(&env, || {
            Self::start_rebalance_cooldown(&env)?;
            Self::assert_oracle_healthy(&env)?;
            let (_, _, _, total_assets_before, _, _) = Self::internal_harvest(&env)?;

            let total_shares_before: i128 = env
                .storage()
                .instance()
                .get(&DataKey::TotalShares)
                .unwrap_or(0);
            let locked = Self::current_locked_profit(&env);
            let eff_before = if locked >= total_assets_before {
                0
            } else {
                total_assets_before - locked
            };
            Self::verify_price_within_anchor(&env, eff_before, total_shares_before)?;

            let list = Self::adapters(&env);
            let mut from_cfg: Option<AdapterConfig> = None;
            let mut to_cfg: Option<AdapterConfig> = None;
            for i in 0..list.len() {
                let cfg = list.get(i).unwrap();
                if cfg.adapter == from_adapter {
                    from_cfg = Some(cfg.clone());
                }
                if cfg.adapter == to_adapter {
                    to_cfg = Some(cfg.clone());
                }
            }

            let from = from_cfg.ok_or(RouterError::AdapterNotFound)?;
            let to = to_cfg.ok_or(RouterError::AdapterNotFound)?;

            if from.status == AdapterStatus::Impaired || from.status == AdapterStatus::Removed {
                return Err(RouterError::AdapterNotActive);
            }
            if to.status != AdapterStatus::Active {
                return Err(RouterError::AdapterNotActive);
            }

            let to_client = YieldAdapterClient::new(&env, &to_adapter);
            let to_metrics = to_client.metrics();
            if to_metrics.utilization_bps > to.max_util_bps {
                return Err(RouterError::UtilizationTooHigh);
            }

            let anchored = Self::anchor_first_total_assets(&env, total_assets_before);
            let cap_basis = if anchored > 0 && anchored < total_assets_before {
                anchored
            } else {
                total_assets_before
            };

            let remaining_cap = Self::adapter_remaining_capacity(&env, &to, cap_basis)?;
            if amount > remaining_cap {
                return Err(RouterError::CapExceeded);
            }
            let same_group = matches!(
                (
                    Self::adapter_group_opt(&env, &from_adapter),
                    Self::adapter_group_opt(&env, &to_adapter)
                ),
                (Some(fg), Some(tg)) if fg == tg
            );
            if !same_group {
                let group_rem = Self::group_remaining_capacity_live(&env, &to_adapter, cap_basis)?;
                if amount > group_rem {
                    return Err(RouterError::GroupCapExceeded);
                }
            }

            let bal_before = Self::raw_token_balance(&env)?;
            let from_client = YieldAdapterClient::new(&env, &from_adapter);
            from_client.withdraw(&amount);
            let bal_mid = Self::raw_token_balance(&env)?;
            let pulled = bal_mid
                .checked_sub(bal_before)
                .ok_or(RouterError::Overflow)?;
            Self::add_tracked_idle(&env, pulled)?;

            let deploy_amt = if pulled < amount { pulled } else { amount };
            if deploy_amt <= 0 {
                return Err(RouterError::SlippageExceeded);
            }

            let asset = Self::asset(&env)?;
            if !Self::exit_is_proven(&env, &to_adapter, deploy_amt)? {
                return Err(RouterError::ExitNotProven);
            }
            Self::authorize_token_transfer(&env, &asset, &to_adapter, deploy_amt);
            to_client.deposit(&deploy_amt);
            let bal_after = Self::raw_token_balance(&env)?;
            let spent = bal_mid
                .checked_sub(bal_after)
                .ok_or(RouterError::Overflow)?;
            Self::sub_tracked_idle(&env, spent)?;

            // Enforce NAV-loss / slippage guard across rebalance
            let total_assets_after = Self::compute_total_assets(&env)?;
            let max_slip_bps = Self::max_rebalance_slippage_bps(env.clone()) as i128;
            let min_allowed = total_assets_before
                .checked_mul(BPS_DENOM - max_slip_bps)
                .ok_or(RouterError::Overflow)?
                / BPS_DENOM;
            if total_assets_after < min_allowed {
                return Err(RouterError::SlippageExceeded);
            }
            Self::settle_loss(&env, total_assets_after);

            let ts = env.ledger().timestamp();
            Self::bump_instance(&env);

            Rebalanced {
                allocator: roles.allocator,
                from_adapter,
                to_adapter,
                amount: deploy_amt,
                timestamp: ts,
            }
            .publish(&env);
            Ok(())
        })
    }

    /// Allocator routes any excess idle liquidity across up to `max_hops` adapters.
    pub fn route_idle(env: Env, max_hops: u32) -> Result<u32, RouterError> {
        if Self::is_paused(&env) {
            return Err(RouterError::Paused);
        }
        let roles = Self::roles(&env)?;
        roles.allocator.require_auth();
        if max_hops == 0 {
            return Err(RouterError::InvalidAmount);
        }
        Self::run_nonreentrant(&env, || {
            Self::assert_oracle_healthy(&env)?;
            let (_, _, _, raw_total, cached, cached_len) = Self::internal_harvest(&env)?;
            let routed = Self::auto_route_idle(
                &env,
                raw_total,
                &cached,
                cached_len,
                max_hops.min(MAX_ADAPTERS),
                None,
            )?;
            Self::bump_instance(&env);
            Ok(routed)
        })
    }

    /// Allocator sends up to `max_amount` of excess cash to one venue, within its caps. With the exit guard on,
    /// the venue must first pass a rehearsed exit. Returns the amount sent; 0 with an `ExitRefused` event
    /// means the venue failed and the cash stayed put.
    pub fn route_to(env: Env, adapter: Address, max_amount: i128) -> Result<i128, RouterError> {
        if Self::is_paused(&env) {
            return Err(RouterError::Paused);
        }
        Self::roles(&env)?.allocator.require_auth();
        if max_amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        Self::run_nonreentrant(&env, || {
            Self::assert_oracle_healthy(&env)?;
            let (_, _, _, raw_total, cached, cached_len) = Self::internal_harvest(&env)?;
            let before = Self::idle_balance(&env)?;
            Self::auto_route_idle(
                &env,
                raw_total,
                &cached,
                cached_len,
                1,
                Some((adapter, max_amount)),
            )?;
            Self::bump_instance(&env);
            Ok(before - Self::idle_balance(&env)?)
        })
    }

    /// Public permissionless harvest that realizes accrued yield and mints High-Water Mark fees if share price hits a new high.
    pub fn harvest_and_accrue(env: Env) -> Result<i128, RouterError> {
        let (realized, _, _, _, _, _) =
            Self::run_nonreentrant(&env, || Self::internal_harvest(&env))?;
        Self::bump_instance(&env);
        Ok(realized)
    }
}
