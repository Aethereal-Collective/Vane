#![no_std]
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, token, vec, Address, Env, IntoVal, Map, String, Symbol, Vec,
};

const REHEARSAL_BPS_BITS: u32 = 14; // 0..=10_000 fits below the salt
const INSTANCE_TTL_THRESHOLD: u32 = 17_280 * 30;
const INSTANCE_TTL_EXTEND: u32 = 17_280 * 150;
const B_RATE_SCALE: i128 = 1_000_000_000_000; // 1e12 Blend b_rate scalar
const MAX_APY_BPS: u32 = 20_000;

pub const REQUEST_TYPE_SUPPLY: u32 = 0;
pub const REQUEST_TYPE_WITHDRAW: u32 = 1;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BlendRequest {
    pub request_type: u32,
    pub address: Address,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BlendPositions {
    pub collateral: Map<u32, i128>,
    pub liabilities: Map<u32, i128>,
    pub supply: Map<u32, i128>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BlendReserveConfig {
    pub index: u32,
    pub decimals: u32,
    pub c_factor: u32,
    pub l_factor: u32,
    pub util: u32,
    pub max_util: u32,
    pub r_base: u32,
    pub r_one: u32,
    pub r_two: u32,
    pub r_three: u32,
    pub reactivity: u32,
    pub supply_cap: i128,
    pub enabled: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BlendReserveData {
    pub d_rate: i128,
    pub b_rate: i128,
    pub ir_mod: i128,
    pub b_supply: i128,
    pub d_supply: i128,
    pub backstop_credit: i128,
    pub last_time: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BlendReserve {
    pub asset: Address,
    pub config: BlendReserveConfig,
    pub data: BlendReserveData,
    pub scalar: i128,
}

#[allow(dead_code)]
#[contractclient(name = "BlendPoolClient")]
pub trait BlendPoolInterface {
    fn submit(
        env: Env,
        from: Address,
        spender: Address,
        to: Address,
        requests: Vec<BlendRequest>,
    ) -> BlendPositions;
    fn get_positions(env: Env, address: Address) -> BlendPositions;
    fn get_reserve(env: Env, asset: Address) -> BlendReserve;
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

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    PendingAdmin,
    Router,
    Asset,
    BlendPool,
    ReserveIndex,
    Name,
    ProtocolTag,
    RiskTier,
    ApyBps,
    UtilizationBps,
    BackstopBps,
    TrackedPrincipal,
    LastRealAssets,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum BlendAdapterError {
    NotInitialized = 1,
    Unauthorized = 2,
    InvalidAmount = 3,
    InsufficientLiquidity = 4,
    InvalidConfig = 5,
    Overflow = 6,
    NoPendingAdmin = 7,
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
pub struct RewardTokenSwept {
    #[topic]
    pub token: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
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

#[contract]
pub struct VaneBlendAdapter;

impl VaneBlendAdapter {
    fn bump_ttl(env: &Env) {
        let max_ttl = env.storage().max_ttl();
        let ext = INSTANCE_TTL_EXTEND.min(max_ttl);
        let thr = INSTANCE_TTL_THRESHOLD.min(ext);
        env.storage().instance().extend_ttl(thr, ext);
    }

    fn router(env: &Env) -> Result<Address, BlendAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Router)
            .ok_or(BlendAdapterError::NotInitialized)
    }

    fn admin(env: &Env) -> Result<Address, BlendAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(BlendAdapterError::NotInitialized)
    }

    fn asset(env: &Env) -> Result<Address, BlendAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Asset)
            .ok_or(BlendAdapterError::NotInitialized)
    }

    fn blend_pool(env: &Env) -> Result<Address, BlendAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::BlendPool)
            .ok_or(BlendAdapterError::NotInitialized)
    }

    fn reserve_index(env: &Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::ReserveIndex)
            .unwrap_or(0)
    }

    fn authorize_pool_transfer(env: &Env, asset: &Address, pool: &Address, amount: i128) {
        let from = env.current_contract_address();
        env.authorize_as_current_contract(vec![
            env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: asset.clone(),
                    fn_name: Symbol::new(env, "transfer"),
                    args: (from, pool.clone(), amount).into_val(env),
                },
                sub_invocations: vec![env],
            }),
        ]);
    }

    fn query_live_assets(env: &Env) -> Result<i128, BlendAdapterError> {
        let pool_addr = Self::blend_pool(env)?;
        let asset_addr = Self::asset(env)?;
        let reserve_idx = Self::reserve_index(env);
        let pool = BlendPoolClient::new(env, &pool_addr);
        let positions = pool.get_positions(&env.current_contract_address());
        let b_tokens = positions.supply.get(reserve_idx).unwrap_or(0);
        if b_tokens <= 0 {
            return Ok(0);
        }
        let reserve = pool.get_reserve(&asset_addr);
        let b_rate = reserve.data.b_rate;
        if b_rate <= 0 {
            return Ok(0);
        }
        let underlying = b_tokens
            .checked_mul(b_rate)
            .ok_or(BlendAdapterError::Overflow)?
            / B_RATE_SCALE;
        Ok(underlying)
    }

    /// What the pool can pay out now. Borrowed funds are not there, and Blend refuses to go to 100% utilization.
    fn withdrawable(env: &Env, wanted: i128) -> Result<i128, BlendAdapterError> {
        let pool = BlendPoolClient::new(env, &Self::blend_pool(env)?);
        let d = pool.get_reserve(&Self::asset(env)?).data;
        let value = |tokens: i128, rate: i128| {
            tokens
                .checked_mul(rate)
                .map(|v| v / B_RATE_SCALE)
                .ok_or(BlendAdapterError::Overflow)
        };
        let borrowed = value(d.d_supply, d.d_rate)?;
        if borrowed <= 0 {
            return Ok(wanted);
        }
        let cash = value(d.b_supply, d.b_rate)? - borrowed;
        Ok(wanted.min(cash - cash / 1_000 - 1).max(0))
    }

    fn compute_live_reserve_metrics(reserve: &BlendReserve) -> Option<(u32, u32, u32)> {
        let b_supply = reserve.data.b_supply;
        let b_rate = reserve.data.b_rate;
        if b_supply <= 0 || b_rate <= 0 {
            return None;
        }
        let total_supplied = b_supply.checked_mul(b_rate)? / B_RATE_SCALE;
        if total_supplied <= 0 {
            return None;
        }
        let total_borrowed = if reserve.data.d_supply > 0 && reserve.data.d_rate > 0 {
            reserve.data.d_supply.checked_mul(reserve.data.d_rate)? / B_RATE_SCALE
        } else {
            0
        };
        let util_bps_raw =
            (total_borrowed.saturating_mul(10_000) / total_supplied).clamp(0, 10_000);
        let backstop_bps_raw =
            (reserve.data.backstop_credit.saturating_mul(10_000) / total_supplied).clamp(0, 10_000);

        // Compute kinked Blend V2 supply APY in bps (rates scaled 1e7)
        let scalar: i128 = 10_000_000;
        let u_1e7 = (total_borrowed.saturating_mul(scalar) / total_supplied).clamp(0, scalar);
        let target_u = (reserve.config.util as i128).clamp(1, 9_499_999);
        let kink_95: i128 = 9_500_000;
        let r_base = reserve.config.r_base as i128;
        let r_one = reserve.config.r_one as i128;
        let r_two = reserve.config.r_two as i128;
        let r_three = reserve.config.r_three as i128;

        let curve_rate = if u_1e7 <= target_u {
            r_base + (u_1e7 * r_one) / target_u
        } else if u_1e7 <= kink_95 {
            r_base + r_one + ((u_1e7 - target_u) * r_two) / (kink_95 - target_u)
        } else {
            r_base + r_one + r_two + ((u_1e7 - kink_95) * r_three) / 500_000
        };
        let ir_mod = if reserve.data.ir_mod > 0 {
            reserve.data.ir_mod
        } else {
            scalar
        };
        const BACKSTOP_TAKE_RATE_1E7: i128 = 1_000_000; // 10% Blend V2 pool backstop take rate
        let borrow_rate_1e7 = curve_rate.saturating_mul(ir_mod) / scalar;
        let supply_rate_1e7 = borrow_rate_1e7.saturating_mul(u_1e7) / scalar
            * (scalar - BACKSTOP_TAKE_RATE_1E7)
            / scalar;
        let apy_bps = (supply_rate_1e7 / 1_000).clamp(0, MAX_APY_BPS as i128) as u32;

        Some((apy_bps, util_bps_raw as u32, backstop_bps_raw as u32))
    }
}

#[contractimpl]
impl VaneBlendAdapter {
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        env: Env,
        admin: Address,
        router: Address,
        asset: Address,
        blend_pool: Address,
        reserve_index: u32,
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
            panic!("invalid blend adapter config");
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Router, &router);
        env.storage().instance().set(&DataKey::Asset, &asset);
        env.storage()
            .instance()
            .set(&DataKey::BlendPool, &blend_pool);
        env.storage()
            .instance()
            .set(&DataKey::ReserveIndex, &reserve_index);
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
        env.storage()
            .instance()
            .set(&DataKey::TrackedPrincipal, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::LastRealAssets, &0i128);
        Self::bump_ttl(&env);
    }

    pub fn deposit(env: Env, amount: i128) -> Result<i128, BlendAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();
        if amount <= 0 {
            return Err(BlendAdapterError::InvalidAmount);
        }

        let asset = Self::asset(&env)?;
        let pool_addr = Self::blend_pool(&env)?;
        let self_addr = env.current_contract_address();
        let token_client = token::Client::new(&env, &asset);

        let bal_before = token_client.balance(&self_addr);
        token_client.transfer(&router, &self_addr, &amount);
        let bal_after = token_client.balance(&self_addr);
        let received = bal_after
            .checked_sub(bal_before)
            .ok_or(BlendAdapterError::Overflow)?;
        if received <= 0 {
            return Err(BlendAdapterError::InvalidAmount);
        }

        Self::authorize_pool_transfer(&env, &asset, &pool_addr, received);
        let pool = BlendPoolClient::new(&env, &pool_addr);
        let requests = vec![
            &env,
            BlendRequest {
                request_type: REQUEST_TYPE_SUPPLY,
                address: asset,
                amount: received,
            },
        ];
        pool.submit(&self_addr, &self_addr, &self_addr, &requests);

        let prev_principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TrackedPrincipal)
            .unwrap_or(0);
        let next_principal = prev_principal
            .checked_add(received)
            .ok_or(BlendAdapterError::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::TrackedPrincipal, &next_principal);

        let live_assets = Self::query_live_assets(&env)?;
        env.storage()
            .instance()
            .set(&DataKey::LastRealAssets, &live_assets);
        Self::bump_ttl(&env);

        AdapterDeposited {
            router,
            amount: received,
            new_real_assets: live_assets,
        }
        .publish(&env);
        Ok(live_assets)
    }

    pub fn withdraw(env: Env, amount: i128) -> Result<i128, BlendAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();
        if amount <= 0 {
            return Err(BlendAdapterError::InvalidAmount);
        }

        let live_before = Self::query_live_assets(&env)?;
        if amount > live_before {
            return Err(BlendAdapterError::InsufficientLiquidity);
        }

        let asset = Self::asset(&env)?;
        let pool_addr = Self::blend_pool(&env)?;
        let self_addr = env.current_contract_address();
        let token_client = token::Client::new(&env, &asset);

        let bal_before = token_client.balance(&self_addr);
        let pool = BlendPoolClient::new(&env, &pool_addr);
        let requests = vec![
            &env,
            BlendRequest {
                request_type: REQUEST_TYPE_WITHDRAW,
                address: asset.clone(),
                amount,
            },
        ];
        pool.submit(&self_addr, &self_addr, &self_addr, &requests);
        let bal_after = token_client.balance(&self_addr);
        let received = bal_after
            .checked_sub(bal_before)
            .ok_or(BlendAdapterError::Overflow)?;
        if received <= 0 {
            return Err(BlendAdapterError::InsufficientLiquidity);
        }
        token_client.transfer(&self_addr, &router, &received);

        let prev_principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TrackedPrincipal)
            .unwrap_or(0);
        let next_principal = if prev_principal > received {
            prev_principal - received
        } else {
            0
        };
        env.storage()
            .instance()
            .set(&DataKey::TrackedPrincipal, &next_principal);

        let live_after = Self::query_live_assets(&env)?;
        env.storage()
            .instance()
            .set(&DataKey::LastRealAssets, &live_after);
        Self::bump_ttl(&env);

        AdapterWithdrawn {
            router,
            amount: received,
            new_real_assets: live_after,
        }
        .publish(&env);
        Ok(received)
    }

    pub fn accrue_yield(env: Env) -> Result<i128, BlendAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();

        let live_assets = Self::query_live_assets(&env)?;
        let last_real: i128 = env
            .storage()
            .instance()
            .get(&DataKey::LastRealAssets)
            .unwrap_or(0);
        let delta = if live_assets > last_real {
            live_assets - last_real
        } else {
            0
        };
        env.storage()
            .instance()
            .set(&DataKey::LastRealAssets, &live_assets);
        Self::bump_ttl(&env);

        if delta > 0 {
            AdapterYieldAccrued {
                delta_yield: delta,
                total_assets: live_assets,
            }
            .publish(&env);
        }
        Ok(delta)
    }

    /// Exit rehearsal. Deposits `amount` (0 to test the current position), withdraws everything, then always
    /// fails with `salt << 14 | recovered_bps` so that no state change survives. The caller's salt is never
    /// passed on, so a venue that fails with a made-up code cannot pose as a result.
    pub fn rehearse_exit(env: Env, amount: i128, salt: u32) -> Result<i128, BlendAdapterError> {
        let mut claimed = Self::query_live_assets(&env)?;
        if amount > 0 {
            Self::deposit(env.clone(), amount)?;
            claimed = claimed
                .checked_add(amount)
                .ok_or(BlendAdapterError::Overflow)?;
        }
        let recovered = Self::emergency_unwind(env.clone())?;
        let bps = if claimed > 0 {
            (recovered
                .checked_mul(10_000)
                .ok_or(BlendAdapterError::Overflow)?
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

    pub fn emergency_unwind(env: Env) -> Result<i128, BlendAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();

        let live_assets = Self::query_live_assets(&env)?;
        if live_assets <= 0 {
            env.storage()
                .instance()
                .set(&DataKey::TrackedPrincipal, &0i128);
            env.storage()
                .instance()
                .set(&DataKey::LastRealAssets, &0i128);
            return Ok(0);
        }

        let amount = Self::withdrawable(&env, live_assets)?;
        if amount == 0 {
            return Ok(0);
        }
        let asset = Self::asset(&env)?;
        let pool_addr = Self::blend_pool(&env)?;
        let self_addr = env.current_contract_address();
        let token_client = token::Client::new(&env, &asset);

        let bal_before = token_client.balance(&self_addr);
        let pool = BlendPoolClient::new(&env, &pool_addr);
        let requests = vec![
            &env,
            BlendRequest {
                request_type: REQUEST_TYPE_WITHDRAW,
                address: asset,
                amount,
            },
        ];
        pool.submit(&self_addr, &self_addr, &self_addr, &requests);
        let bal_after = token_client.balance(&self_addr);
        let recovered = bal_after
            .checked_sub(bal_before)
            .ok_or(BlendAdapterError::Overflow)?;
        if recovered > 0 {
            token_client.transfer(&self_addr, &router, &recovered);
        }

        let remaining_live = Self::query_live_assets(&env).unwrap_or(0);
        let principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TrackedPrincipal)
            .unwrap_or(0);
        // What the pool could not pay yet stays on the books for a later unwind.
        env.storage().instance().set(
            &DataKey::TrackedPrincipal,
            &(principal - recovered).clamp(0, remaining_live.max(0)),
        );
        env.storage()
            .instance()
            .set(&DataKey::LastRealAssets, &remaining_live);
        Self::bump_ttl(&env);

        AdapterUnwound {
            router,
            amount_returned: recovered,
        }
        .publish(&env);
        Ok(recovered)
    }

    pub fn real_assets(env: Env) -> i128 {
        Self::query_live_assets(&env).unwrap_or(0)
    }

    pub fn metrics(env: Env) -> Result<VenueMetrics, BlendAdapterError> {
        let live = Self::query_live_assets(&env)?;
        let principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TrackedPrincipal)
            .unwrap_or(0);
        let pool_addr = Self::blend_pool(&env)?;
        let asset_addr = Self::asset(&env)?;
        let reserve = BlendPoolClient::new(&env, &pool_addr).get_reserve(&asset_addr);
        let fallback_apy: u32 = env.storage().instance().get(&DataKey::ApyBps).unwrap_or(0);
        let fallback_util: u32 = env
            .storage()
            .instance()
            .get(&DataKey::UtilizationBps)
            .unwrap_or(0);
        let fallback_backstop: u32 = env
            .storage()
            .instance()
            .get(&DataKey::BackstopBps)
            .unwrap_or(0);

        let (apy_bps, utilization_bps, backstop_bps) =
            match Self::compute_live_reserve_metrics(&reserve) {
                Some((live_apy, live_util, live_backstop)) => (
                    if live_apy > 0 { live_apy } else { fallback_apy },
                    live_util,
                    live_backstop,
                ),
                None => (fallback_apy, fallback_util, fallback_backstop),
            };

        Ok(VenueMetrics {
            name: env
                .storage()
                .instance()
                .get(&DataKey::Name)
                .ok_or(BlendAdapterError::NotInitialized)?,
            protocol_tag: env
                .storage()
                .instance()
                .get(&DataKey::ProtocolTag)
                .ok_or(BlendAdapterError::NotInitialized)?,
            risk_tier: env
                .storage()
                .instance()
                .get(&DataKey::RiskTier)
                .unwrap_or(1),
            apy_bps,
            utilization_bps,
            backstop_bps,
            real_assets: live,
            principal,
        })
    }

    pub fn update_metrics(
        env: Env,
        apy_bps: u32,
        utilization_bps: u32,
        backstop_bps: u32,
    ) -> Result<(), BlendAdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        if apy_bps > MAX_APY_BPS || utilization_bps > 10_000 || backstop_bps > 10_000 {
            return Err(BlendAdapterError::InvalidConfig);
        }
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

    pub fn sweep_reward_token(
        env: Env,
        token_addr: Address,
        to: Address,
    ) -> Result<i128, BlendAdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        let asset = Self::asset(&env)?;
        if token_addr == asset {
            return Err(BlendAdapterError::InvalidConfig);
        }
        let client = token::Client::new(&env, &token_addr);
        let bal = client.balance(&env.current_contract_address());
        if bal <= 0 {
            return Ok(0);
        }
        client.transfer(&env.current_contract_address(), &to, &bal);
        Self::bump_ttl(&env);
        RewardTokenSwept {
            token: token_addr,
            to,
            amount: bal,
        }
        .publish(&env);
        Ok(bal)
    }

    pub fn propose_admin(env: Env, new_admin: Address) -> Result<(), BlendAdapterError> {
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

    pub fn accept_admin(env: Env) -> Result<(), BlendAdapterError> {
        let pending: Address = env
            .storage()
            .instance()
            .get(&DataKey::PendingAdmin)
            .ok_or(BlendAdapterError::NoPendingAdmin)?;
        pending.require_auth();
        let prev = Self::admin(&env)?;
        env.storage().instance().set(&DataKey::Admin, &pending);
        env.storage().instance().remove(&DataKey::PendingAdmin);
        Self::bump_ttl(&env);
        AdminTransferred {
            previous_admin: prev,
            new_admin: pending,
        }
        .publish(&env);
        Ok(())
    }
}

#[cfg(test)]
mod test;
