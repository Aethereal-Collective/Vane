//! Moving money from a venue back to cash.

use crate::constants::BPS_DENOM;
use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::ForceDeallocated;
use crate::interfaces::YieldAdapterClient;
use crate::keys::DataKey;
use crate::types::{AdapterConfig, AdapterStatus};
use soroban_sdk::{contractimpl, Address, Env};

#[contractimpl]
impl VaneRouter {
    /// The allocator may move any amount back to cash.
    /// Morpho-V2-style permissionless deallocation from WindDown, over-utilized, or buffer-starved adapters back into vault idle.
    pub fn force_deallocate(
        env: Env,
        caller: Address,
        adapter: Address,
        amount: i128,
    ) -> Result<i128, RouterError> {
        caller.require_auth();
        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        Self::run_nonreentrant(&env, || {
            let list = Self::adapters(&env);
            let mut target_cfg: Option<AdapterConfig> = None;
            for i in 0..list.len() {
                let cfg = list.get(i).unwrap();
                if cfg.adapter == adapter {
                    target_cfg = Some(cfg);
                    break;
                }
            }
            let cfg = target_cfg.ok_or(RouterError::AdapterNotFound)?;
            if cfg.status != AdapterStatus::Active && cfg.status != AdapterStatus::WindDown {
                return Err(RouterError::AdapterNotActive);
            }

            let client = YieldAdapterClient::new(&env, &adapter);
            let metrics = client.metrics();
            let idle = Self::idle_balance(&env)?;
            let ta = Self::compute_total_assets(&env)?;
            let buffer_bps: u32 = env
                .storage()
                .instance()
                .get(&DataKey::IdleBufferBps)
                .unwrap_or(1_000);
            let target_buffer = ta
                .checked_mul(buffer_bps as i128)
                .ok_or(RouterError::Overflow)?
                / BPS_DENOM;

            // Leaving an AMM venue is a swap. If anyone could trigger it, they could first move the pool against us.
            let is_allocator = caller == Self::roles(&env)?.allocator;
            if cfg.risk_tier >= 3 && !is_allocator {
                return Err(RouterError::DeallocateNotPermitted);
            }

            let is_winddown_or_overutil =
                cfg.status == AdapterStatus::WindDown || metrics.utilization_bps > cfg.max_util_bps;
            let deficit = target_buffer.saturating_sub(idle);
            // Beyond refilling cash, this is the first half of a rebalance: `rebalance` itself does not fit in one
            // transaction on a vault with many venues. It gets the same cooldown and loss limit.
            let is_move = !is_winddown_or_overutil && amount > deficit && is_allocator;
            if !is_winddown_or_overutil && deficit <= 0 && !is_move {
                return Err(RouterError::DeallocateNotPermitted);
            }
            if is_move {
                Self::start_rebalance_cooldown(&env)?;
            }

            let mut pull = if metrics.real_assets < amount {
                metrics.real_assets
            } else {
                amount
            };
            if !is_winddown_or_overutil && !is_move {
                pull = pull.min(deficit);
            }
            if pull <= 0 {
                return Err(RouterError::InsufficientLiquidity);
            }
            let bal_before = Self::raw_token_balance(&env)?;
            client.withdraw(&pull);
            let bal_after = Self::raw_token_balance(&env)?;
            let received = bal_after
                .checked_sub(bal_before)
                .ok_or(RouterError::Overflow)?;
            // Anyone may call this, so only the allocator may accept a larger loss than a rebalance would.
            let lost = metrics.real_assets - client.real_assets() - received;
            if lost > pull * Self::max_rebalance_slippage_bps(env.clone()) as i128 / BPS_DENOM
                && (is_move || !is_allocator)
            {
                return Err(RouterError::SlippageExceeded);
            }
            Self::add_tracked_idle(&env, received)?;
            Self::bump_instance(&env);

            ForceDeallocated {
                caller,
                adapter,
                amount: received,
            }
            .publish(&env);
            Ok(received)
        })
    }
}
