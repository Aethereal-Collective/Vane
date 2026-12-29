#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, MockAuth, MockAuthInvoke},
    token::{Client as TokenClient, StellarAssetClient},
    Env, IntoVal, Map, String, Symbol,
};

#[contract]
pub struct MockBlendPool;

#[contractimpl]
impl MockBlendPool {
    pub fn init(env: Env, asset: Address, reserve_index: u32) {
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "asset"), &asset);
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "r_idx"), &reserve_index);
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "b_rate"), &B_RATE_SCALE);
    }

    pub fn set_borrowed(env: Env, amount: i128) {
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "debt"), &amount);
    }

    pub fn set_b_rate(env: Env, new_b_rate: i128) {
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "b_rate"), &new_b_rate);
    }

    pub fn submit(
        env: Env,
        from: Address,
        _spender: Address,
        to: Address,
        requests: Vec<BlendRequest>,
    ) -> BlendPositions {
        from.require_auth();
        let asset: Address = env
            .storage()
            .instance()
            .get(&Symbol::new(&env, "asset"))
            .unwrap();
        let r_idx: u32 = env
            .storage()
            .instance()
            .get(&Symbol::new(&env, "r_idx"))
            .unwrap();
        let b_rate: i128 = env
            .storage()
            .instance()
            .get(&Symbol::new(&env, "b_rate"))
            .unwrap_or(B_RATE_SCALE);
        let client = TokenClient::new(&env, &asset);

        let key = (Symbol::new(&env, "sup"), from.clone());
        let mut b_bal: i128 = env.storage().persistent().get(&key).unwrap_or(0);

        for i in 0..requests.len() {
            let req = requests.get(i).unwrap();
            if req.request_type == REQUEST_TYPE_SUPPLY {
                client.transfer(&from, &env.current_contract_address(), &req.amount);
                let minted_b = (req.amount * B_RATE_SCALE) / b_rate;
                b_bal += minted_b;
            } else if req.request_type == REQUEST_TYPE_WITHDRAW {
                let burn_b = (req.amount * B_RATE_SCALE + (b_rate - 1)) / b_rate;
                let actual_burn = if burn_b > b_bal { b_bal } else { burn_b };
                let out_underlying = (actual_burn * b_rate) / B_RATE_SCALE;
                b_bal -= actual_burn;
                client.transfer(&env.current_contract_address(), &to, &out_underlying);
            }
        }
        env.storage().persistent().set(&key, &b_bal);

        let mut supply = Map::new(&env);
        supply.set(r_idx, b_bal);
        BlendPositions {
            collateral: Map::new(&env),
            liabilities: Map::new(&env),
            supply,
        }
    }

    pub fn get_positions(env: Env, address: Address) -> BlendPositions {
        let r_idx: u32 = env
            .storage()
            .instance()
            .get(&Symbol::new(&env, "r_idx"))
            .unwrap();
        let key = (Symbol::new(&env, "sup"), address);
        let b_bal: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        let mut supply = Map::new(&env);
        supply.set(r_idx, b_bal);
        BlendPositions {
            collateral: Map::new(&env),
            liabilities: Map::new(&env),
            supply,
        }
    }

    pub fn get_reserve(env: Env, asset: Address) -> BlendReserve {
        let r_idx: u32 = env
            .storage()
            .instance()
            .get(&Symbol::new(&env, "r_idx"))
            .unwrap();
        let b_rate: i128 = env
            .storage()
            .instance()
            .get(&Symbol::new(&env, "b_rate"))
            .unwrap_or(B_RATE_SCALE);
        BlendReserve {
            asset,
            config: BlendReserveConfig {
                index: r_idx,
                decimals: 7,
                c_factor: 7_500_000,
                l_factor: 8_500_000,
                util: 6_400_000,
                max_util: 9_500_000,
                r_base: 100_000,
                r_one: 500_000,
                r_two: 1_500_000,
                r_three: 5_000_000,
                reactivity: 20,
                supply_cap: 100_000_000_0000000,
                enabled: true,
            },
            data: BlendReserveData {
                d_rate: B_RATE_SCALE,
                b_rate,
                ir_mod: B_RATE_SCALE,
                b_supply: 1_000_000_0000000,
                d_supply: env
                    .storage()
                    .instance()
                    .get(&Symbol::new(&env, "debt"))
                    .unwrap_or(640_000_0000000),
                backstop_credit: 10_000_0000000,
                last_time: env.ledger().timestamp(),
            },
            scalar: B_RATE_SCALE,
        }
    }
}

fn setup_blend<'a>() -> (
    Env,
    Address,
    StellarAssetClient<'a>,
    TokenClient<'a>,
    Address,
    Address,
    Address,
    MockBlendPoolClient<'a>,
    Address,
    VaneBlendAdapterClient<'a>,
) {
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    env.mock_all_auths();

    let token_admin_addr = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(token_admin_addr);
    let asset = sac.address();
    let token_admin = StellarAssetClient::new(&env, &asset);
    let token = TokenClient::new(&env, &asset);

    let admin = Address::generate(&env);
    let router = Address::generate(&env);

    let pool_id = env.register(MockBlendPool, ());
    let pool = MockBlendPoolClient::new(&env, &pool_id);
    pool.init(&asset, &0u32);

    let adapter_id = env.register(
        VaneBlendAdapter,
        (
            &admin,
            &router,
            &asset,
            &pool_id,
            0u32,
            String::from_str(&env, "Blend FixedV2 Pool"),
            Symbol::new(&env, "blend"),
            1u32,
            720u32,
            6_400u32,
            1_850u32,
        ),
    );
    let adapter = VaneBlendAdapterClient::new(&env, &adapter_id);

    (
        env,
        asset,
        token_admin,
        token,
        admin,
        router,
        pool_id,
        pool,
        adapter_id,
        adapter,
    )
}

#[test]
fn test_blend_adapter_supply_b_rate_accrual_and_withdraw() {
    let (_env, _asset, token_admin, token, _admin, router, pool_id, pool, _aid, adapter) =
        setup_blend();

    token_admin.mint(&router, &1_000_0000000);
    let after_dep = adapter.deposit(&1_000_0000000);
    assert_eq!(after_dep, 1_000_0000000);
    assert_eq!(adapter.real_assets(), 1_000_0000000);
    assert_eq!(token.balance(&router), 0);

    // Simulate +8% Blend b_rate growth (1.00 -> 1.08) and fund pool liquidity
    token_admin.mint(&pool_id, &80_0000000);
    pool.set_b_rate(&1_080_000_000_000i128);

    assert_eq!(adapter.real_assets(), 1_080_0000000);
    let accrued = adapter.accrue_yield();
    assert_eq!(accrued, 80_0000000);

    // Second accrue with unchanged b_rate yields 0
    assert_eq!(adapter.accrue_yield(), 0);

    // Partial withdraw of 500 USDC back to router
    let got = adapter.withdraw(&500_0000000);
    assert!(got >= 500_0000000);
    assert_eq!(token.balance(&router), got);

    // Emergency unwind recovers all remaining assets
    let unwound = adapter.emergency_unwind();
    assert!(unwound >= 579_9999990);
    assert_eq!(adapter.real_assets(), 0);
}

#[test]
fn test_blend_adapter_metrics_apy_cap_and_reward_sweep() {
    let (env, asset, token_admin, _token, admin, _router, _pool_id, _pool, _aid, adapter) =
        setup_blend();

    // APY > 200% rejected
    assert_eq!(
        adapter.try_update_metrics(&25_000u32, &5_000u32, &1_500u32),
        Err(Ok(BlendAdapterError::InvalidConfig))
    );

    // Underlying asset sweep blocked
    assert_eq!(
        adapter.try_sweep_reward_token(&asset, &admin),
        Err(Ok(BlendAdapterError::InvalidConfig))
    );

    // BLND reward token sweep succeeds
    let blnd_admin = Address::generate(&env);
    let blnd_sac = env.register_stellar_asset_contract_v2(blnd_admin);
    let blnd_id = blnd_sac.address();
    let blnd_stellar = StellarAssetClient::new(&env, &blnd_id);
    let blnd_token = TokenClient::new(&env, &blnd_id);

    blnd_stellar.mint(&_aid, &25_0000000);
    let swept = adapter.sweep_reward_token(&blnd_id, &admin);
    assert_eq!(swept, 25_0000000);
    assert_eq!(blnd_token.balance(&admin), 25_0000000);
    let _ = token_admin;
}

#[test]
#[should_panic]
fn test_blend_adapter_unauthorized_accrue_yield_panics() {
    let env = Env::default();
    let token_admin_addr = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(token_admin_addr);
    let asset = sac.address();
    let admin = Address::generate(&env);
    let router = Address::generate(&env);
    let pool_id = env.register(MockBlendPool, ());
    let adapter_id = env.register(
        VaneBlendAdapter,
        (
            &admin,
            &router,
            &asset,
            &pool_id,
            0u32,
            String::from_str(&env, "Blend FixedV2 Pool"),
            Symbol::new(&env, "blend"),
            1u32,
            720u32,
            6_400u32,
            1_850u32,
        ),
    );
    let adapter = VaneBlendAdapterClient::new(&env, &adapter_id);
    let attacker = Address::generate(&env);
    adapter
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &adapter_id,
                fn_name: "accrue_yield",
                args: ().into_val(&env),
                sub_invokes: &[],
            },
        }])
        .accrue_yield();
}

#[test]
fn test_blend_adapter_derives_live_utilization_and_backstop_from_reserve() {
    let (_env, _asset, _token_admin, _token, _admin, _router, _pool_id, _pool, _aid, adapter) =
        setup_blend();
    // Constructor seeded util=6400, backstop=1850, apy=720, while MockBlendPool has:
    // b_supply=1_000_000, d_supply=640_000, backstop_credit=10_000 -> live backstop = 100 bps (1.00%)
    let m = adapter.metrics();
    assert_eq!(m.utilization_bps, 6_400);
    assert_eq!(m.backstop_bps, 100);
    assert!(m.apy_bps > 0);
}

#[test]
fn unwinding_a_nearly_empty_pool_takes_what_is_there_and_keeps_the_rest_on_the_books() {
    let (_env, _asset, token_admin, _token, _admin, router, _pool_id, pool, _aid, adapter) =
        setup_blend();
    token_admin.mint(&router, &1_000_0000000);
    adapter.deposit(&1_000_0000000);
    // Borrowers left 400 of the pool's 1,000,000.
    pool.set_borrowed(&999_600_0000000);
    let got = adapter.emergency_unwind();
    assert!(got > 399_0000000 && got < 400_0000000, "{got}");
    assert_eq!(adapter.real_assets(), 1_000_0000000 - got);
    assert_eq!(adapter.metrics().principal, 1_000_0000000 - got);
    pool.set_borrowed(&1_000_000_0000000);
    assert_eq!(adapter.emergency_unwind(), 0);
    pool.set_borrowed(&0);
    adapter.emergency_unwind();
    assert_eq!(adapter.real_assets(), 0);
}
