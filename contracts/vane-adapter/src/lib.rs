#![no_std]
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token,
    Address, Env, String, Symbol,
};

const REHEARSAL_BPS_BITS: u32 = 14; // 0..=10_000 fits below the salt
const INSTANCE_TTL_THRESHOLD: u32 = 17_280 * 30;
const INSTANCE_TTL_EXTEND: u32 = 17_280 * 150;
const BPS_DENOM: i128 = 10_000;
const MAX_APY_BPS: u32 = 20_000;
const SECONDS_PER_YEAR: i128 = 31_536_000;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    PendingAdmin,
    Router,
    Asset,
    Name,
    ProtocolTag,
    RiskTier,
    ApyBps,
    UtilizationBps,
    BackstopBps,
    Principal,
    YieldReserve,
    LastAccrualTs,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VenueMetrics {
    pub name: String,
    pub protocol_tag: Symbol,
    pub risk_tier: u32,
    pub apy_bps: u32,
    pub utilization_bps: u32,
    pub backstop_bps: u32,
    pub real_assets: i128,
    pub principal: i128,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum AdapterError {
    NotInitialized = 1,
    Unauthorized = 2,
    InvalidAmount = 3,
    InsufficientLiquidity = 4,
    InvalidConfig = 5,
    Overflow = 6,
    NoPendingAdmin = 7,
    PrincipalNotZero = 8,
}

#[contractevent]
pub struct AdapterDeposited {
    #[topic]
    pub router: Address,
    pub amount: i128,
    pub new_real_assets: i128,
}

#[contractevent]
pub struct AdapterWithdrawn {
    #[topic]
    pub router: Address,
    pub amount: i128,
    pub new_real_assets: i128,
}

#[contractevent]
pub struct AdapterYieldAccrued {
    pub delta_yield: i128,
    pub total_assets: i128,
}

#[contractevent]
pub struct AdapterUnwound {
    #[topic]
    pub router: Address,
    pub amount_returned: i128,
}

#[contractevent]
pub struct AdminProposed {
    #[topic]
    pub current_admin: Address,
    #[topic]
    pub pending_admin: Address,
}

#[contractevent]
pub struct AdminTransferred {
    #[topic]
    pub previous_admin: Address,
    #[topic]
    pub new_admin: Address,
}

#[contractevent]
pub struct YieldReserveSwept {
    #[topic]
    pub to: Address,
    pub amount: i128,
}

#[contract]
pub struct VaneAdapter;

impl VaneAdapter {
    fn bump_ttl(env: &Env) {
        let max_ttl = env.storage().max_ttl();
        let ext = INSTANCE_TTL_EXTEND.min(max_ttl);
        let thr = INSTANCE_TTL_THRESHOLD.min(ext);
        env.storage().instance().extend_ttl(thr, ext);
    }

    fn router(env: &Env) -> Result<Address, AdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Router)
            .ok_or(AdapterError::NotInitialized)
    }

    fn admin(env: &Env) -> Result<Address, AdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(AdapterError::NotInitialized)
    }

    fn asset(env: &Env) -> Result<Address, AdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Asset)
            .ok_or(AdapterError::NotInitialized)
    }

    fn internal_accrue(env: &Env) -> Result<i128, AdapterError> {
        let now = env.ledger().timestamp();
        let last_ts: u64 = env
            .storage()
            .instance()
            .get(&DataKey::LastAccrualTs)
            .unwrap_or(now);
        let principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::Principal)
            .unwrap_or(0);
        let yield_reserve: i128 = env
            .storage()
            .instance()
            .get(&DataKey::YieldReserve)
            .unwrap_or(0);
        let apy_bps: u32 = env.storage().instance().get(&DataKey::ApyBps).unwrap_or(0);

        if now <= last_ts || principal <= 0 || apy_bps == 0 || yield_reserve <= 0 {
            env.storage().instance().set(&DataKey::LastAccrualTs, &now);
            return Ok(0);
        }

        let elapsed = (now - last_ts) as i128;
        let raw_gain = principal
            .checked_mul(apy_bps as i128)
            .and_then(|v| v.checked_mul(elapsed))
            .ok_or(AdapterError::Overflow)?
            / (BPS_DENOM * SECONDS_PER_YEAR);

        let realized = if raw_gain > yield_reserve {
            yield_reserve
        } else {
            raw_gain
        };

        if realized > 0 {
            let new_principal = principal
                .checked_add(realized)
                .ok_or(AdapterError::Overflow)?;
            let new_reserve = yield_reserve - realized;
            env.storage()
                .instance()
                .set(&DataKey::Principal, &new_principal);
            env.storage()
                .instance()
                .set(&DataKey::YieldReserve, &new_reserve);
            AdapterYieldAccrued {
                delta_yield: realized,
                total_assets: new_principal,
            }
            .publish(env);
        }

        env.storage().instance().set(&DataKey::LastAccrualTs, &now);
        Ok(realized)
    }
}

#[contractimpl]
impl VaneAdapter {
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        env: Env,
        admin: Address,
        router: Address,
        asset: Address,
        name: String,
        protocol_tag: Symbol,
        risk_tier: u32,
        apy_bps: u32,
        utilization_bps: u32,
        backstop_bps: u32,
    ) {
        if !(1..=3).contains(&risk_tier)
            || apy_bps > MAX_APY_BPS
            || utilization_bps > 10_000
            || backstop_bps > 10_000
        {
            panic!("invalid adapter config");
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Router, &router);
        env.storage().instance().set(&DataKey::Asset, &asset);
        env.storage().instance().set(&DataKey::Name, &name);
        env.storage()
            .instance()
            .set(&DataKey::ProtocolTag, &protocol_tag);
        env.storage().instance().set(&DataKey::RiskTier, &risk_tier);
        env.storage().instance().set(&DataKey::ApyBps, &apy_bps);
        env.storage()
            .instance()
            .set(&DataKey::UtilizationBps, &utilization_bps);
        env.storage()
            .instance()
            .set(&DataKey::BackstopBps, &backstop_bps);
        env.storage().instance().set(&DataKey::Principal, &0i128);
        env.storage().instance().set(&DataKey::YieldReserve, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::LastAccrualTs, &env.ledger().timestamp());
        Self::bump_ttl(&env);
    }

    /// Deposits `amount` of underlying SEP-41 asset from the router into this adapter.
    pub fn deposit(env: Env, amount: i128) -> Result<i128, AdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();
        if amount <= 0 {
            return Err(AdapterError::InvalidAmount);
        }

        Self::internal_accrue(&env)?;

        let asset = Self::asset(&env)?;
        let token_client = token::Client::new(&env, &asset);
        let self_addr = env.current_contract_address();
        let bal_before = token_client.balance(&self_addr);
        token_client.transfer(&router, &self_addr, &amount);
        let bal_after = token_client.balance(&self_addr);
        let received = bal_after
            .checked_sub(bal_before)
            .ok_or(AdapterError::Overflow)?;
        if received <= 0 {
            return Err(AdapterError::InvalidAmount);
        }

        let principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::Principal)
            .unwrap_or(0);
        let new_principal = principal
            .checked_add(received)
            .ok_or(AdapterError::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::Principal, &new_principal);
        Self::bump_ttl(&env);

        AdapterDeposited {
            router,
            amount: received,
            new_real_assets: new_principal,
        }
        .publish(&env);
        Ok(new_principal)
    }

    /// Withdraws up to `amount` back to the router.
    pub fn withdraw(env: Env, amount: i128) -> Result<i128, AdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();
        if amount <= 0 {
            return Err(AdapterError::InvalidAmount);
        }

        Self::internal_accrue(&env)?;

        let principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::Principal)
            .unwrap_or(0);
        if amount > principal {
            return Err(AdapterError::InsufficientLiquidity);
        }

        let new_principal = principal - amount;
        env.storage()
            .instance()
            .set(&DataKey::Principal, &new_principal);

        let asset = Self::asset(&env)?;
        let token_client = token::Client::new(&env, &asset);
        token_client.transfer(&env.current_contract_address(), &router, &amount);
        Self::bump_ttl(&env);

        AdapterWithdrawn {
            router,
            amount,
            new_real_assets: new_principal,
        }
        .publish(&env);
        Ok(amount)
    }

    /// Funds real SEP-41 yield tokens into the adapter reserve so accrual is 100% backed by real assets.
    pub fn fund_yield(env: Env, funder: Address, amount: i128) -> Result<i128, AdapterError> {
        funder.require_auth();
        if amount <= 0 {
            return Err(AdapterError::InvalidAmount);
        }
        let asset = Self::asset(&env)?;
        let token_client = token::Client::new(&env, &asset);
        let self_addr = env.current_contract_address();
        let bal_before = token_client.balance(&self_addr);
        token_client.transfer(&funder, &self_addr, &amount);
        let bal_after = token_client.balance(&self_addr);
        let received = bal_after
            .checked_sub(bal_before)
            .ok_or(AdapterError::Overflow)?;
        if received <= 0 {
            return Err(AdapterError::InvalidAmount);
        }

        let reserve: i128 = env
            .storage()
            .instance()
            .get(&DataKey::YieldReserve)
            .unwrap_or(0);
        let new_reserve = reserve
            .checked_add(received)
            .ok_or(AdapterError::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::YieldReserve, &new_reserve);
        Self::bump_ttl(&env);
        Ok(new_reserve)
    }

    /// Immediately realizes backed yield tokens into principal (router-only).
    pub fn accrue_yield(env: Env) -> Result<i128, AdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();
        let realized = Self::internal_accrue(&env)?;
        Self::bump_ttl(&env);
        Ok(realized)
    }

    /// Updates live venue telemetry (APY, utilization, backstop coverage) by admin.
    pub fn update_metrics(
        env: Env,
        apy_bps: u32,
        utilization_bps: u32,
        backstop_bps: u32,
    ) -> Result<(), AdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        if apy_bps > MAX_APY_BPS || utilization_bps > 10_000 || backstop_bps > 10_000 {
            return Err(AdapterError::InvalidConfig);
        }
        Self::internal_accrue(&env)?;
        env.storage().instance().set(&DataKey::ApyBps, &apy_bps);
        env.storage()
            .instance()
            .set(&DataKey::UtilizationBps, &utilization_bps);
        env.storage()
            .instance()
            .set(&DataKey::BackstopBps, &backstop_bps);
        Self::bump_ttl(&env);
        Ok(())
    }

    /// Exit rehearsal. Deposits `amount` (0 to test the current position), withdraws everything, then always
    /// fails with `salt << 14 | recovered_bps` so that no state change survives. The caller's salt is never
    /// passed on, so a venue that fails with a made-up code cannot pose as a result.
    pub fn rehearse_exit(env: Env, amount: i128, salt: u32) -> Result<i128, AdapterError> {
        let mut claimed = Self::real_assets(env.clone());
        if amount > 0 {
            Self::deposit(env.clone(), amount)?;
            claimed = claimed.checked_add(amount).ok_or(AdapterError::Overflow)?;
        }
        let recovered = Self::emergency_unwind(env.clone())?;
        let bps = if claimed > 0 {
            (recovered
                .checked_mul(10_000)
                .ok_or(AdapterError::Overflow)?
                / claimed)
                .clamp(0, 10_000)
        } else {
            10_000
        };
        panic_with_error!(
            &env,
            soroban_sdk::Error::from_contract_error((salt << REHEARSAL_BPS_BITS) | bps as u32)
        )
    }

    /// Emergency unwind called by router/guardian to pull all available principal back to the router.
    pub fn emergency_unwind(env: Env) -> Result<i128, AdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();
        Self::internal_accrue(&env)?;

        let principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::Principal)
            .unwrap_or(0);
        if principal == 0 {
            return Ok(0);
        }

        env.storage().instance().set(&DataKey::Principal, &0i128);
        let asset = Self::asset(&env)?;
        let token_client = token::Client::new(&env, &asset);
        token_client.transfer(&env.current_contract_address(), &router, &principal);
        Self::bump_ttl(&env);

        AdapterUnwound {
            router,
            amount_returned: principal,
        }
        .publish(&env);
        Ok(principal)
    }

    /// Admin sweeps unaccrued yield reserve after principal has been unwound to zero.
    pub fn sweep_yield_reserve(env: Env, to: Address) -> Result<i128, AdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        let principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::Principal)
            .unwrap_or(0);
        if principal != 0 {
            return Err(AdapterError::PrincipalNotZero);
        }
        let reserve: i128 = env
            .storage()
            .instance()
            .get(&DataKey::YieldReserve)
            .unwrap_or(0);
        if reserve <= 0 {
            return Ok(0);
        }
        env.storage().instance().set(&DataKey::YieldReserve, &0i128);
        let asset = Self::asset(&env)?;
        let token_client = token::Client::new(&env, &asset);
        token_client.transfer(&env.current_contract_address(), &to, &reserve);
        Self::bump_ttl(&env);
        YieldReserveSwept {
            to,
            amount: reserve,
        }
        .publish(&env);
        Ok(reserve)
    }

    /// Step 1 of 2-step admin transfer.
    pub fn propose_admin(env: Env, new_admin: Address) -> Result<(), AdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::PendingAdmin, &new_admin);
        Self::bump_ttl(&env);
        AdminProposed {
            current_admin: admin,
            pending_admin: new_admin,
        }
        .publish(&env);
        Ok(())
    }

    /// Step 2 of 2-step admin transfer.
    pub fn accept_admin(env: Env) -> Result<(), AdapterError> {
        let pending: Address = env
            .storage()
            .instance()
            .get(&DataKey::PendingAdmin)
            .ok_or(AdapterError::NoPendingAdmin)?;
        pending.require_auth();
        let prev_admin = Self::admin(&env)?;
        env.storage().instance().set(&DataKey::Admin, &pending);
        env.storage().instance().remove(&DataKey::PendingAdmin);
        Self::bump_ttl(&env);
        AdminTransferred {
            previous_admin: prev_admin,
            new_admin: pending,
        }
        .publish(&env);
        Ok(())
    }

    /// Reports real liquid assets held by this adapter for the router.
    pub fn real_assets(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::Principal)
            .unwrap_or(0)
    }

    pub fn metrics(env: Env) -> Result<VenueMetrics, AdapterError> {
        let principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::Principal)
            .unwrap_or(0);
        Ok(VenueMetrics {
            name: env
                .storage()
                .instance()
                .get(&DataKey::Name)
                .ok_or(AdapterError::NotInitialized)?,
            protocol_tag: env
                .storage()
                .instance()
                .get(&DataKey::ProtocolTag)
                .ok_or(AdapterError::NotInitialized)?,
            risk_tier: env
                .storage()
                .instance()
                .get(&DataKey::RiskTier)
                .unwrap_or(2),
            apy_bps: env.storage().instance().get(&DataKey::ApyBps).unwrap_or(0),
            utilization_bps: env
                .storage()
                .instance()
                .get(&DataKey::UtilizationBps)
                .unwrap_or(0),
            backstop_bps: env
                .storage()
                .instance()
                .get(&DataKey::BackstopBps)
                .unwrap_or(0),
            real_assets: principal,
            principal,
        })
    }
}
