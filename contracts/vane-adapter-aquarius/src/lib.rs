#![no_std]
// This source builds to the exact bytes that are live, and these two suggestions would change them.
#![allow(
    clippy::manual_range_contains,
    clippy::needless_borrows_for_generic_args
)]
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, token, vec, Address, Env, IntoVal, String, Symbol, Vec,
};

const REHEARSAL_BPS_BITS: u32 = 14; // 0..=10_000 fits below the salt
const INSTANCE_TTL_THRESHOLD: u32 = 17_280 * 30;
const INSTANCE_TTL_EXTEND: u32 = 17_280 * 150;
const MAX_APY_BPS: u32 = 2_000;
const DEFAULT_MAX_SLIPPAGE_BPS: u32 = 150;
const BPS_DENOM: u128 = 10_000;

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

#[allow(dead_code)]
#[contractclient(name = "AquariusPoolClient")]
pub trait AquariusPoolInterface {
    fn deposit(env: Env, user: Address, amounts: Vec<u128>, min_shares: u128) -> (Vec<u128>, u128);
    fn withdraw_one_coin(
        env: Env,
        user: Address,
        share_amount: u128,
        i: u32,
        min_amount: u128,
    ) -> Vec<u128>;
    fn get_user_shares(env: Env, user: Address) -> u128;
    fn calc_withdraw_one_coin(env: Env, share_amount: u128, i: u32) -> u128;
    fn get_is_killed_deposit(env: Env) -> bool;
    fn get_reserves(env: Env) -> Vec<u128>;
    fn share_id(env: Env) -> Address;
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    PendingAdmin,
    Router,
    Asset,
    AquaPool,
    CoinIndex,
    NumCoins,
    Name,
    ProtocolTag,
    RiskTier,
    ApyBps,
    UtilizationBps,
    BackstopBps,
    Principal,
    LastAccruedAssets,
    CachedPoolAssets,
    MaxSlippageBps,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum AquariusAdapterError {
    NotInitialized = 1,
    InvalidAmount = 2,
    InsufficientLiquidity = 3,
    Overflow = 4,
    Unauthorized = 5,
    NoPendingAdmin = 6,
    InvalidConfig = 7,
    InvalidAsset = 8,
    SlippageExceeded = 9,
    PoolKilled = 10,
    PoolQuoteFailed = 11,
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
pub struct VaneAquariusAdapter;

impl VaneAquariusAdapter {
    fn bump_ttl(env: &Env) {
        let max_ttl = env.storage().max_ttl();
        let ext = INSTANCE_TTL_EXTEND.min(max_ttl);
        let thr = INSTANCE_TTL_THRESHOLD.min(ext);
        env.storage().instance().extend_ttl(thr, ext);
    }

    fn router(env: &Env) -> Result<Address, AquariusAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Router)
            .ok_or(AquariusAdapterError::NotInitialized)
    }

    fn admin(env: &Env) -> Result<Address, AquariusAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(AquariusAdapterError::NotInitialized)
    }

    fn asset(env: &Env) -> Result<Address, AquariusAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Asset)
            .ok_or(AquariusAdapterError::NotInitialized)
    }

    fn pool(env: &Env) -> Result<Address, AquariusAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::AquaPool)
            .ok_or(AquariusAdapterError::NotInitialized)
    }

    fn max_slippage_bps_val(env: &Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::MaxSlippageBps)
            .unwrap_or(DEFAULT_MAX_SLIPPAGE_BPS)
    }

    fn coin_index(env: &Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::CoinIndex)
            .unwrap_or(0)
    }

    fn num_coins(env: &Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::NumCoins)
            .unwrap_or(2)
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

    fn query_pool_assets(env: &Env) -> Result<(u128, i128), AquariusAdapterError> {
        let pool_addr = Self::pool(env)?;
        let idx = Self::coin_index(env);
        let client = AquariusPoolClient::new(env, &pool_addr);
        let shares = client.get_user_shares(&env.current_contract_address());
        if shares == 0 {
            return Ok((0, 0));
        }
        let out = client.calc_withdraw_one_coin(&shares, &idx);
        let out_i128 = i128::try_from(out).map_err(|_| AquariusAdapterError::Overflow)?;
        Ok((shares, out_i128))
    }

    fn query_live_assets(env: &Env) -> Result<i128, AquariusAdapterError> {
        let cached: i128 = env
            .storage()
            .instance()
            .get(&DataKey::CachedPoolAssets)
            .unwrap_or(0);
        let asset_addr = Self::asset(env)?;
        let idle = token::Client::new(env, &asset_addr).balance(&env.current_contract_address());
        cached
            .checked_add(idle)
            .ok_or(AquariusAdapterError::Overflow)
    }

    /// Reads what the position is worth now. A pool that cannot answer is an error: reporting the
    /// last known value would let the first depositors out whole and leave the loss to the rest.
    fn refresh_pool_value(env: &Env) -> Result<i128, AquariusAdapterError> {
        let client = AquariusPoolClient::new(env, &Self::pool(env)?);
        let shares = client.get_user_shares(&env.current_contract_address());
        let val = if shares == 0 {
            0
        } else {
            match client.try_calc_withdraw_one_coin(&shares, &Self::coin_index(env)) {
                Ok(Ok(out)) => i128::try_from(out).map_err(|_| AquariusAdapterError::Overflow)?,
                _ => return Err(AquariusAdapterError::PoolQuoteFailed),
            }
        };
        env.storage()
            .instance()
            .set(&DataKey::CachedPoolAssets, &val);
        Ok(val)
    }

    /// Used right after a completed pool transfer, where the moved amount is a known fallback.
    fn refresh_cached_pool_assets(env: &Env, fallback: i128) -> i128 {
        Self::refresh_pool_value(env).unwrap_or_else(|_| {
            env.storage()
                .instance()
                .set(&DataKey::CachedPoolAssets, &fallback);
            fallback
        })
    }

    fn authorize_share_burn(env: &Env, share_token: &Address, amount: i128) {
        let from = env.current_contract_address();
        env.authorize_as_current_contract(vec![
            env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: share_token.clone(),
                    fn_name: Symbol::new(env, "burn"),
                    args: (from, amount).into_val(env),
                },
                sub_invocations: vec![env],
            }),
        ]);
    }

    fn withdraw_shares_from_pool(
        env: &Env,
        shares_to_burn: u128,
        enforce_slippage: bool,
    ) -> Result<i128, AquariusAdapterError> {
        if shares_to_burn == 0 {
            return Ok(0);
        }
        let pool_addr = Self::pool(env)?;
        let idx = Self::coin_index(env);
        let asset_addr = Self::asset(env)?;
        let token_client = token::Client::new(env, &asset_addr);
        let bal_before = token_client.balance(&env.current_contract_address());

        let client = AquariusPoolClient::new(env, &pool_addr);
        let min_amount = if enforce_slippage {
            let expected = client.calc_withdraw_one_coin(&shares_to_burn, &idx);
            let max_slip = Self::max_slippage_bps_val(env) as u128;
            expected
                .checked_mul(BPS_DENOM - max_slip)
                .ok_or(AquariusAdapterError::Overflow)?
                / BPS_DENOM
        } else {
            0u128
        };

        let share_token = client.share_id();
        let burn_i128 =
            i128::try_from(shares_to_burn).map_err(|_| AquariusAdapterError::Overflow)?;
        Self::authorize_share_burn(env, &share_token, burn_i128);
        let _amounts = client.withdraw_one_coin(
            &env.current_contract_address(),
            &shares_to_burn,
            &idx,
            &min_amount,
        );
        let bal_after = token_client.balance(&env.current_contract_address());
        let received = bal_after
            .checked_sub(bal_before)
            .ok_or(AquariusAdapterError::Overflow)?;
        if enforce_slippage && (received as u128) < min_amount {
            return Err(AquariusAdapterError::SlippageExceeded);
        }
        Ok(received)
    }
}

#[contractimpl]
impl VaneAquariusAdapter {
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        env: Env,
        admin: Address,
        router: Address,
        asset: Address,
        aqua_pool: Address,
        coin_index: u32,
        num_coins: u32,
        name: String,
        protocol_tag: Symbol,
        risk_tier: u32,
        apy_bps: u32,
        utilization_bps: u32,
        backstop_bps: u32,
    ) -> Result<(), AquariusAdapterError> {
        if risk_tier < 1
            || risk_tier > 3
            || utilization_bps > 10_000
            || apy_bps > MAX_APY_BPS
            || num_coins < 2
            || coin_index >= num_coins
        {
            return Err(AquariusAdapterError::InvalidConfig);
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Router, &router);
        env.storage().instance().set(&DataKey::Asset, &asset);
        env.storage().instance().set(&DataKey::AquaPool, &aqua_pool);
        env.storage()
            .instance()
            .set(&DataKey::CoinIndex, &coin_index);
        env.storage().instance().set(&DataKey::NumCoins, &num_coins);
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
        env.storage()
            .instance()
            .set(&DataKey::LastAccruedAssets, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::CachedPoolAssets, &0i128);
        Self::bump_ttl(&env);
        Ok(())
    }

    pub fn propose_admin(env: Env, new_admin: Address) -> Result<(), AquariusAdapterError> {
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

    pub fn accept_admin(env: Env) -> Result<(), AquariusAdapterError> {
        let pending: Address = env
            .storage()
            .instance()
            .get(&DataKey::PendingAdmin)
            .ok_or(AquariusAdapterError::NoPendingAdmin)?;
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

    pub fn deposit(env: Env, amount: i128) -> Result<i128, AquariusAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();
        if amount <= 0 {
            return Err(AquariusAdapterError::InvalidAmount);
        }

        let asset = Self::asset(&env)?;
        let pool_addr = Self::pool(&env)?;
        let client = AquariusPoolClient::new(&env, &pool_addr);
        if client.get_is_killed_deposit() {
            return Err(AquariusAdapterError::PoolKilled);
        }
        let (_, pre_pool_val) = Self::query_pool_assets(&env)?;

        let token_client = token::Client::new(&env, &asset);
        let bal_before = token_client.balance(&env.current_contract_address());
        token_client.transfer(&router, &env.current_contract_address(), &amount);
        let bal_after = token_client.balance(&env.current_contract_address());
        let received = bal_after
            .checked_sub(bal_before)
            .ok_or(AquariusAdapterError::Overflow)?;
        if received <= 0 {
            return Err(AquariusAdapterError::InvalidAmount);
        }

        let idx = Self::coin_index(&env);
        let n = Self::num_coins(&env);
        let mut amounts = Vec::new(&env);
        for i in 0..n {
            if i == idx {
                amounts.push_back(received as u128);
            } else {
                amounts.push_back(0u128);
            }
        }

        Self::authorize_pool_transfer(&env, &asset, &pool_addr, received);
        let (_, shares_minted) = client.deposit(&env.current_contract_address(), &amounts, &1u128);
        if shares_minted == 0 {
            return Err(AquariusAdapterError::SlippageExceeded);
        }

        let post_val = Self::refresh_pool_value(&env)?;
        let max_slip = Self::max_slippage_bps_val(&env) as i128;
        let min_gain = received
            .checked_mul((BPS_DENOM as i128) - max_slip)
            .ok_or(AquariusAdapterError::Overflow)?
            / (BPS_DENOM as i128);
        if post_val < pre_pool_val.saturating_add(min_gain) {
            return Err(AquariusAdapterError::SlippageExceeded);
        }

        let principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::Principal)
            .unwrap_or(0);
        let new_principal = principal
            .checked_add(received)
            .ok_or(AquariusAdapterError::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::Principal, &new_principal);

        let new_real = Self::query_live_assets(&env)?;
        let last_accrued: i128 = env
            .storage()
            .instance()
            .get(&DataKey::LastAccruedAssets)
            .unwrap_or(0);
        let next_last = last_accrued
            .checked_add(received)
            .ok_or(AquariusAdapterError::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::LastAccruedAssets, &next_last);
        Self::bump_ttl(&env);

        AdapterDeposited {
            router,
            amount: received,
            new_real_assets: new_real,
        }
        .publish(&env);
        Ok(new_real)
    }

    pub fn withdraw(env: Env, amount: i128) -> Result<i128, AquariusAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();
        if amount <= 0 {
            return Err(AquariusAdapterError::InvalidAmount);
        }

        let asset = Self::asset(&env)?;
        let token_client = token::Client::new(&env, &asset);
        let mut available_idle = token_client.balance(&env.current_contract_address());

        if available_idle < amount {
            let shortfall = amount - available_idle;
            let (my_shares, pool_val) = Self::query_pool_assets(&env)?;
            if my_shares == 0 || pool_val <= 0 {
                return Err(AquariusAdapterError::InsufficientLiquidity);
            }
            let shortfall_u =
                u128::try_from(shortfall).map_err(|_| AquariusAdapterError::Overflow)?;
            let pool_u = u128::try_from(pool_val).map_err(|_| AquariusAdapterError::Overflow)?;
            let mut shares_to_burn = shortfall_u
                .checked_mul(my_shares)
                .and_then(|v| v.checked_add(pool_u - 1))
                .ok_or(AquariusAdapterError::Overflow)?
                / pool_u;
            if shares_to_burn == 0 {
                shares_to_burn = 1;
            }
            if shares_to_burn > my_shares {
                shares_to_burn = my_shares;
            }
            let got = Self::withdraw_shares_from_pool(&env, shares_to_burn, true)?;
            available_idle = available_idle
                .checked_add(got)
                .ok_or(AquariusAdapterError::Overflow)?;
        }

        let transfer_amt = if available_idle < amount {
            available_idle
        } else {
            amount
        };
        if transfer_amt <= 0 {
            return Err(AquariusAdapterError::InsufficientLiquidity);
        }

        token_client.transfer(&env.current_contract_address(), &router, &transfer_amt);

        let principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::Principal)
            .unwrap_or(0);
        let new_principal = if principal > transfer_amt {
            principal - transfer_amt
        } else {
            0
        };
        env.storage()
            .instance()
            .set(&DataKey::Principal, &new_principal);

        let prev_cached: i128 = env
            .storage()
            .instance()
            .get(&DataKey::CachedPoolAssets)
            .unwrap_or(0);
        let _ = Self::refresh_cached_pool_assets(&env, prev_cached.saturating_sub(transfer_amt));
        let new_real = Self::query_live_assets(&env)?;
        let last_accrued: i128 = env
            .storage()
            .instance()
            .get(&DataKey::LastAccruedAssets)
            .unwrap_or(0);
        let next_last = if last_accrued > transfer_amt {
            last_accrued - transfer_amt
        } else {
            0
        };
        env.storage()
            .instance()
            .set(&DataKey::LastAccruedAssets, &next_last);
        Self::bump_ttl(&env);

        AdapterWithdrawn {
            router,
            amount: transfer_amt,
            new_real_assets: new_real,
        }
        .publish(&env);
        Ok(transfer_amt)
    }

    pub fn accrue_yield(env: Env) -> Result<i128, AquariusAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();
        Self::refresh_pool_value(&env)?;
        let current = Self::query_live_assets(&env)?;
        let last: i128 = env
            .storage()
            .instance()
            .get(&DataKey::LastAccruedAssets)
            .unwrap_or(0);
        let delta = if current > last { current - last } else { 0 };
        env.storage()
            .instance()
            .set(&DataKey::LastAccruedAssets, &current);
        Self::bump_ttl(&env);

        AdapterYieldAccrued {
            delta_yield: delta,
            total_assets: current,
        }
        .publish(&env);
        Ok(delta)
    }

    /// Exit rehearsal. Deposits `amount` (0 to test the current position), withdraws everything, then always
    /// fails with `salt << 14 | recovered_bps` so that no state change survives. The caller's salt is never
    /// passed on, so a venue that fails with a made-up code cannot pose as a result.
    pub fn rehearse_exit(env: Env, amount: i128, salt: u32) -> Result<i128, AquariusAdapterError> {
        let mut claimed = Self::query_live_assets(&env)?;
        if amount > 0 {
            Self::deposit(env.clone(), amount)?;
            claimed = claimed
                .checked_add(amount)
                .ok_or(AquariusAdapterError::Overflow)?;
        }
        let recovered = Self::emergency_unwind(env.clone())?;
        let bps = if claimed > 0 {
            (recovered
                .checked_mul(10_000)
                .ok_or(AquariusAdapterError::Overflow)?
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

    pub fn emergency_unwind(env: Env) -> Result<i128, AquariusAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();

        let (my_shares, _) = Self::query_pool_assets(&env)?;
        if my_shares > 0 {
            let _ = Self::withdraw_shares_from_pool(&env, my_shares, false)?;
        }

        let asset = Self::asset(&env)?;
        let token_client = token::Client::new(&env, &asset);
        let bal = token_client.balance(&env.current_contract_address());
        if bal > 0 {
            token_client.transfer(&env.current_contract_address(), &router, &bal);
        }

        env.storage().instance().set(&DataKey::Principal, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::LastAccruedAssets, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::CachedPoolAssets, &0i128);
        Self::bump_ttl(&env);

        AdapterUnwound {
            router,
            amount_returned: bal,
        }
        .publish(&env);
        Ok(bal)
    }

    pub fn update_metrics(
        env: Env,
        apy_bps: u32,
        utilization_bps: u32,
        backstop_bps: u32,
    ) -> Result<(), AquariusAdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        if utilization_bps > 10_000 || apy_bps > MAX_APY_BPS {
            return Err(AquariusAdapterError::InvalidConfig);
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
        reward_token: Address,
        to: Address,
    ) -> Result<i128, AquariusAdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        let asset = Self::asset(&env)?;
        // The position token is depositor money, not a reward.
        let share_token = AquariusPoolClient::new(&env, &Self::pool(&env)?).share_id();
        if reward_token == asset || reward_token == share_token {
            return Err(AquariusAdapterError::InvalidAsset);
        }
        let client = token::Client::new(&env, &reward_token);
        let bal = client.balance(&env.current_contract_address());
        if bal <= 0 {
            return Ok(0);
        }
        client.transfer(&env.current_contract_address(), &to, &bal);
        Self::bump_ttl(&env);
        RewardTokenSwept {
            token: reward_token,
            to,
            amount: bal,
        }
        .publish(&env);
        Ok(bal)
    }

    pub fn set_max_slippage_bps(env: Env, bps: u32) -> Result<(), AquariusAdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        if bps == 0 || bps > 500 {
            return Err(AquariusAdapterError::InvalidConfig);
        }
        env.storage().instance().set(&DataKey::MaxSlippageBps, &bps);
        Self::bump_ttl(&env);
        Ok(())
    }

    pub fn max_slippage_bps(env: Env) -> u32 {
        Self::max_slippage_bps_val(&env)
    }

    pub fn real_assets(env: Env) -> Result<i128, AquariusAdapterError> {
        Self::refresh_pool_value(&env)?;
        Self::query_live_assets(&env)
    }

    pub fn metrics(env: Env) -> Result<VenueMetrics, AquariusAdapterError> {
        let name: String = env
            .storage()
            .instance()
            .get(&DataKey::Name)
            .ok_or(AquariusAdapterError::NotInitialized)?;
        let protocol_tag: Symbol = env
            .storage()
            .instance()
            .get(&DataKey::ProtocolTag)
            .ok_or(AquariusAdapterError::NotInitialized)?;
        let risk_tier: u32 = env
            .storage()
            .instance()
            .get(&DataKey::RiskTier)
            .unwrap_or(2);
        let apy_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::ApyBps)
            .unwrap_or(780);
        let stored_util: u32 = env
            .storage()
            .instance()
            .get(&DataKey::UtilizationBps)
            .unwrap_or(5500);
        let backstop_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::BackstopBps)
            .unwrap_or(1400);
        let principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::Principal)
            .unwrap_or(0);

        let pool_addr = Self::pool(&env)?;
        let pool_client = AquariusPoolClient::new(&env, &pool_addr);
        let utilization_bps = if pool_client.get_is_killed_deposit() {
            10_000
        } else {
            stored_util
        };
        Self::refresh_pool_value(&env)?;
        let real_assets = Self::query_live_assets(&env)?;

        Ok(VenueMetrics {
            name,
            protocol_tag,
            risk_tier,
            apy_bps,
            utilization_bps,
            backstop_bps,
            real_assets,
            principal,
        })
    }
}

#[cfg(test)]
mod test;
