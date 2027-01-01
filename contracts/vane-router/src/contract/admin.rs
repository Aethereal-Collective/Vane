//! Constructor, roles, ownership and token sweeps.

use crate::constants::{MAX_PERFORMANCE_FEE_BPS, SCALE};
use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::{
    ExcessTokensSwept, GuardianAccepted, GuardianRevoked, GuardianSubmitted, OtherTokenSwept,
    OwnerProposed, OwnerTransferred,
};
use crate::keys::DataKey;
use crate::types::{AdapterConfig, Roles};
use soroban_sdk::{contractimpl, panic_with_error, token, Address, Env, Symbol, Vec};

#[contractimpl]
impl VaneRouter {
    pub fn __constructor(
        env: Env,
        asset: Address,
        roles: Roles,
        performance_fee_bps: u32,
        idle_buffer_bps: u32,
    ) {
        if performance_fee_bps > MAX_PERFORMANCE_FEE_BPS || idle_buffer_bps > 5_000 {
            panic_with_error!(&env, RouterError::InvalidConfig);
        }
        env.storage().instance().set(&DataKey::Asset, &asset);
        env.storage().instance().set(&DataKey::Roles, &roles);
        env.storage().instance().set(&DataKey::Paused, &false);
        env.storage().instance().set(&DataKey::TotalShares, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::HighWaterMark, &SCALE);
        env.storage()
            .instance()
            .set(&DataKey::PerformanceFeeBps, &performance_fee_bps);
        env.storage()
            .instance()
            .set(&DataKey::IdleBufferBps, &idle_buffer_bps);
        env.storage()
            .instance()
            .set(&DataKey::TotalFeesMinted, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::LastRebalanceTs, &env.ledger().timestamp());
        env.storage()
            .instance()
            .set(&DataKey::Adapters, &Vec::<AdapterConfig>::new(&env));
        env.storage()
            .instance()
            .set(&DataKey::AnchorSharePrice, &SCALE);
        env.storage()
            .instance()
            .set(&DataKey::MaxPriceDeviationBps, &500u32);
        env.storage()
            .instance()
            .set(&DataKey::TimelockSeconds, &0u64);
        env.storage()
            .instance()
            .set(&DataKey::ProfitUnlockPeriod, &0u64);
        env.storage().instance().set(&DataKey::LockedProfit, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::LastProfitReportTs, &env.ledger().timestamp());
        env.storage()
            .instance()
            .set(&DataKey::ProfitUnlockEndTs, &0u64);
        env.storage()
            .instance()
            .set(&DataKey::LastAccountedTotalAssets, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::TrackedIdleAssets, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::MaxRebalanceSlippageBps, &50u32);
        env.storage()
            .instance()
            .set(&DataKey::ReentrancyLock, &false);
        env.storage().instance().set(&DataKey::MaxRateBps, &0u32);
        env.storage()
            .instance()
            .set(&DataKey::LastRateAccrualTs, &env.ledger().timestamp());
        Self::bump_instance(&env);
    }

    /// Owner updates non-owner/non-guardian role assignments (owner uses propose_owner/accept_owner; guardian uses timelocked submit_guardian/accept_guardian).
    pub fn set_roles(env: Env, new_roles: Roles) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        Self::assert_not_abdicated(&env, Symbol::new(&env, "roles"))?;
        if new_roles.owner != roles.owner || new_roles.guardian != roles.guardian {
            return Err(RouterError::InvalidConfig);
        }
        env.storage().instance().set(&DataKey::Roles, &new_roles);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn submit_guardian(env: Env, new_guardian: Address) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        let tl = Self::timelock_seconds(env.clone());
        let exec_at = env
            .ledger()
            .timestamp()
            .checked_add(tl)
            .ok_or(RouterError::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::PendingGuardian, &new_guardian);
        env.storage()
            .instance()
            .set(&DataKey::PendingGuardianExecutableAt, &exec_at);
        Self::bump_instance(&env);
        GuardianSubmitted {
            new_guardian,
            executable_at: exec_at,
        }
        .publish(&env);
        Ok(())
    }

    pub fn accept_guardian(env: Env) -> Result<(), RouterError> {
        let roles_cur = Self::roles(&env)?;
        roles_cur.owner.require_auth();
        let pending: Address = env
            .storage()
            .instance()
            .get(&DataKey::PendingGuardian)
            .ok_or(RouterError::NoPendingGuardian)?;
        let exec_at: u64 = env
            .storage()
            .instance()
            .get(&DataKey::PendingGuardianExecutableAt)
            .ok_or(RouterError::NoPendingGuardian)?;
        if env.ledger().timestamp() < exec_at {
            return Err(RouterError::TimelockNotElapsed);
        }
        let mut roles = roles_cur;
        let prev = roles.guardian.clone();
        roles.guardian = pending.clone();
        env.storage().instance().set(&DataKey::Roles, &roles);
        env.storage().instance().remove(&DataKey::GuardianPqKey);
        env.storage().instance().remove(&DataKey::PendingGuardian);
        env.storage()
            .instance()
            .remove(&DataKey::PendingGuardianExecutableAt);
        Self::bump_instance(&env);
        GuardianAccepted {
            previous_guardian: prev,
            new_guardian: pending,
        }
        .publish(&env);
        Ok(())
    }

    pub fn revoke_pending_guardian(env: Env) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        if !env.storage().instance().has(&DataKey::PendingGuardian) {
            return Err(RouterError::NoPendingGuardian);
        }
        env.storage().instance().remove(&DataKey::PendingGuardian);
        env.storage()
            .instance()
            .remove(&DataKey::PendingGuardianExecutableAt);
        Self::bump_instance(&env);
        GuardianRevoked {
            guardian: roles.guardian,
        }
        .publish(&env);
        Ok(())
    }

    pub fn pending_guardian(env: Env) -> Option<(Address, u64)> {
        let g: Option<Address> = env.storage().instance().get(&DataKey::PendingGuardian);
        let at: Option<u64> = env
            .storage()
            .instance()
            .get(&DataKey::PendingGuardianExecutableAt);
        match (g, at) {
            (Some(addr), Some(ts)) => Some((addr, ts)),
            _ => None,
        }
    }

    /// Step 1 of 2-step ownership transfer: current owner proposes a new owner.
    pub fn propose_owner(env: Env, new_owner: Address) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::PendingOwner, &new_owner);
        Self::bump_instance(&env);
        OwnerProposed {
            current_owner: roles.owner,
            pending_owner: new_owner,
        }
        .publish(&env);
        Ok(())
    }

    /// Step 2 of 2-step ownership transfer: proposed owner accepts ownership.
    pub fn accept_owner(env: Env) -> Result<(), RouterError> {
        let pending: Address = env
            .storage()
            .instance()
            .get(&DataKey::PendingOwner)
            .ok_or(RouterError::NoPendingOwner)?;
        pending.require_auth();
        let mut roles = Self::roles(&env)?;
        let prev_owner = roles.owner.clone();
        roles.owner = pending.clone();
        env.storage().instance().set(&DataKey::Roles, &roles);
        env.storage().instance().remove(&DataKey::PendingOwner);
        Self::bump_instance(&env);
        OwnerTransferred {
            previous_owner: prev_owner,
            new_owner: pending,
        }
        .publish(&env);
        Ok(())
    }

    pub fn pending_owner(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::PendingOwner)
    }

    /// Owner sweeps unsolicited direct token donations without affecting tracked vault or quarantined balances.
    pub fn sweep_excess_tokens(env: Env, to: Address) -> Result<i128, RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        let raw = Self::raw_token_balance(&env)?;
        let reserved = Self::idle_balance(&env)?
            .checked_add(Self::quarantine_total_val(&env))
            .ok_or(RouterError::Overflow)?;
        if raw <= reserved {
            return Ok(0);
        }
        let excess = raw - reserved;
        let asset = Self::asset(&env)?;
        let token_client = token::Client::new(&env, &asset);
        token_client.transfer(&env.current_contract_address(), &to, &excess);
        Self::bump_instance(&env);
        ExcessTokensSwept { to, amount: excess }.publish(&env);
        Ok(excess)
    }

    /// Owner sweeps unrelated third-party reward/airdrop tokens without touching vault accounting.
    pub fn sweep_other_token(
        env: Env,
        token_addr: Address,
        to: Address,
    ) -> Result<i128, RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        let asset = Self::asset(&env)?;
        if token_addr == asset {
            return Err(RouterError::InvalidConfig);
        }
        let client = token::Client::new(&env, &token_addr);
        let bal = client.balance(&env.current_contract_address());
        if bal <= 0 {
            return Ok(0);
        }
        client.transfer(&env.current_contract_address(), &to, &bal);
        Self::bump_instance(&env);
        OtherTokenSwept {
            token: token_addr,
            to,
            amount: bal,
        }
        .publish(&env);
        Ok(bal)
    }

    /// Curator configures the maximum allowed NAV loss (bps) during a rebalance (0..=500 bps).
    pub fn set_max_rebalance_slippage_bps(
        env: Env,
        max_slippage_bps: u32,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if max_slippage_bps > 500 {
            return Err(RouterError::InvalidConfig);
        }
        env.storage()
            .instance()
            .set(&DataKey::MaxRebalanceSlippageBps, &max_slippage_bps);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn max_rebalance_slippage_bps(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::MaxRebalanceSlippageBps)
            .unwrap_or(50)
    }
}
