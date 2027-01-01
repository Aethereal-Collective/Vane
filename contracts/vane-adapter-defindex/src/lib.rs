#![no_std]
// This source builds to the exact bytes that are live, and these two suggestions would change them.
#![allow(
    clippy::manual_range_contains,
    clippy::needless_borrows_for_generic_args
)]
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, token, vec, Address, Env, IntoVal, String, Symbol, Val, Vec,
};

const REHEARSAL_BPS_BITS: u32 = 14; // 0..=10_000 fits below the salt
const INSTANCE_TTL_THRESHOLD: u32 = 17_280 * 30;
const INSTANCE_TTL_EXTEND: u32 = 17_280 * 150;
const MAX_APY_BPS: u32 = 2_000;
const DEFAULT_MAX_SLIPPAGE_BPS: u32 = 150;
const BPS_DENOM: i128 = 10_000;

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
#[contractclient(name = "DeFindexVaultClient")]
pub trait DeFindexVaultInterface {
    fn balance(env: Env, id: Address) -> i128;
    fn get_asset_amounts_per_shares(env: Env, vault_shares: i128) -> Vec<i128>;
    fn withdraw(
        env: Env,
        withdraw_shares: i128,
        min_amounts_out: Vec<i128>,
        from: Address,
    ) -> Vec<i128>;
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    PendingAdmin,
    Router,
    Asset,
    DefindexVault,
    Name,
    ProtocolTag,
    RiskTier,
    ApyBps,
    UtilizationBps,
    BackstopBps,
    Principal,
    LastAccruedAssets,
    MaxSlippageBps,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum DefindexAdapterError {
    NotInitialized = 1,
    InvalidAmount = 2,
    InsufficientLiquidity = 3,
    Overflow = 4,
    Unauthorized = 5,
    NoPendingAdmin = 6,
    InvalidConfig = 7,
    InvalidAsset = 8,
    SlippageExceeded = 9,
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
pub struct VaneDefindexAdapter;

impl VaneDefindexAdapter {
    fn bump_ttl(env: &Env) {
        let max_ttl = env.storage().max_ttl();
        let ext = INSTANCE_TTL_EXTEND.min(max_ttl);
        let thr = INSTANCE_TTL_THRESHOLD.min(ext);
        env.storage().instance().extend_ttl(thr, ext);
    }

    fn router(env: &Env) -> Result<Address, DefindexAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Router)
            .ok_or(DefindexAdapterError::NotInitialized)
    }

    fn admin(env: &Env) -> Result<Address, DefindexAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(DefindexAdapterError::NotInitialized)
    }

    fn asset(env: &Env) -> Result<Address, DefindexAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::Asset)
            .ok_or(DefindexAdapterError::NotInitialized)
    }

    fn vault(env: &Env) -> Result<Address, DefindexAdapterError> {
        env.storage()
            .instance()
            .get(&DataKey::DefindexVault)
            .ok_or(DefindexAdapterError::NotInitialized)
    }

    fn max_slippage_bps_val(env: &Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::MaxSlippageBps)
            .unwrap_or(DEFAULT_MAX_SLIPPAGE_BPS)
    }

    fn authorize_vault_transfer(env: &Env, asset: &Address, vault: &Address, amount: i128) {
        let from = env.current_contract_address();
        env.authorize_as_current_contract(vec![
            env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: asset.clone(),
                    fn_name: Symbol::new(env, "transfer"),
                    args: (from, vault.clone(), amount).into_val(env),
                },
                sub_invocations: vec![env],
            }),
        ]);
    }

    fn query_vault_assets(env: &Env) -> Result<(i128, i128), DefindexAdapterError> {
        let vault_addr = Self::vault(env)?;
        let client = DeFindexVaultClient::new(env, &vault_addr);
        let shares = client.balance(&env.current_contract_address());
        if shares <= 0 {
            return Ok((0, 0));
        }
        let amounts = client.get_asset_amounts_per_shares(&shares);
        let underlying = amounts.get(0).unwrap_or(0);
        Ok((shares, underlying.max(0)))
    }

    fn query_live_assets(env: &Env) -> Result<i128, DefindexAdapterError> {
        let (_, underlying) = Self::query_vault_assets(env)?;
        let asset_addr = Self::asset(env)?;
        let idle = token::Client::new(env, &asset_addr).balance(&env.current_contract_address());
        underlying
            .checked_add(idle)
            .ok_or(DefindexAdapterError::Overflow)
    }

    fn withdraw_shares_from_vault(
        env: &Env,
        shares_to_burn: i128,
        enforce_slippage: bool,
    ) -> Result<i128, DefindexAdapterError> {
        if shares_to_burn <= 0 {
            return Ok(0);
        }
        let vault_addr = Self::vault(env)?;
        let asset_addr = Self::asset(env)?;
        let token_client = token::Client::new(env, &asset_addr);
        let bal_before = token_client.balance(&env.current_contract_address());
        let client = DeFindexVaultClient::new(env, &vault_addr);
        let min_amount = if enforce_slippage {
            let expected = client
                .get_asset_amounts_per_shares(&shares_to_burn)
                .get(0)
                .unwrap_or(0)
                .max(0);
            let max_slip = Self::max_slippage_bps_val(env) as i128;
            expected
                .checked_mul(BPS_DENOM - max_slip)
                .ok_or(DefindexAdapterError::Overflow)?
                / BPS_DENOM
        } else {
            0i128
        };
        let min_out = vec![env, min_amount];
        let _out = client.withdraw(&shares_to_burn, &min_out, &env.current_contract_address());
        let bal_after = token_client.balance(&env.current_contract_address());
        let received = bal_after
            .checked_sub(bal_before)
            .ok_or(DefindexAdapterError::Overflow)?;
        if enforce_slippage && received < min_amount {
            return Err(DefindexAdapterError::SlippageExceeded);
        }
        Ok(received)
    }
}

#[contractimpl]
impl VaneDefindexAdapter {
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        env: Env,
        admin: Address,
        router: Address,
        asset: Address,
        defindex_vault: Address,
        name: String,
        protocol_tag: Symbol,
        risk_tier: u32,
        apy_bps: u32,
        utilization_bps: u32,
        backstop_bps: u32,
    ) -> Result<(), DefindexAdapterError> {
        if risk_tier < 1 || risk_tier > 3 || utilization_bps > 10_000 || apy_bps > MAX_APY_BPS {
            return Err(DefindexAdapterError::InvalidConfig);
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Router, &router);
        env.storage().instance().set(&DataKey::Asset, &asset);
        env.storage()
            .instance()
            .set(&DataKey::DefindexVault, &defindex_vault);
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
        Self::bump_ttl(&env);
        Ok(())
    }

    pub fn propose_admin(env: Env, new_admin: Address) -> Result<(), DefindexAdapterError> {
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

    pub fn accept_admin(env: Env) -> Result<(), DefindexAdapterError> {
        let pending: Address = env
            .storage()
            .instance()
            .get(&DataKey::PendingAdmin)
            .ok_or(DefindexAdapterError::NoPendingAdmin)?;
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

    pub fn deposit(env: Env, amount: i128) -> Result<i128, DefindexAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();
        if amount <= 0 {
            return Err(DefindexAdapterError::InvalidAmount);
        }

        let asset = Self::asset(&env)?;
        let vault = Self::vault(&env)?;
        let real_before = Self::query_live_assets(&env)?;
        let token_client = token::Client::new(&env, &asset);
        let bal_before = token_client.balance(&env.current_contract_address());
        token_client.transfer(&router, &env.current_contract_address(), &amount);
        let bal_after = token_client.balance(&env.current_contract_address());
        let received = bal_after
            .checked_sub(bal_before)
            .ok_or(DefindexAdapterError::Overflow)?;
        if received <= 0 {
            return Err(DefindexAdapterError::InvalidAmount);
        }

        let max_slip = Self::max_slippage_bps_val(&env) as i128;
        let min_amount = received
            .checked_mul(BPS_DENOM - max_slip)
            .ok_or(DefindexAdapterError::Overflow)?
            / BPS_DENOM;

        Self::authorize_vault_transfer(&env, &asset, &vault, received);
        let amounts_desired: Vec<i128> = vec![&env, received];
        let amounts_min: Vec<i128> = vec![&env, min_amount];
        let args: Vec<Val> = vec![
            &env,
            amounts_desired.into_val(&env),
            amounts_min.into_val(&env),
            env.current_contract_address().into_val(&env),
            false.into_val(&env),
        ];
        let _: Val = env.invoke_contract(&vault, &Symbol::new(&env, "deposit"), args);

        let new_real = Self::query_live_assets(&env)?;
        if new_real < real_before.saturating_add(min_amount) {
            return Err(DefindexAdapterError::SlippageExceeded);
        }

        let principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::Principal)
            .unwrap_or(0);
        let new_principal = principal
            .checked_add(received)
            .ok_or(DefindexAdapterError::Overflow)?;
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
            .ok_or(DefindexAdapterError::Overflow)?;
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

    pub fn withdraw(env: Env, amount: i128) -> Result<i128, DefindexAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();
        if amount <= 0 {
            return Err(DefindexAdapterError::InvalidAmount);
        }

        let asset = Self::asset(&env)?;
        let token_client = token::Client::new(&env, &asset);
        let mut available_idle = token_client.balance(&env.current_contract_address());

        if available_idle < amount {
            let shortfall = amount - available_idle;
            let (my_shares, vault_assets) = Self::query_vault_assets(&env)?;
            if my_shares <= 0 || vault_assets <= 0 {
                return Err(DefindexAdapterError::InsufficientLiquidity);
            }
            let num = shortfall
                .checked_mul(my_shares)
                .ok_or(DefindexAdapterError::Overflow)?;
            let mut shares_to_burn = num
                .checked_add(vault_assets - 1)
                .ok_or(DefindexAdapterError::Overflow)?
                / vault_assets;
            if shares_to_burn <= 0 {
                shares_to_burn = 1;
            }
            if shares_to_burn > my_shares {
                shares_to_burn = my_shares;
            }
            let got = Self::withdraw_shares_from_vault(&env, shares_to_burn, true)?;
            available_idle = available_idle
                .checked_add(got)
                .ok_or(DefindexAdapterError::Overflow)?;
        }

        let transfer_amt = if available_idle < amount {
            available_idle
        } else {
            amount
        };
        if transfer_amt <= 0 {
            return Err(DefindexAdapterError::InsufficientLiquidity);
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

    pub fn accrue_yield(env: Env) -> Result<i128, DefindexAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();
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
    pub fn rehearse_exit(env: Env, amount: i128, salt: u32) -> Result<i128, DefindexAdapterError> {
        let mut claimed = Self::query_live_assets(&env)?;
        if amount > 0 {
            Self::deposit(env.clone(), amount)?;
            claimed = claimed
                .checked_add(amount)
                .ok_or(DefindexAdapterError::Overflow)?;
        }
        let recovered = Self::emergency_unwind(env.clone())?;
        let bps = if claimed > 0 {
            (recovered
                .checked_mul(10_000)
                .ok_or(DefindexAdapterError::Overflow)?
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

    pub fn emergency_unwind(env: Env) -> Result<i128, DefindexAdapterError> {
        let router = Self::router(&env)?;
        router.require_auth();

        let (my_shares, _) = Self::query_vault_assets(&env)?;
        if my_shares > 0 {
            let _ = Self::withdraw_shares_from_vault(&env, my_shares, false)?;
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
    ) -> Result<(), DefindexAdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        if utilization_bps > 10_000 || apy_bps > MAX_APY_BPS {
            return Err(DefindexAdapterError::InvalidConfig);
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
    ) -> Result<i128, DefindexAdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        let asset = Self::asset(&env)?;
        // The position token is depositor money, not a reward.
        if reward_token == asset || reward_token == Self::vault(&env)? {
            return Err(DefindexAdapterError::InvalidAsset);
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

    pub fn set_max_slippage_bps(env: Env, bps: u32) -> Result<(), DefindexAdapterError> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        if bps == 0 || bps > 500 {
            return Err(DefindexAdapterError::InvalidConfig);
        }
        env.storage().instance().set(&DataKey::MaxSlippageBps, &bps);
        Self::bump_ttl(&env);
        Ok(())
    }

    pub fn max_slippage_bps(env: Env) -> u32 {
        Self::max_slippage_bps_val(&env)
    }

    pub fn real_assets(env: Env) -> Result<i128, DefindexAdapterError> {
        Self::query_live_assets(&env)
    }

    pub fn metrics(env: Env) -> Result<VenueMetrics, DefindexAdapterError> {
        let name: String = env
            .storage()
            .instance()
            .get(&DataKey::Name)
            .ok_or(DefindexAdapterError::NotInitialized)?;
        let protocol_tag: Symbol = env
            .storage()
            .instance()
            .get(&DataKey::ProtocolTag)
            .ok_or(DefindexAdapterError::NotInitialized)?;
        let risk_tier: u32 = env
            .storage()
            .instance()
            .get(&DataKey::RiskTier)
            .unwrap_or(1);
        let apy_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::ApyBps)
            .unwrap_or(580);
        let utilization_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::UtilizationBps)
            .unwrap_or(4500);
        let backstop_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::BackstopBps)
            .unwrap_or(2200);
        let principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::Principal)
            .unwrap_or(0);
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
