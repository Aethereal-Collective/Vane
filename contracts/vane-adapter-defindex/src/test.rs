#![cfg(test)]

use super::*;
use soroban_sdk::{
    contract, contractimpl,
    testutils::Address as _,
    token::{Client as TokenClient, StellarAssetClient},
    Address, Env, Map, String, Symbol, Vec,
};

#[contract]
pub struct MockDeFindexVault;

#[contracttype]
#[derive(Clone)]
pub enum MockVaultKey {
    Asset,
    TotalAssets,
    TotalShares,
    Shares(Address),
}

#[contractimpl]
impl MockDeFindexVault {
    pub fn init(env: Env, asset: Address) {
        env.storage().instance().set(&MockVaultKey::Asset, &asset);
        env.storage()
            .instance()
            .set(&MockVaultKey::TotalAssets, &0i128);
        env.storage()
            .instance()
            .set(&MockVaultKey::TotalShares, &0i128);
    }

    pub fn donate_yield(env: Env, from: Address, amount: i128) {
        from.require_auth();
        let asset: Address = env.storage().instance().get(&MockVaultKey::Asset).unwrap();
        token::Client::new(&env, &asset).transfer(&from, env.current_contract_address(), &amount);
        let ta: i128 = env
            .storage()
            .instance()
            .get(&MockVaultKey::TotalAssets)
            .unwrap_or(0);
        env.storage()
            .instance()
            .set(&MockVaultKey::TotalAssets, &(ta + amount));
    }

    #[allow(clippy::type_complexity)]
    pub fn deposit(
        env: Env,
        amounts_desired: Vec<i128>,
        _amounts_min: Vec<i128>,
        from: Address,
        _invest: bool,
    ) -> (Vec<i128>, i128, Option<Vec<Option<Map<Symbol, Val>>>>) {
        from.require_auth();
        let amt = amounts_desired.get(0).unwrap();
        let asset: Address = env.storage().instance().get(&MockVaultKey::Asset).unwrap();
        token::Client::new(&env, &asset).transfer(&from, env.current_contract_address(), &amt);

        let ta: i128 = env
            .storage()
            .instance()
            .get(&MockVaultKey::TotalAssets)
            .unwrap_or(0);
        let ts: i128 = env
            .storage()
            .instance()
            .get(&MockVaultKey::TotalShares)
            .unwrap_or(0);
        let minted = if ts == 0 || ta == 0 {
            amt
        } else {
            amt * ts / ta
        };
        let prev: i128 = env
            .storage()
            .instance()
            .get(&MockVaultKey::Shares(from.clone()))
            .unwrap_or(0);
        env.storage()
            .instance()
            .set(&MockVaultKey::Shares(from), &(prev + minted));
        env.storage()
            .instance()
            .set(&MockVaultKey::TotalAssets, &(ta + amt));
        env.storage()
            .instance()
            .set(&MockVaultKey::TotalShares, &(ts + minted));
        (amounts_desired, minted, None)
    }

    pub fn balance(env: Env, id: Address) -> i128 {
        env.storage()
            .instance()
            .get(&MockVaultKey::Shares(id))
            .unwrap_or(0)
    }

    pub fn get_asset_amounts_per_shares(env: Env, vault_shares: i128) -> Vec<i128> {
        let ta: i128 = env
            .storage()
            .instance()
            .get(&MockVaultKey::TotalAssets)
            .unwrap_or(0);
        let ts: i128 = env
            .storage()
            .instance()
            .get(&MockVaultKey::TotalShares)
            .unwrap_or(0);
        let assets = if ts == 0 { 0 } else { vault_shares * ta / ts };
        vec![&env, assets]
    }

    pub fn withdraw(
        env: Env,
        withdraw_shares: i128,
        _min_amounts_out: Vec<i128>,
        from: Address,
    ) -> Vec<i128> {
        from.require_auth();
        let prev: i128 = env
            .storage()
            .instance()
            .get(&MockVaultKey::Shares(from.clone()))
            .unwrap_or(0);
        assert!(withdraw_shares <= prev);
        let ta: i128 = env
            .storage()
            .instance()
            .get(&MockVaultKey::TotalAssets)
            .unwrap_or(0);
        let ts: i128 = env
            .storage()
            .instance()
            .get(&MockVaultKey::TotalShares)
            .unwrap_or(0);
        let assets_out = withdraw_shares * ta / ts;
        env.storage().instance().set(
            &MockVaultKey::Shares(from.clone()),
            &(prev - withdraw_shares),
        );
        env.storage()
            .instance()
            .set(&MockVaultKey::TotalAssets, &(ta - assets_out));
        env.storage()
            .instance()
            .set(&MockVaultKey::TotalShares, &(ts - withdraw_shares));
        let asset: Address = env.storage().instance().get(&MockVaultKey::Asset).unwrap();
        token::Client::new(&env, &asset).transfer(
            &env.current_contract_address(),
            &from,
            &assets_out,
        );
        vec![&env, assets_out]
    }
}

#[test]
fn test_defindex_adapter_deposit_accrue_withdraw_and_unwind() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let router = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let asset = sac.address();
    let token_admin = StellarAssetClient::new(&env, &asset);
    let token_client = TokenClient::new(&env, &asset);

    let vault_id = env.register(MockDeFindexVault, ());
    let vault_client = MockDeFindexVaultClient::new(&env, &vault_id);
    vault_client.init(&asset);

    let adapter_id = env.register(
        VaneDefindexAdapter,
        (
            admin.clone(),
            router.clone(),
            asset.clone(),
            vault_id.clone(),
            String::from_str(&env, "DeFindex XLM Vault"),
            Symbol::new(&env, "defindex"),
            1u32,
            580u32,
            4500u32,
            2200u32,
        ),
    );
    let adapter = VaneDefindexAdapterClient::new(&env, &adapter_id);

    token_admin.mint(&router, &1_000_0000000);
    let real_after = adapter.deposit(&1_000_0000000);
    assert_eq!(real_after, 1_000_0000000);

    // Yield accrues inside DeFindex vault
    token_admin.mint(&admin, &100_0000000);
    vault_client.donate_yield(&admin, &100_0000000);
    let yield_delta = adapter.accrue_yield();
    assert_eq!(yield_delta, 100_0000000);
    assert_eq!(adapter.real_assets(), 1_100_0000000);

    // Partial withdraw
    let got = adapter.withdraw(&400_0000000);
    assert_eq!(got, 400_0000000);
    assert_eq!(token_client.balance(&router), 400_0000000);

    // Emergency unwind
    let unwound = adapter.emergency_unwind();
    assert!(unwound >= 699_9999999);
    assert_eq!(adapter.real_assets(), 0);
}

#[test]
fn test_defindex_reward_sweep_metrics_and_admin_transfer() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let new_admin = Address::generate(&env);
    let router = Address::generate(&env);
    let asset = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let reward = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let vault_id = env.register(MockDeFindexVault, ());
    MockDeFindexVaultClient::new(&env, &vault_id).init(&asset);

    let adapter_id = env.register(
        VaneDefindexAdapter,
        (
            admin.clone(),
            router.clone(),
            asset.clone(),
            vault_id.clone(),
            String::from_str(&env, "DeFindex USDC"),
            Symbol::new(&env, "defindex"),
            1u32,
            580u32,
            4500u32,
            2200u32,
        ),
    );
    let adapter = VaneDefindexAdapterClient::new(&env, &adapter_id);

    // Underlying asset sweep blocked
    assert_eq!(
        adapter.try_sweep_reward_token(&asset, &admin),
        Err(Ok(DefindexAdapterError::InvalidAsset))
    );
    assert_eq!(
        adapter.try_sweep_reward_token(&vault_id, &admin),
        Err(Ok(DefindexAdapterError::InvalidAsset))
    );

    // Reward token sweep succeeds
    StellarAssetClient::new(&env, &reward).mint(&adapter_id, &50_0000000);
    let swept = adapter.sweep_reward_token(&reward, &admin);
    assert_eq!(swept, 50_0000000);
    assert_eq!(TokenClient::new(&env, &reward).balance(&admin), 50_0000000);

    // Metrics bounds validation
    assert_eq!(
        adapter.try_update_metrics(&3_000u32, &4_500u32, &2_200u32),
        Err(Ok(DefindexAdapterError::InvalidConfig))
    );
    adapter.update_metrics(&950u32, &6_000u32, &2_000u32);
    let m = adapter.metrics();
    assert_eq!(m.apy_bps, 950u32);
    assert_eq!(m.utilization_bps, 6_000u32);

    // Two-step admin transfer
    adapter.propose_admin(&new_admin);
    adapter.accept_admin();
}

#[test]
fn test_defindex_slippage_guard_bounds_and_unwind() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let router = Address::generate(&env);
    let asset = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let token_admin = StellarAssetClient::new(&env, &asset);
    let vault_id = env.register(MockDeFindexVault, ());
    MockDeFindexVaultClient::new(&env, &vault_id).init(&asset);

    let adapter_id = env.register(
        VaneDefindexAdapter,
        (
            admin.clone(),
            router.clone(),
            asset.clone(),
            vault_id.clone(),
            String::from_str(&env, "DeFindex USDC"),
            Symbol::new(&env, "defindex"),
            1u32,
            580u32,
            4500u32,
            2200u32,
        ),
    );
    let adapter = VaneDefindexAdapterClient::new(&env, &adapter_id);

    assert_eq!(adapter.max_slippage_bps(), 150u32);
    adapter.set_max_slippage_bps(&100u32);
    assert_eq!(adapter.max_slippage_bps(), 100u32);
    assert_eq!(
        adapter.try_set_max_slippage_bps(&0u32),
        Err(Ok(DefindexAdapterError::InvalidConfig))
    );
    assert_eq!(
        adapter.try_set_max_slippage_bps(&501u32),
        Err(Ok(DefindexAdapterError::InvalidConfig))
    );

    token_admin.mint(&router, &200_0000000);
    assert_eq!(adapter.deposit(&200_0000000), 200_0000000);
    assert_eq!(adapter.withdraw(&50_0000000), 50_0000000);
    assert_eq!(adapter.emergency_unwind(), 150_0000000);
}
