#![cfg(test)]

use super::*;
use soroban_sdk::{
    contract, contractimpl,
    testutils::Address as _,
    token::{Client as TokenClient, StellarAssetClient},
    vec, Address, Env, String, Symbol, Vec,
};

#[contract]
pub struct MockAquaPool;

#[contracttype]
#[derive(Clone)]
pub enum MockAquaKey {
    Asset,
    Reserve,
    TotalShares,
    Shares(Address),
    Killed,
    Broken,
}

#[contractimpl]
impl MockAquaPool {
    pub fn init(env: Env, asset: Address) {
        env.storage().instance().set(&MockAquaKey::Asset, &asset);
        env.storage().instance().set(&MockAquaKey::Reserve, &0u128);
        env.storage()
            .instance()
            .set(&MockAquaKey::TotalShares, &0u128);
        env.storage().instance().set(&MockAquaKey::Killed, &false);
    }

    pub fn donate_fee(env: Env, from: Address, amount: i128) {
        from.require_auth();
        let asset: Address = env.storage().instance().get(&MockAquaKey::Asset).unwrap();
        token::Client::new(&env, &asset).transfer(&from, &env.current_contract_address(), &amount);
        let r: u128 = env
            .storage()
            .instance()
            .get(&MockAquaKey::Reserve)
            .unwrap_or(0);
        env.storage()
            .instance()
            .set(&MockAquaKey::Reserve, &(r + amount as u128));
    }

    pub fn deposit(
        env: Env,
        user: Address,
        amounts: Vec<u128>,
        _min_shares: u128,
    ) -> (Vec<u128>, u128) {
        user.require_auth();
        let amt = amounts.get(1).unwrap_or(0);
        let asset: Address = env.storage().instance().get(&MockAquaKey::Asset).unwrap();
        token::Client::new(&env, &asset).transfer(
            &user,
            &env.current_contract_address(),
            &(amt as i128),
        );
        let r: u128 = env
            .storage()
            .instance()
            .get(&MockAquaKey::Reserve)
            .unwrap_or(0);
        let ts: u128 = env
            .storage()
            .instance()
            .get(&MockAquaKey::TotalShares)
            .unwrap_or(0);
        let minted = if ts == 0 || r == 0 { amt } else { amt * ts / r };
        let prev: u128 = env
            .storage()
            .instance()
            .get(&MockAquaKey::Shares(user.clone()))
            .unwrap_or(0);
        env.storage()
            .instance()
            .set(&MockAquaKey::Shares(user), &(prev + minted));
        env.storage()
            .instance()
            .set(&MockAquaKey::Reserve, &(r + amt));
        env.storage()
            .instance()
            .set(&MockAquaKey::TotalShares, &(ts + minted));
        (amounts, minted)
    }

    pub fn withdraw_one_coin(
        env: Env,
        user: Address,
        share_amount: u128,
        _i: u32,
        _min_amount: u128,
    ) -> Vec<u128> {
        user.require_auth();
        let prev: u128 = env
            .storage()
            .instance()
            .get(&MockAquaKey::Shares(user.clone()))
            .unwrap_or(0);
        assert!(share_amount <= prev);
        let r: u128 = env
            .storage()
            .instance()
            .get(&MockAquaKey::Reserve)
            .unwrap_or(0);
        let ts: u128 = env
            .storage()
            .instance()
            .get(&MockAquaKey::TotalShares)
            .unwrap_or(0);
        let out = share_amount * r / ts;
        env.storage()
            .instance()
            .set(&MockAquaKey::Shares(user.clone()), &(prev - share_amount));
        env.storage()
            .instance()
            .set(&MockAquaKey::Reserve, &(r - out));
        env.storage()
            .instance()
            .set(&MockAquaKey::TotalShares, &(ts - share_amount));
        let asset: Address = env.storage().instance().get(&MockAquaKey::Asset).unwrap();
        token::Client::new(&env, &asset).transfer(
            &env.current_contract_address(),
            &user,
            &(out as i128),
        );
        vec![&env, 0u128, out]
    }

    pub fn get_user_shares(env: Env, user: Address) -> u128 {
        env.storage()
            .instance()
            .get(&MockAquaKey::Shares(user))
            .unwrap_or(0)
    }

    pub fn calc_withdraw_one_coin(env: Env, share_amount: u128, _i: u32) -> u128 {
        let broken: bool = env
            .storage()
            .instance()
            .get(&MockAquaKey::Broken)
            .unwrap_or(false);
        assert!(!broken, "pool cannot quote");
        let r: u128 = env
            .storage()
            .instance()
            .get(&MockAquaKey::Reserve)
            .unwrap_or(0);
        let ts: u128 = env
            .storage()
            .instance()
            .get(&MockAquaKey::TotalShares)
            .unwrap_or(0);
        if ts == 0 {
            0
        } else {
            share_amount * r / ts
        }
    }

    pub fn get_is_killed_deposit(env: Env) -> bool {
        env.storage()
            .instance()
            .get(&MockAquaKey::Killed)
            .unwrap_or(false)
    }

    pub fn get_reserves(env: Env) -> Vec<u128> {
        let r: u128 = env
            .storage()
            .instance()
            .get(&MockAquaKey::Reserve)
            .unwrap_or(0);
        vec![&env, 0u128, r]
    }

    pub fn share_id(env: Env) -> Address {
        env.current_contract_address()
    }
}

#[test]
fn test_aquarius_adapter_deposit_accrue_withdraw_and_unwind() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let router = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let asset = sac.address();
    let token_admin = StellarAssetClient::new(&env, &asset);
    let token_client = TokenClient::new(&env, &asset);

    let pool_id = env.register(MockAquaPool, ());
    let pool_client = MockAquaPoolClient::new(&env, &pool_id);
    pool_client.init(&asset);

    let adapter_id = env.register(
        VaneAquariusAdapter,
        (
            admin.clone(),
            router.clone(),
            asset.clone(),
            pool_id.clone(),
            1u32,
            2u32,
            String::from_str(&env, "Aquarius Stable LP"),
            Symbol::new(&env, "aquarius"),
            2u32,
            780u32,
            5500u32,
            1400u32,
        ),
    );
    let adapter = VaneAquariusAdapterClient::new(&env, &adapter_id);

    token_admin.mint(&router, &500_0000000);
    let real_after = adapter.deposit(&500_0000000);
    assert_eq!(real_after, 500_0000000);

    // Swap fee accrues in pool; cached valuation refreshes on next state-changing pool CPI
    token_admin.mint(&admin, &25_0000000);
    pool_client.donate_fee(&admin, &25_0000000);

    // Partial withdraw triggers pool CPI and refreshes valuation
    let got = adapter.withdraw(&200_0000000);
    assert_eq!(got, 200_0000000);
    assert_eq!(token_client.balance(&router), 200_0000000);
    let delta = adapter.accrue_yield();
    assert_eq!(delta, 25_0000000);

    // Emergency unwind
    let unwound = adapter.emergency_unwind();
    assert!(unwound >= 324_9999999);
    assert_eq!(adapter.real_assets(), 0);
}

#[test]
fn test_aquarius_killed_pool_slippage_and_admin_controls() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let new_admin = Address::generate(&env);
    let router = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let asset = sac.address();
    let token_admin = StellarAssetClient::new(&env, &asset);

    let pool_id = env.register(MockAquaPool, ());
    let pool_client = MockAquaPoolClient::new(&env, &pool_id);
    pool_client.init(&asset);

    let adapter_id = env.register(
        VaneAquariusAdapter,
        (
            admin.clone(),
            router.clone(),
            asset.clone(),
            pool_id.clone(),
            1u32,
            2u32,
            String::from_str(&env, "Aquarius Stable LP"),
            Symbol::new(&env, "aquarius"),
            2u32,
            780u32,
            5500u32,
            1400u32,
        ),
    );
    let adapter = VaneAquariusAdapterClient::new(&env, &adapter_id);

    // Slippage setter bounds check
    assert_eq!(adapter.max_slippage_bps(), 150u32);
    adapter.set_max_slippage_bps(&100u32);
    assert_eq!(adapter.max_slippage_bps(), 100u32);
    assert_eq!(
        adapter.try_set_max_slippage_bps(&0u32),
        Err(Ok(AquariusAdapterError::InvalidConfig))
    );
    assert_eq!(
        adapter.try_set_max_slippage_bps(&501u32),
        Err(Ok(AquariusAdapterError::InvalidConfig))
    );

    // Pool killed check blocks deposit before transferring funds
    env.as_contract(&pool_id, || {
        env.storage().instance().set(&MockAquaKey::Killed, &true);
    });
    token_admin.mint(&router, &100_0000000);
    assert_eq!(
        adapter.try_deposit(&100_0000000),
        Err(Ok(AquariusAdapterError::PoolKilled))
    );
    assert_eq!(adapter.metrics().utilization_bps, 10_000u32);

    // Unkill pool, deposit, verify reward sweep blocks underlying asset
    env.as_contract(&pool_id, || {
        env.storage().instance().set(&MockAquaKey::Killed, &false);
    });
    let real = adapter.deposit(&100_0000000);
    assert_eq!(real, 100_0000000);
    assert_eq!(
        adapter.try_sweep_reward_token(&asset, &admin),
        Err(Ok(AquariusAdapterError::InvalidAsset))
    );
    assert_eq!(
        adapter.try_sweep_reward_token(&pool_client.share_id(), &admin),
        Err(Ok(AquariusAdapterError::InvalidAsset))
    );

    // A pool that cannot quote is an error, never the last known value
    env.as_contract(&pool_id, || {
        env.storage().instance().set(&MockAquaKey::Broken, &true);
    });
    assert_eq!(
        adapter.try_real_assets(),
        Err(Ok(AquariusAdapterError::PoolQuoteFailed))
    );
    assert!(adapter.try_metrics().is_err());
    env.as_contract(&pool_id, || {
        env.storage().instance().set(&MockAquaKey::Broken, &false);
    });
    assert_eq!(adapter.real_assets(), 100_0000000);

    // Two-step admin transfer
    adapter.propose_admin(&new_admin);
    adapter.accept_admin();
}
