#![no_std]
// This source builds to the exact bytes that are live, and these two suggestions would change them.
#![allow(
    clippy::manual_range_contains,
    clippy::needless_borrows_for_generic_args
)]
use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, token, Address, Env, String, Symbol,
};

const REHEARSAL_BPS_BITS: u32 = 14; // 0..=10_000 fits below the salt
const INSTANCE_TTL_THRESHOLD: u32 = 17_280 * 30;
const INSTANCE_TTL_EXTEND: u32 = 17_280 * 150;
const MAX_APY_BPS: u32 = 2_000;

const DEFAULT_MAX_SLIPPAGE_BPS: u32 = 150;
const BPS_DENOM: i128 = 10_000;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum OracleAsset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct OracleGuardConfig {
    pub oracle: Address,
    pub asset_sym: Symbol,
    pub other_sym: Symbol,
    pub max_deviation_bps: u32,
    pub max_age_secs: u64,
}

#[allow(dead_code)]
#[contractclient(name = "ReflectorClient")]
pub trait ReflectorInterface {
    fn decimals(env: Env) -> u32;
    fn lastprice(env: Env, asset: OracleAsset) -> Option<PriceData>;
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

const REF_STEP_SECS: u64 = 300;
const REF_STEP_BPS: u128 = 100;
const REF_MAX_DEVIATION_BPS: u128 = 100;

#[allow(dead_code)]
#[contractclient(name = "SoroswapPairClient")]
pub trait SoroswapPairInterface {
    fn token_0(env: Env) -> Address;
    fn token_1(env: Env) -> Address;
    fn get_reserves(env: Env) -> (i128, i128);
    fn total_supply(env: Env) -> i128;
    fn balance(env: Env, id: Address) -> i128;
    fn transfer(env: Env, from: Address, to: Address, amount: i128);
    fn deposit(env: Env, to: Address) -> i128;
    fn withdraw(env: Env, to: Address) -> (i128, i128);
    fn swap(env: Env, amount_0_out: i128, amount_1_out: i128, to: Address);
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    PendingAdmin,
    Router,
    Asset,
    Pair,
    Name,
    ProtocolTag,
    RiskTier,
    ApyBps,
    UtilizationBps,
    BackstopBps,
    Principal,
    LastAccruedAssets,
    MaxSlippageBps,
    OracleGuard,
    RefPrice,
    /// The pool's other token, and whether the vault asset is token 0.
    OtherToken,
}

/// The pool price the adapter last accepted. Deposits must trade close to it.
#[contracttype]
#[derive(Clone)]
pub struct RefPrice {
    pub ratio: u128,
    pub updated_at: u64,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum SoroswapAdapterError {
    NotInitialized = 1,
    InvalidAmount = 2,
    InsufficientLiquidity = 3,
    Overflow = 4,
    Unauthorized = 5,
    NoPendingAdmin = 6,
    InvalidConfig = 7,
    InvalidAsset = 8,
    SlippageExceeded = 9,
    OracleStale = 10,
    PriceManipulated = 11,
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
pub struct VaneSoroswapAdapter;

impl VaneSoroswapAdapter {
    fn bump_ttl(env: &Env) {
        let max_ttl = env.storage().max_ttl();
        let ext = INSTANCE_TTL_EXTEND.min(max_ttl);
        let thr = INSTANCE_TTL_THRESHOLD.min(ext);
        env.storage().instance().extend_ttl(thr, ext);
    }

    fn router(env: &Env) -> Result<Address, SoroswapAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Router)
            .ok_or(SoroswapAdapterError::NotInitialized)
    }

    fn admin(env: &Env) -> Result<Address, SoroswapAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(SoroswapAdapterError::NotInitialized)
    }

    fn asset(env: &Env) -> Result<Address, SoroswapAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Asset)
            .ok_or(SoroswapAdapterError::NotInitialized)
    }

    fn pair(env: &Env) -> Result<Address, SoroswapAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Pair)
            .ok_or(SoroswapAdapterError::NotInitialized)
    }

    fn max_slippage_bps_val(env: &Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::MaxSlippageBps)
            .unwrap_or(DEFAULT_MAX_SLIPPAGE_BPS)
    }

    fn isqrt_u128(n: u128) -> u128 {
        if n <= 1 {
            return n;
        }
        let mut x0 = n >> 1;
        let mut x1 = (x0 + n / x0) >> 1;
        while x1 < x0 {
            x0 = x1;
            x1 = (x0 + n / x0) >> 1;
        }
        x0
    }

    fn query_oracle_prices(env: &Env) -> Result<Option<(i128, i128)>, SoroswapAdapterError> {
        let cfg: Option<OracleGuardConfig> = env.storage().instance().get(&DataKey::OracleGuard);
        let cfg = match cfg {
            Some(c) => c,
            None => return Ok(None),
        };
        let client = ReflectorClient::new(env, &cfg.oracle);
        let p_asset = client
            .lastprice(&OracleAsset::Other(cfg.asset_sym))
            .ok_or(SoroswapAdapterError::OracleStale)?;
        let p_other = client
            .lastprice(&OracleAsset::Other(cfg.other_sym))
            .ok_or(SoroswapAdapterError::OracleStale)?;
        if p_asset.price <= 0 || p_other.price <= 0 {
            return Err(SoroswapAdapterError::OracleStale);
        }
        let now = env.ledger().timestamp();
        if now.saturating_sub(p_asset.timestamp) > cfg.max_age_secs
            || now.saturating_sub(p_other.timestamp) > cfg.max_age_secs
        {
            return Err(SoroswapAdapterError::OracleStale);
        }
        Ok(Some((p_asset.price, p_other.price)))
    }

    fn assert_reserves_fair(
        env: &Env,
        r_asset: i128,
        r_other: i128,
    ) -> Result<(), SoroswapAdapterError> {
        let cfg: Option<OracleGuardConfig> = env.storage().instance().get(&DataKey::OracleGuard);
        let cfg = match cfg {
            Some(c) => c,
            None => return Ok(()),
        };
        let (p_asset, p_other) = match Self::query_oracle_prices(env)? {
            Some(p) => p,
            None => return Ok(()),
        };
        if r_asset <= 0 || r_other <= 0 {
            return Err(SoroswapAdapterError::InsufficientLiquidity);
        }
        let spot_ratio_1e7 = (r_asset as u128)
            .checked_mul(10_000_000)
            .ok_or(SoroswapAdapterError::Overflow)?
            / (r_other as u128);
        let oracle_ratio_1e7 = (p_other as u128)
            .checked_mul(10_000_000)
            .ok_or(SoroswapAdapterError::Overflow)?
            / (p_asset as u128);
        if oracle_ratio_1e7 == 0 {
            return Err(SoroswapAdapterError::OracleStale);
        }
        let diff = spot_ratio_1e7.abs_diff(oracle_ratio_1e7);
        let dev_bps = diff
            .checked_mul(10_000)
            .ok_or(SoroswapAdapterError::Overflow)?
            / oracle_ratio_1e7;
        if dev_bps > cfg.max_deviation_bps as u128 {
            return Err(SoroswapAdapterError::PriceManipulated);
        }
        Ok(())
    }

    fn spot_ratio(r_asset: i128, r_other: i128) -> Option<u128> {
        if r_asset <= 0 || r_other <= 0 {
            return None;
        }
        Some((r_asset as u128).checked_mul(1_000_000_000_000)? / r_other as u128)
    }

    /// Follows the pool price, at most `REF_STEP_BPS` per `REF_STEP_SECS`, so one transaction cannot drag it along.
    fn follow_price(env: &Env) -> Result<(), SoroswapAdapterError> {
        let (_, _, _, r_asset, r_other) = Self::pair_tokens_and_reserves(env)?;
        let Some(spot) = Self::spot_ratio(r_asset, r_other) else {
            return Ok(());
        };
        let now = env.ledger().timestamp();
        let last: Option<RefPrice> = env.storage().instance().get(&DataKey::RefPrice);
        let ratio = match last {
            None => spot,
            Some(r) if now < r.updated_at.saturating_add(REF_STEP_SECS) => return Ok(()),
            Some(r) => {
                let step = r.ratio / 10_000 * REF_STEP_BPS;
                spot.clamp(r.ratio.saturating_sub(step), r.ratio.saturating_add(step))
            }
        };
        env.storage().instance().set(
            &DataKey::RefPrice,
            &RefPrice {
                ratio,
                updated_at: now,
            },
        );
        Ok(())
    }

    /// Slippage limits read the same pool, so they pass on a price someone moved a moment ago. This check does not.
    fn assert_price_settled(
        env: &Env,
        r_asset: i128,
        r_other: i128,
    ) -> Result<(), SoroswapAdapterError> {
        let last: Option<RefPrice> = env.storage().instance().get(&DataKey::RefPrice);
        let (Some(spot), Some(r)) = (Self::spot_ratio(r_asset, r_other), last) else {
            return Err(SoroswapAdapterError::PriceManipulated);
        };
        if spot.abs_diff(r.ratio) > r.ratio / 10_000 * REF_MAX_DEVIATION_BPS {
            return Err(SoroswapAdapterError::PriceManipulated);
        }
        Ok(())
    }

    /// The adapter's own trade moves the pool too. The reference moves by the same factor, or the next deposit
    /// would be refused because of this one.
    fn follow_own_trade(
        env: &Env,
        r_asset: i128,
        r_other: i128,
    ) -> Result<(), SoroswapAdapterError> {
        let (_, _, _, a_now, o_now) = Self::pair_tokens_and_reserves(env)?;
        let last: Option<RefPrice> = env.storage().instance().get(&DataKey::RefPrice);
        if let (Some(before), Some(after), Some(r)) = (
            Self::spot_ratio(r_asset, r_other),
            Self::spot_ratio(a_now, o_now),
            last,
        ) {
            if before > 0 {
                let ratio = r
                    .ratio
                    .checked_mul(after)
                    .ok_or(SoroswapAdapterError::Overflow)?
                    / before;
                env.storage()
                    .instance()
                    .set(&DataKey::RefPrice, &RefPrice { ratio, ..r });
            }
        }
        Ok(())
    }

    /// Changing how the position is valued while it holds money would let the admin set the share price.
    fn assert_no_position(env: &Env) -> Result<(), SoroswapAdapterError> {
        let pair = SoroswapPairClient::new(env, &Self::pair(env)?);
        if pair.balance(&env.current_contract_address()) > 0 {
            return Err(SoroswapAdapterError::InvalidConfig);
        }
        Ok(())
    }

    fn get_amount_out(
        amount_in: i128,
        reserve_in: i128,
        reserve_out: i128,
    ) -> Result<i128, SoroswapAdapterError> {
        if amount_in <= 0 || reserve_in <= 0 || reserve_out <= 0 {
            return Ok(0);
        }
        let fee = amount_in
            .checked_mul(3)
            .ok_or(SoroswapAdapterError::Overflow)?
            .checked_add(999)
            .ok_or(SoroswapAdapterError::Overflow)?
            / 1_000;
        let net_in = amount_in
            .checked_sub(fee)
            .ok_or(SoroswapAdapterError::Overflow)?;
        if net_in <= 0 {
            return Ok(0);
        }
        let num = net_in
            .checked_mul(reserve_out)
            .ok_or(SoroswapAdapterError::Overflow)?;
        let den = reserve_in
            .checked_add(net_in)
            .ok_or(SoroswapAdapterError::Overflow)?;
        if den <= 0 {
            return Ok(0);
        }
        Ok(num / den)
    }

    fn pair_tokens_and_reserves(
        env: &Env,
    ) -> Result<(SoroswapPairClient<'_>, Address, bool, i128, i128), SoroswapAdapterError> {
        let pair_addr = Self::pair(env)?;
        let asset = Self::asset(env)?;
        let client = SoroswapPairClient::new(env, &pair_addr);
        // A pool never changes its tokens. Every call into it costs memory, and a deposit that rehearses the exit
        // runs into the network's memory limit when it asks for them each time.
        let s = env.storage().instance();
        let (other, asset_is_0): (Address, bool) = match s.get(&DataKey::OtherToken) {
            Some(known) => known,
            None => {
                let (t0, t1) = (client.token_0(), client.token_1());
                let found = if t0 == asset {
                    (t1, true)
                } else if t1 == asset {
                    (t0, false)
                } else {
                    return Err(SoroswapAdapterError::InvalidConfig);
                };
                s.set(&DataKey::OtherToken, &found);
                found
            }
        };
        let (r0, r1) = client.get_reserves();
        if asset_is_0 {
            Ok((client, other, true, r0, r1))
        } else {
            Ok((client, other, false, r1, r0))
        }
    }

    fn query_lp_value(env: &Env) -> Result<(i128, i128), SoroswapAdapterError> {
        let (client, _, _, r_asset, r_other) = Self::pair_tokens_and_reserves(env)?;
        let lp = client.balance(&env.current_contract_address());
        if lp <= 0 {
            return Ok((0, 0));
        }
        let ts = client.total_supply();
        if ts <= 0 {
            return Ok((lp, 0));
        }
        if let Some((p_asset, p_other)) = Self::query_oracle_prices(env)? {
            if r_asset > 0 && r_other > 0 {
                // Fair LP valuation: 2 * sqrt(r_asset * r_other * p_other / p_asset)
                let k = (r_asset as u128)
                    .checked_mul(r_other as u128)
                    .ok_or(SoroswapAdapterError::Overflow)?;
                let sqrt_k = Self::isqrt_u128(k);
                let ratio_1e14 = (p_other as u128)
                    .checked_mul(100_000_000_000_000)
                    .ok_or(SoroswapAdapterError::Overflow)?
                    / (p_asset as u128);
                let sqrt_ratio_1e7 = Self::isqrt_u128(ratio_1e14);
                let total_pool_val = sqrt_k
                    .checked_mul(2)
                    .and_then(|v| v.checked_mul(sqrt_ratio_1e7))
                    .ok_or(SoroswapAdapterError::Overflow)?
                    / 10_000_000;
                let lp_val_u = (lp as u128)
                    .checked_mul(total_pool_val)
                    .ok_or(SoroswapAdapterError::Overflow)?
                    / (ts as u128);
                let lp_val =
                    i128::try_from(lp_val_u).map_err(|_| SoroswapAdapterError::Overflow)?;
                return Ok((lp, lp_val));
            }
        }
        let my_asset = lp
            .checked_mul(r_asset)
            .ok_or(SoroswapAdapterError::Overflow)?
            / ts;
        let my_other = lp
            .checked_mul(r_other)
            .ok_or(SoroswapAdapterError::Overflow)?
            / ts;
        let other_in_asset = if my_other > 0 && r_other > my_other && r_asset > my_asset {
            Self::get_amount_out(my_other, r_other - my_other, r_asset - my_asset)?
        } else {
            0
        };
        let lp_val = my_asset
            .checked_add(other_in_asset)
            .ok_or(SoroswapAdapterError::Overflow)?;
        Ok((lp, lp_val))
    }

    fn query_live_assets(env: &Env) -> Result<i128, SoroswapAdapterError> {
        let (_, lp_val) = Self::query_lp_value(env)?;
        let asset = Self::asset(env)?;
        let idle = token::Client::new(env, &asset).balance(&env.current_contract_address());
        lp_val
            .checked_add(idle)
            .ok_or(SoroswapAdapterError::Overflow)
    }

    fn swap_all_other_to_asset(env: &Env) -> Result<(), SoroswapAdapterError> {
        let pair_addr = Self::pair(env)?;
        let (client, other_token, asset_is_0, r_asset, r_other) =
            Self::pair_tokens_and_reserves(env)?;
        let other_client = token::Client::new(env, &other_token);
        let other_bal = other_client.balance(&env.current_contract_address());
        if other_bal <= 0 {
            return Ok(());
        }
        let out_asset = Self::get_amount_out(other_bal, r_other, r_asset)?;
        if out_asset <= 0 {
            return Ok(());
        }
        other_client.transfer(&env.current_contract_address(), &pair_addr, &other_bal);
        let (out0, out1) = if asset_is_0 {
            (out_asset, 0i128)
        } else {
            (0i128, out_asset)
        };
        client.swap(&out0, &out1, &env.current_contract_address());
        Ok(())
    }
}

#[contractimpl]
impl VaneSoroswapAdapter {
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        env: Env,
        admin: Address,
        router: Address,
        asset: Address,
        pair: Address,
        name: String,
        protocol_tag: Symbol,
        risk_tier: u32,
        apy_bps: u32,
        utilization_bps: u32,
        backstop_bps: u32,
    ) -> Result<(), SoroswapAdapterError> {
        if risk_tier < 1 || risk_tier > 3 || utilization_bps > 10_000 || apy_bps > MAX_APY_BPS {
            return Err(SoroswapAdapterError::InvalidConfig);
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Router, &router);
        env.storage().instance().set(&DataKey::Asset, &asset);
        env.storage().instance().set(&DataKey::Pair, &pair);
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
        Self::follow_price(&env)?;
        Self::bump_ttl(&env);
        Ok(())
    }

    pub fn propose_admin(env: Env, new_admin: Address) -> Result<(), SoroswapAdapterError> {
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

    pub fn accept_admin(env: Env) -> Result<(), SoroswapAdapterError> {
        let pending: Address = env
            .storage()
            .instance()
            .get(&DataKey::PendingAdmin)
            .ok_or(SoroswapAdapterError::NoPendingAdmin)?;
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

    pub fn deposit(env: Env, amount: i128) -> Result<i128, SoroswapAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();
        if amount <= 0 {
            return Err(SoroswapAdapterError::InvalidAmount);
        }

        let asset = Self::asset(&env)?;
        let pair_addr = Self::pair(&env)?;
        let real_before = Self::query_live_assets(&env)?;
        let (client, other_token, asset_is_0, r_asset, r_other) =
            Self::pair_tokens_and_reserves(&env)?;
        Self::assert_reserves_fair(&env, r_asset, r_other)?;
        Self::assert_price_settled(&env, r_asset, r_other)?;

        let asset_client = token::Client::new(&env, &asset);
        let bal_before = asset_client.balance(&env.current_contract_address());
        asset_client.transfer(&router, &env.current_contract_address(), &amount);
        let bal_after = asset_client.balance(&env.current_contract_address());
        let received = bal_after
            .checked_sub(bal_before)
            .ok_or(SoroswapAdapterError::Overflow)?;
        if received <= 0 {
            return Err(SoroswapAdapterError::InvalidAmount);
        }

        let half = received / 2;
        if half > 0 {
            let out_other = Self::get_amount_out(half, r_asset, r_other)?;
            if out_other > 0 {
                asset_client.transfer(&env.current_contract_address(), &pair_addr, &half);
                let (out0, out1) = if asset_is_0 {
                    (0i128, out_other)
                } else {
                    (out_other, 0i128)
                };
                client.swap(&out0, &out1, &env.current_contract_address());
            }
        }

        let (_, _, _, r_asset_now, r_other_now) = Self::pair_tokens_and_reserves(&env)?;
        let other_client = token::Client::new(&env, &other_token);
        let bal_asset = asset_client.balance(&env.current_contract_address());
        let bal_other = other_client.balance(&env.current_contract_address());
        let mut lp_minted: i128 = 0;
        if bal_asset > 0 && bal_other > 0 && r_asset_now > 0 && r_other_now > 0 {
            let ideal_asset = bal_other
                .checked_mul(r_asset_now)
                .ok_or(SoroswapAdapterError::Overflow)?
                / r_other_now;
            let (send_asset, send_other) = if ideal_asset > 0 && ideal_asset <= bal_asset {
                (ideal_asset, bal_other)
            } else {
                let ideal_other = bal_asset
                    .checked_mul(r_other_now)
                    .ok_or(SoroswapAdapterError::Overflow)?
                    / r_asset_now;
                (bal_asset, ideal_other.min(bal_other))
            };
            if send_asset > 0 && send_other > 0 {
                asset_client.transfer(&env.current_contract_address(), &pair_addr, &send_asset);
                other_client.transfer(&env.current_contract_address(), &pair_addr, &send_other);
                lp_minted = client.deposit(&env.current_contract_address());
            }
        }
        if lp_minted <= 0 {
            return Err(SoroswapAdapterError::SlippageExceeded);
        }

        let new_real = Self::query_live_assets(&env)?;
        let max_slip = Self::max_slippage_bps_val(&env) as i128;
        let min_gain = received
            .checked_mul(BPS_DENOM - max_slip)
            .ok_or(SoroswapAdapterError::Overflow)?
            / BPS_DENOM;
        if new_real < real_before.saturating_add(min_gain) {
            return Err(SoroswapAdapterError::SlippageExceeded);
        }

        Self::follow_own_trade(&env, r_asset, r_other)?;

        let principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::Principal)
            .unwrap_or(0);
        let new_principal = principal
            .checked_add(received)
            .ok_or(SoroswapAdapterError::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::Principal, &new_principal);

        let last_accrued: i128 = env
            .storage()
            .instance()
            .get(&DataKey::LastAccruedAssets)
            .unwrap_or(0);
        let next_last = last_accrued
            .checked_add(received)
            .ok_or(SoroswapAdapterError::Overflow)?;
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

    pub fn withdraw(env: Env, amount: i128) -> Result<i128, SoroswapAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();
        if amount <= 0 {
            return Err(SoroswapAdapterError::InvalidAmount);
        }

        let asset = Self::asset(&env)?;
        let pair_addr = Self::pair(&env)?;
        let asset_client = token::Client::new(&env, &asset);
        let mut available_idle = asset_client.balance(&env.current_contract_address());
        let mut had_full_coverage = available_idle >= amount;

        if available_idle < amount {
            let (_, _, _, r_asset, r_other) = Self::pair_tokens_and_reserves(&env)?;
            Self::assert_reserves_fair(&env, r_asset, r_other)?;
            let shortfall = amount - available_idle;
            let (my_lp, lp_val) = Self::query_lp_value(&env)?;
            if my_lp <= 0 || lp_val <= 0 {
                return Err(SoroswapAdapterError::InsufficientLiquidity);
            }
            if available_idle.saturating_add(lp_val) >= amount {
                had_full_coverage = true;
            }
            let num = shortfall
                .checked_mul(my_lp)
                .ok_or(SoroswapAdapterError::Overflow)?;
            let base_lp = num
                .checked_add(lp_val - 1)
                .ok_or(SoroswapAdapterError::Overflow)?
                / lp_val;
            let mut lp_burn = base_lp
                .checked_mul(101)
                .ok_or(SoroswapAdapterError::Overflow)?
                / 100;
            if lp_burn <= 0 {
                lp_burn = 1;
            }
            if lp_burn > my_lp {
                lp_burn = my_lp;
            }

            let pair_client = SoroswapPairClient::new(&env, &pair_addr);
            pair_client.transfer(&env.current_contract_address(), &pair_addr, &lp_burn);
            let _ = pair_client.withdraw(&env.current_contract_address());
            Self::swap_all_other_to_asset(&env)?;
            Self::follow_own_trade(&env, r_asset, r_other)?;
            available_idle = asset_client.balance(&env.current_contract_address());
        }

        let transfer_amt = if available_idle < amount {
            available_idle
        } else {
            amount
        };
        if transfer_amt <= 0 {
            return Err(SoroswapAdapterError::InsufficientLiquidity);
        }
        if had_full_coverage {
            let max_slip = Self::max_slippage_bps_val(&env) as i128;
            let min_out = amount
                .checked_mul(BPS_DENOM - max_slip)
                .ok_or(SoroswapAdapterError::Overflow)?
                / BPS_DENOM;
            if transfer_amt < min_out {
                return Err(SoroswapAdapterError::SlippageExceeded);
            }
        }

        asset_client.transfer(&env.current_contract_address(), &router, &transfer_amt);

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

    pub fn accrue_yield(env: Env) -> Result<i128, SoroswapAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();
        Self::follow_price(&env)?;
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
    pub fn rehearse_exit(env: Env, amount: i128, salt: u32) -> Result<i128, SoroswapAdapterError> {
        let mut claimed = Self::query_live_assets(&env)?;
        if amount > 0 {
            Self::deposit(env.clone(), amount)?;
            claimed = claimed
                .checked_add(amount)
                .ok_or(SoroswapAdapterError::Overflow)?;
        }
        let recovered = Self::emergency_unwind(env.clone())?;
        let bps = if claimed > 0 {
            (recovered
                .checked_mul(10_000)
                .ok_or(SoroswapAdapterError::Overflow)?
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

    pub fn emergency_unwind(env: Env) -> Result<i128, SoroswapAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();

        let pair_addr = Self::pair(&env)?;
        let pair_client = SoroswapPairClient::new(&env, &pair_addr);
        let my_lp = pair_client.balance(&env.current_contract_address());
        if my_lp > 0 {
            pair_client.transfer(&env.current_contract_address(), &pair_addr, &my_lp);
            let _ = pair_client.withdraw(&env.current_contract_address());
        }
        Self::swap_all_other_to_asset(&env)?;

        let asset = Self::asset(&env)?;
        let asset_client = token::Client::new(&env, &asset);
        let bal = asset_client.balance(&env.current_contract_address());
        if bal > 0 {
            asset_client.transfer(&env.current_contract_address(), &router, &bal);
        }

        env.storage().instance().set(&DataKey::Principal, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::LastAccruedAssets, &0i128);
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
    ) -> Result<(), SoroswapAdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        if utilization_bps > 10_000 || apy_bps > MAX_APY_BPS {
            return Err(SoroswapAdapterError::InvalidConfig);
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
    ) -> Result<i128, SoroswapAdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        let asset = Self::asset(&env)?;
        // The position token and both pool tokens are depositor money, not a reward.
        let (_, other_token, _, _, _) = Self::pair_tokens_and_reserves(&env)?;
        if reward_token == asset || reward_token == other_token || reward_token == Self::pair(&env)?
        {
            return Err(SoroswapAdapterError::InvalidAsset);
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

    pub fn set_max_slippage_bps(env: Env, bps: u32) -> Result<(), SoroswapAdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        if bps == 0 || bps > 500 {
            return Err(SoroswapAdapterError::InvalidConfig);
        }
        env.storage().instance().set(&DataKey::MaxSlippageBps, &bps);
        Self::bump_ttl(&env);
        Ok(())
    }

    pub fn max_slippage_bps(env: Env) -> u32 {
        Self::max_slippage_bps_val(&env)
    }

    pub fn set_oracle_guard(
        env: Env,
        oracle: Address,
        asset_sym: Symbol,
        other_sym: Symbol,
        max_deviation_bps: u32,
        max_age_secs: u64,
    ) -> Result<(), SoroswapAdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        if max_deviation_bps == 0 || max_deviation_bps > 1_000 || max_age_secs == 0 {
            return Err(SoroswapAdapterError::InvalidConfig);
        }
        Self::assert_no_position(&env)?;
        let cfg = OracleGuardConfig {
            oracle,
            asset_sym,
            other_sym,
            max_deviation_bps,
            max_age_secs,
        };
        env.storage().instance().set(&DataKey::OracleGuard, &cfg);
        Self::bump_ttl(&env);
        Ok(())
    }

    pub fn clear_oracle_guard(env: Env) -> Result<(), SoroswapAdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        Self::assert_no_position(&env)?;
        env.storage().instance().remove(&DataKey::OracleGuard);
        Self::bump_ttl(&env);
        Ok(())
    }

    pub fn oracle_guard(env: Env) -> Option<OracleGuardConfig> {
        env.storage().instance().get(&DataKey::OracleGuard)
    }

    pub fn real_assets(env: Env) -> Result<i128, SoroswapAdapterError> {
        Self::query_live_assets(&env)
    }

    pub fn metrics(env: Env) -> Result<VenueMetrics, SoroswapAdapterError> {
        let name: String = env
            .storage()
            .instance()
            .get(&DataKey::Name)
            .ok_or(SoroswapAdapterError::NotInitialized)?;
        let protocol_tag: Symbol = env
            .storage()
            .instance()
            .get(&DataKey::ProtocolTag)
            .ok_or(SoroswapAdapterError::NotInitialized)?;
        let risk_tier: u32 = env
            .storage()
            .instance()
            .get(&DataKey::RiskTier)
            .unwrap_or(1);
        let apy_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::ApyBps)
            .unwrap_or(810);
        let stored_util: u32 = env
            .storage()
            .instance()
            .get(&DataKey::UtilizationBps)
            .unwrap_or(5200);
        let backstop_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::BackstopBps)
            .unwrap_or(1350);
        let principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::Principal)
            .unwrap_or(0);

        let pair_addr = Self::pair(&env)?;
        let pair_client = SoroswapPairClient::new(&env, &pair_addr);
        let lp = pair_client.balance(&env.current_contract_address());
        let ts = pair_client.total_supply();
        let utilization_bps = if ts > 0 && lp > 0 {
            ((lp * 10_000 / ts) as u32).min(10_000)
        } else {
            stored_util.min(10_000)
        };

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
