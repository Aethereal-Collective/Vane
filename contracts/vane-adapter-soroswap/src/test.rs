#![cfg(test)]

use super::*;
use soroban_sdk::{
    contract, contractimpl,
    testutils::Address as _,
    token::{Client as TokenClient, StellarAssetClient},
    Address, Env, String, Symbol,
};

#[contract]
pub struct MockSoroswapPair;

#[contracttype]
#[derive(Clone)]
pub enum PairKey {
    Token0,
    Token1,
    R0,
    R1,
    TotalSupply,
    Lp(Address),
}

#[contractimpl]
impl MockSoroswapPair {
    pub fn init(env: Env, t0: Address, t1: Address, r0: i128, r1: i128, ts: i128) {
        env.storage().instance().set(&PairKey::Token0, &t0);
        env.storage().instance().set(&PairKey::Token1, &t1);
        env.storage().instance().set(&PairKey::R0, &r0);
        env.storage().instance().set(&PairKey::R1, &r1);
        env.storage().instance().set(&PairKey::TotalSupply, &ts);
    }

    pub fn token_0(env: Env) -> Address {
        env.storage().instance().get(&PairKey::Token0).unwrap()
    }

    pub fn token_1(env: Env) -> Address {
        env.storage().instance().get(&PairKey::Token1).unwrap()
    }

    pub fn get_reserves(env: Env) -> (i128, i128) {
        let r0: i128 = env.storage().instance().get(&PairKey::R0).unwrap_or(0);
        let r1: i128 = env.storage().instance().get(&PairKey::R1).unwrap_or(0);
        (r0, r1)
    }

    pub fn total_supply(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&PairKey::TotalSupply)
            .unwrap_or(0)
    }

    pub fn balance(env: Env, id: Address) -> i128 {
        env.storage()
            .instance()
            .get(&PairKey::Lp(id))
            .unwrap_or(0)
    }

    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        let fb = Self::balance(env.clone(), from.clone());
        assert!(fb >= amount);
        let tb = Self::balance(env.clone(), to.clone());
        env.storage()
            .instance()
            .set(&PairKey::Lp(from), &(fb - amount));
        env.storage()
            .instance()
            .set(&PairKey::Lp(to), &(tb + amount));
    }

    pub fn swap(env: Env, amount_0_out: i128, amount_1_out: i128, to: Address) {
        let t0 = Self::token_0(env.clone());
        let t1 = Self::token_1(env.clone());
        let c0 = TokenClient::new(&env, &t0);
        let c1 = TokenClient::new(&env, &t1);
        if amount_0_out > 0 {
            c0.transfer(&env.current_contract_address(), &to, &amount_0_out);
        }
        if amount_1_out > 0 {
            c1.transfer(&env.current_contract_address(), &to, &amount_1_out);
        }
        let b0 = c0.balance(&env.current_contract_address());
        let b1 = c1.balance(&env.current_contract_address());
        env.storage().instance().set(&PairKey::R0, &b0);
        env.storage().instance().set(&PairKey::R1, &b1);
    }

    pub fn deposit(env: Env, to: Address) -> i128 {
        let t0 = Self::token_0(env.clone());
        let t1 = Self::token_1(env.clone());
        let (r0, r1) = Self::get_reserves(env.clone());
        let b0 = TokenClient::new(&env, &t0).balance(&env.current_contract_address());
        let b1 = TokenClient::new(&env, &t1).balance(&env.current_contract_address());
        let a0 = b0 - r0;
        let a1 = b1 - r1;
        let ts = Self::total_supply(env.clone());
        let l0 = a0 * ts / r0;
        let l1 = a1 * ts / r1;
        let liq = if l0 < l1 { l0 } else { l1 };
        let prev = Self::balance(env.clone(), to.clone());
        env.storage()
            .instance()
            .set(&PairKey::Lp(to), &(prev + liq));
        env.storage().instance().set(&PairKey::TotalSupply, &(ts + liq));
        env.storage().instance().set(&PairKey::R0, &b0);
        env.storage().instance().set(&PairKey::R1, &b1);
        liq
    }

    pub fn withdraw(env: Env, to: Address) -> (i128, i128) {
        let liq = Self::balance(env.clone(), env.current_contract_address());
        let ts = Self::total_supply(env.clone());
        let (r0, r1) = Self::get_reserves(env.clone());
        let a0 = liq * r0 / ts;
        let a1 = liq * r1 / ts;
        env.storage()
            .instance()
            .set(&PairKey::Lp(env.current_contract_address()), &0i128);
        env.storage().instance().set(&PairKey::TotalSupply, &(ts - liq));
        let t0 = Self::token_0(env.clone());
        let t1 = Self::token_1(env.clone());
        TokenClient::new(&env, &t0).transfer(&env.current_contract_address(), &to, &a0);
        TokenClient::new(&env, &t1).transfer(&env.current_contract_address(), &to, &a1);
        env.storage().instance().set(&PairKey::R0, &(r0 - a0));
        env.storage().instance().set(&PairKey::R1, &(r1 - a1));
        (a0, a1)
    }
}

#[test]
fn test_soroswap_adapter_deposit_withdraw_and_unwind() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let router = Address::generate(&env);
    let t0 = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let t1 = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let t0_admin = StellarAssetClient::new(&env, &t0);
    let t1_admin = StellarAssetClient::new(&env, &t1);

    let pair_id = env.register(MockSoroswapPair, ());
    let pair_client = MockSoroswapPairClient::new(&env, &pair_id);
    t0_admin.mint(&pair_id, &10_000_0000000);
    t1_admin.mint(&pair_id, &10_000_0000000);
    pair_client.init(&t0, &t1, &10_000_0000000, &10_000_0000000, &10_000_0000000);

    let adapter_id = env.register(
        VaneSoroswapAdapter,
        (
            admin.clone(),
            router.clone(),
            t1.clone(),
            pair_id.clone(),
            String::from_str(&env, "Soroswap XLM/USDC LP"),
            Symbol::new(&env, "soroswap"),
            1u32,
            810u32,
            5200u32,
            1350u32,
        ),
    );
    let adapter = VaneSoroswapAdapterClient::new(&env, &adapter_id);

    t1_admin.mint(&router, &500_0000000);
    let real_after = adapter.deposit(&500_0000000);
    assert!(real_after >= 490_0000000 && real_after <= 500_0000000);

    let got = adapter.withdraw(&200_0000000);
    assert!(got >= 198_0000000 && got <= 200_0000000);

    let unwound = adapter.emergency_unwind();
    assert!(unwound >= 285_0000000);
    assert_eq!(adapter.real_assets(), 0);
}
