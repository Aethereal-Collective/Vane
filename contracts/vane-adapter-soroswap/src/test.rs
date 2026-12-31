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
        env.storage().instance().get(&PairKey::Lp(id)).unwrap_or(0)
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
        env.storage()
            .instance()
            .set(&PairKey::TotalSupply, &(ts + liq));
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
        env.storage()
            .instance()
            .set(&PairKey::TotalSupply, &(ts - liq));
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
    let t0 = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let t1 = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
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

    // The pair token is the depositors' position, so the admin cannot sweep it as a reward
    assert_eq!(
        adapter.try_sweep_reward_token(&pair_id, &admin),
        Err(Ok(SoroswapAdapterError::InvalidAsset))
    );

    let got = adapter.withdraw(&200_0000000);
    assert!(got >= 198_0000000 && got <= 200_0000000);

    let unwound = adapter.emergency_unwind();
    assert!(unwound >= 285_0000000);
    assert_eq!(adapter.real_assets(), 0);
}

#[contract]
pub struct MockReflector;

#[contracttype]
#[derive(Clone)]
pub enum RKey {
    Price(Symbol),
}

#[contractimpl]
impl MockReflector {
    pub fn set(env: Env, sym: Symbol, price: i128, timestamp: u64) {
        env.storage()
            .instance()
            .set(&RKey::Price(sym), &PriceData { price, timestamp });
    }
    pub fn decimals(_env: Env) -> u32 {
        14
    }
    pub fn lastprice(env: Env, asset: OracleAsset) -> Option<PriceData> {
        match asset {
            OracleAsset::Other(s) => env.storage().instance().get(&RKey::Price(s)),
            OracleAsset::Stellar(_) => None,
        }
    }
}

#[test]
fn test_soroswap_oracle_fair_lp_and_flash_manipulation_guard() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let router = Address::generate(&env);
    let attacker = Address::generate(&env);

    let t0 = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let t1 = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let t0_admin = StellarAssetClient::new(&env, &t0);
    let t1_admin = StellarAssetClient::new(&env, &t1);

    let pair_id = env.register(MockSoroswapPair, ());
    let pair = MockSoroswapPairClient::new(&env, &pair_id);
    t0_admin.mint(&pair_id, &10_000_0000000);
    t1_admin.mint(&pair_id, &10_000_0000000);
    pair.init(&t0, &t1, &10_000_0000000, &10_000_0000000, &10_000_0000000);

    let oracle_id = env.register(MockReflector, ());
    let oracle = MockReflectorClient::new(&env, &oracle_id);
    let now = env.ledger().timestamp();
    let sym_usdc = Symbol::new(&env, "USDC");
    let sym_xlm = Symbol::new(&env, "XLM");
    oracle.set(&sym_usdc, &100_000_000_000_000, &now);
    oracle.set(&sym_xlm, &100_000_000_000_000, &now);

    let adapter_id = env.register(
        VaneSoroswapAdapter,
        (
            admin.clone(),
            router.clone(),
            t1.clone(),
            pair_id.clone(),
            String::from_str(&env, "Soroswap"),
            Symbol::new(&env, "soroswap"),
            1u32,
            810u32,
            5200u32,
            1350u32,
        ),
    );
    let adapter = VaneSoroswapAdapterClient::new(&env, &adapter_id);
    adapter.set_oracle_guard(&oracle_id, &sym_usdc, &sym_xlm, &300u32, &900u64);
    adapter.set_max_slippage_bps(&200u32);
    assert_eq!(adapter.max_slippage_bps(), 200u32);

    t1_admin.mint(&router, &1_000_0000000);
    let val_before = adapter.deposit(&200_0000000);
    assert!(val_before >= 196_0000000);

    // Simulate flash skew in pair reserves (send 5000 t0 into pair without updating oracle)
    t0_admin.mint(&attacker, &5_000_0000000);
    TokenClient::new(&env, &t0).transfer(&attacker, &pair_id, &5_000_0000000);
    pair.swap(&0, &2_000_0000000, &attacker);

    // New deposit must revert with PriceManipulated!
    assert_eq!(
        adapter.try_deposit(&100_0000000),
        Err(Ok(SoroswapAdapterError::PriceManipulated))
    );

    // Invalid slippage config (> 500 bps) rejected
    assert_eq!(
        adapter.try_set_max_slippage_bps(&600u32),
        Err(Ok(SoroswapAdapterError::InvalidConfig))
    );

    // Emergency unwind still recovers funds even when manipulated
    let unwound = adapter.emergency_unwind();
    assert!(unwound > 0);
}

#[test]
fn test_soroswap_stale_oracle_and_admin_transfer() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let new_admin = Address::generate(&env);
    let router = Address::generate(&env);
    let t0 = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let t1 = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    StellarAssetClient::new(&env, &t0).mint(&t0, &1_000_0000000);
    let pair_id = env.register(MockSoroswapPair, ());
    let pair = MockSoroswapPairClient::new(&env, &pair_id);
    StellarAssetClient::new(&env, &t0).mint(&pair_id, &5_000_0000000);
    StellarAssetClient::new(&env, &t1).mint(&pair_id, &5_000_0000000);
    pair.init(&t0, &t1, &5_000_0000000, &5_000_0000000, &5_000_0000000);

    let oracle_id = env.register(MockReflector, ());
    let oracle = MockReflectorClient::new(&env, &oracle_id);
    // Missing prices -> OracleStale
    let adapter_id = env.register(
        VaneSoroswapAdapter,
        (
            admin.clone(),
            router.clone(),
            t1.clone(),
            pair_id.clone(),
            String::from_str(&env, "Soroswap"),
            Symbol::new(&env, "soroswap"),
            1u32,
            810u32,
            5200u32,
            1350u32,
        ),
    );
    let adapter = VaneSoroswapAdapterClient::new(&env, &adapter_id);
    adapter.set_oracle_guard(
        &oracle_id,
        &Symbol::new(&env, "USDC"),
        &Symbol::new(&env, "XLM"),
        &200u32,
        &600u64,
    );
    StellarAssetClient::new(&env, &t1).mint(&router, &100_0000000);
    assert_eq!(
        adapter.try_deposit(&100_0000000),
        Err(Ok(SoroswapAdapterError::OracleStale))
    );

    // Clear oracle guard -> deposit works
    let _ = oracle;
    adapter.clear_oracle_guard();
    assert!(adapter.oracle_guard().is_none());
    assert!(adapter.deposit(&100_0000000) > 0);

    // Two-step admin transfer
    adapter.propose_admin(&new_admin);
    adapter.accept_admin();
}

#[test]
fn test_soroswap_adapter_ceil_fee_k_invariant_odd_stroops() {
    let amount_in = 3_974_156i128;
    let reserve_in = 8_558_710_075_215i128;
    let reserve_out = 19_324_206_278_569i128;
    let out = VaneSoroswapAdapter::get_amount_out(amount_in, reserve_in, reserve_out).unwrap();
    let ceil_fee = (amount_in * 3 + 999) / 1_000;
    let lhs = (reserve_in + amount_in - ceil_fee) * (reserve_out - out);
    let rhs = reserve_in * reserve_out;
    assert!(
        lhs >= rhs,
        "Soroswap ceiling-fee K invariant violated: lhs={lhs}, rhs={rhs}, out={out}"
    );
}

/// Stands in for the router: adapters accept calls only from their router contract.
#[contract]
pub struct CallerRouter;
#[contractimpl]
impl CallerRouter {
    pub fn rehearse(env: Env, adapter: Address, amount: i128, salt: u32) -> u32 {
        match VaneSoroswapAdapterClient::new(&env, &adapter).try_rehearse_exit(&amount, &salt) {
            Err(Err(soroban_sdk::InvokeError::Contract(c))) => c,
            _ => 0,
        }
    }
}

#[test]
fn test_rehearse_exit_reports_round_trip_cost_and_rolls_back() {
    let env = Env::default();
    env.mock_all_auths_allowing_non_root_auth();
    let admin = Address::generate(&env);
    let router = env.register(CallerRouter, ());
    let t0 = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let t1 = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let pair_id = env.register(MockSoroswapPair, ());
    StellarAssetClient::new(&env, &t0).mint(&pair_id, &10_000_0000000);
    StellarAssetClient::new(&env, &t1).mint(&pair_id, &10_000_0000000);
    MockSoroswapPairClient::new(&env, &pair_id).init(
        &t0,
        &t1,
        &10_000_0000000,
        &10_000_0000000,
        &10_000_0000000,
    );
    let id = env.register(
        VaneSoroswapAdapter,
        (
            admin,
            router.clone(),
            t1.clone(),
            pair_id,
            String::from_str(&env, "LP"),
            Symbol::new(&env, "soroswap"),
            1u32,
            810u32,
            5200u32,
            1350u32,
        ),
    );
    let adapter = VaneSoroswapAdapterClient::new(&env, &id);
    StellarAssetClient::new(&env, &t1).mint(&router, &500_0000000);

    let code = CallerRouterClient::new(&env, &router).rehearse(&id, &500_0000000, &77);
    assert_eq!(code >> REHEARSAL_BPS_BITS, 77);
    let bps = code & 0x3FFF;
    // Two 0.3% swaps on half the position plus price impact.
    assert!((9_900..10_000).contains(&bps), "{}", bps);
    assert_eq!(TokenClient::new(&env, &t1).balance(&router), 500_0000000);
    assert_eq!(adapter.real_assets(), 0);
}
