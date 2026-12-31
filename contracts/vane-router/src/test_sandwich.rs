#![cfg(test)]
//! An attacker moves a Soroswap pool, makes the vault trade in it and moves it back, all in one transaction.
use super::*;
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short,
    testutils::{Address as _, Ledger},
    token::{Client as Token, StellarAssetClient},
    Address, Env, String,
};
use vane_adapter_soroswap::{VaneSoroswapAdapter, VaneSoroswapAdapterClient};

const T: i128 = 10_000_000;
const RICH: i128 = 9_000_000 * T;

#[contracttype]
#[derive(Clone)]
pub enum PairKey {
    Token0,
    Token1,
    Reserve0,
    Reserve1,
    Supply,
    Lp(Address),
}

fn get(e: &Env, k: &PairKey) -> i128 {
    e.storage().instance().get(k).unwrap_or(0)
}
fn put(e: &Env, k: &PairKey, v: i128) {
    e.storage().instance().set(k, &v)
}
fn fee(x: i128) -> i128 {
    (x * 3 + 999) / 1000
}

/// Constant product with a 0.3% fee and the K check, like the Soroswap pair.
#[contract]
pub struct Pair;

#[contractimpl]
impl Pair {
    pub fn init(e: Env, t0: Address, t1: Address) {
        e.storage().instance().set(&PairKey::Token0, &t0);
        e.storage().instance().set(&PairKey::Token1, &t1);
        put(&e, &PairKey::Supply, Self::sync(&e).0);
    }
    pub fn token_0(e: Env) -> Address {
        e.storage().instance().get(&PairKey::Token0).unwrap()
    }
    pub fn token_1(e: Env) -> Address {
        e.storage().instance().get(&PairKey::Token1).unwrap()
    }
    pub fn get_reserves(e: Env) -> (i128, i128) {
        (get(&e, &PairKey::Reserve0), get(&e, &PairKey::Reserve1))
    }
    pub fn total_supply(e: Env) -> i128 {
        get(&e, &PairKey::Supply)
    }
    pub fn balance(e: Env, id: Address) -> i128 {
        get(&e, &PairKey::Lp(id))
    }
    pub fn transfer(e: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        let (f, t) = (PairKey::Lp(from), PairKey::Lp(to));
        assert!(get(&e, &f) >= amount);
        put(&e, &f, get(&e, &f) - amount);
        put(&e, &t, get(&e, &t) + amount);
    }
    fn held(e: &Env) -> (i128, i128) {
        let me = e.current_contract_address();
        (
            Token::new(e, &Self::token_0(e.clone())).balance(&me),
            Token::new(e, &Self::token_1(e.clone())).balance(&me),
        )
    }
    fn sync(e: &Env) -> (i128, i128) {
        let b = Self::held(e);
        put(e, &PairKey::Reserve0, b.0);
        put(e, &PairKey::Reserve1, b.1);
        b
    }
    fn pay(e: &Env, to: &Address, a0: i128, a1: i128) {
        let me = e.current_contract_address();
        if a0 > 0 {
            Token::new(e, &Self::token_0(e.clone())).transfer(&me, to, &a0);
        }
        if a1 > 0 {
            Token::new(e, &Self::token_1(e.clone())).transfer(&me, to, &a1);
        }
    }
    pub fn swap(e: Env, out0: i128, out1: i128, to: Address) {
        let (r0, r1) = Self::get_reserves(e.clone());
        Self::pay(&e, &to, out0, out1);
        let (b0, b1) = Self::sync(&e);
        let (in0, in1) = ((b0 - r0 + out0).max(0), (b1 - r1 + out1).max(0));
        assert!((b0 - fee(in0)) * (b1 - fee(in1)) >= r0 * r1, "K");
    }
    pub fn deposit(e: Env, to: Address) -> i128 {
        let (r0, r1) = Self::get_reserves(e.clone());
        let (b0, b1) = Self::sync(&e);
        let supply = get(&e, &PairKey::Supply);
        let lp = ((b0 - r0) * supply / r0).min((b1 - r1) * supply / r1);
        let k = PairKey::Lp(to);
        put(&e, &k, get(&e, &k) + lp);
        put(&e, &PairKey::Supply, supply + lp);
        lp
    }
    pub fn withdraw(e: Env, to: Address) -> (i128, i128) {
        let k = PairKey::Lp(e.current_contract_address());
        let (lp, supply, (b0, b1)) = (get(&e, &k), get(&e, &PairKey::Supply), Self::held(&e));
        let out = (b0 * lp / supply, b1 * lp / supply);
        put(&e, &k, 0);
        put(&e, &PairKey::Supply, supply - lp);
        Self::pay(&e, &to, out.0, out.1);
        Self::sync(&e);
        out
    }
}

#[contract]
pub struct Attacker;

#[contractimpl]
impl Attacker {
    fn sell(e: &Env, pair: &Address, token0: bool, amount: i128) {
        let p = PairClient::new(e, pair);
        let me = e.current_contract_address();
        let (r0, r1) = p.get_reserves();
        let quote = |r_in: i128, r_out: i128| {
            let n = amount - fee(amount);
            n * r_out / (r_in + n)
        };
        if token0 {
            Token::new(e, &p.token_0()).transfer(&me, pair, &amount);
            p.swap(&0, &quote(r0, r1), &me);
        } else {
            Token::new(e, &p.token_1()).transfer(&me, pair, &amount);
            p.swap(&quote(r1, r0), &0, &me);
        }
    }
    pub fn around_deposit(e: Env, vault: Address, pair: Address, skew: i128, amount: i128) {
        let me = e.current_contract_address();
        let v = VaneRouterClient::new(&e, &vault);
        let other = Token::new(&e, &PairClient::new(&e, &pair).token_0());
        let before = other.balance(&me);
        Self::sell(&e, &pair, false, skew);
        v.deposit(&me, &amount);
        Self::sell(&e, &pair, true, other.balance(&me) - before);
        v.withdraw(&me, &v.balance_of(&me));
    }
}

struct W<'a> {
    e: Env,
    v: VaneRouterClient<'a>,
    a: VaneSoroswapAdapterClient<'a>,
    p: PairClient<'a>,
    t0: Address,
    t1: Address,
    user: Address,
    attacker: Address,
}

/// A 1M/1M pool and a vault with 100,000 in cash, 30% of which may go to the pool.
fn world<'a>() -> W<'a> {
    let e = Env::default();
    e.cost_estimate().budget().reset_unlimited();
    e.mock_all_auths_allowing_non_root_auth();
    e.ledger().with_mut(|l| l.timestamp = 1_765_000_000);
    let admin = Address::generate(&e);
    let token = || {
        e.register_stellar_asset_contract_v2(admin.clone())
            .address()
    };
    let (t0, t1) = (token(), token());
    let mint = |t: &Address, to: &Address, x: i128| StellarAssetClient::new(&e, t).mint(to, &x);
    let roles = Roles {
        owner: admin.clone(),
        curator: admin.clone(),
        allocator: admin.clone(),
        guardian: admin.clone(),
        fee_receiver: Address::generate(&e),
        protocol_treasury: Address::generate(&e),
    };
    let v = VaneRouterClient::new(&e, &e.register(VaneRouter, (&t1, &roles, 0u32, 1_000u32)));
    let p = PairClient::new(&e, &e.register(Pair, ()));
    mint(&t0, &p.address, 1_000_000 * T);
    mint(&t1, &p.address, 1_000_000 * T);
    p.init(&t0, &t1);
    let a = VaneSoroswapAdapterClient::new(
        &e,
        &e.register(
            VaneSoroswapAdapter,
            (
                &admin,
                &v.address,
                &t1,
                &p.address,
                String::from_str(&e, "Pool"),
                symbol_short!("soro"),
                3u32,
                810u32,
                5_200u32,
                1_350u32,
            ),
        ),
    );
    v.add_adapter(&a.address, &3, &9_000);
    let user = Address::generate(&e);
    mint(&t1, &user, 1_000_000 * T);
    v.deposit(&user, &(100_000 * T));
    a.set_max_slippage_bps(&500);
    v.set_adapter_caps(&a.address, &3_000, &(1_000_000 * T), &AdapterStatus::Active);
    let attacker = e.register(Attacker, ());
    mint(&t0, &attacker, RICH);
    mint(&t1, &attacker, RICH);
    e.ledger().with_mut(|l| {
        l.timestamp += 10;
        l.sequence_number += 1;
    });
    W {
        e,
        v,
        a,
        p,
        t0,
        t1,
        user,
        attacker,
    }
}

#[test]
fn moving_the_pool_around_a_deposit_does_not_pay() {
    for skew in [
        1_000, 3_000, 4_900, 10_000, 100_000, 300_000, 1_000_000, 2_000_000,
    ] {
        let w = world();
        let before = w.v.total_assets();
        AttackerClient::new(&w.e, &w.attacker).around_deposit(
            &w.v.address,
            &w.p.address,
            &(skew * T),
            &(1_000 * T),
        );
        let wealth = |t: &Address| Token::new(&w.e, t).balance(&w.attacker);
        let gain = wealth(&w.t0) + wealth(&w.t1) - 2 * RICH;
        // Without an attack, entering the pool costs the vault about 262 in swap fees and impact.
        let loss = before - w.v.total_assets();
        assert!(loss < 500 * T, "skew {skew}: vault lost {}", loss / T);
        assert!(gain < 200 * T, "skew {skew}: attacker made {}", gain / T);
    }
}

#[test]
fn honest_deposits_still_reach_the_pool() {
    let w = world();
    for _ in 0..5 {
        w.v.deposit(&w.user, &(5_000 * T));
        w.e.ledger().with_mut(|l| {
            l.timestamp += 5;
            l.sequence_number += 1;
        });
    }
    // 30% of 125,000, less what entering costs.
    assert!(w.a.real_assets() > 35_000 * T, "{}", w.a.real_assets() / T);
}

#[test]
fn a_market_move_pauses_new_money_only_until_the_reference_catches_up() {
    let w = world();
    let atk = Address::generate(&w.e);
    StellarAssetClient::new(&w.e, &w.t1).mint(&w.p.address, &(20_000 * T));
    w.p.swap(&(19_000 * T), &0, &atk);
    w.v.deposit(&w.user, &(100 * T));
    assert_eq!(w.a.real_assets(), 0);
    for _ in 0..4 {
        w.e.ledger().with_mut(|l| {
            l.timestamp += 300;
            l.sequence_number += 60;
        });
        w.v.harvest_and_accrue();
    }
    w.v.deposit(&w.user, &(100 * T));
    assert!(w.a.real_assets() > 0);
}

#[test]
fn only_the_allocator_can_pull_money_out_of_a_pool() {
    let w = world();
    w.v.deposit(&w.user, &(100 * T));
    w.v.set_adapter_caps(&w.a.address, &0, &0, &AdapterStatus::WindDown);
    assert_eq!(
        w.v.try_force_deallocate(&w.user, &w.a.address, &(1_000 * T)),
        Err(Ok(RouterError::DeallocateNotPermitted))
    );
    let allocator = w.v.get_roles().allocator;
    assert!(w.v.force_deallocate(&allocator, &w.a.address, &(1_000 * T)) > 900 * T);
}

#[test]
fn the_adapter_admin_cannot_change_pricing_or_take_pool_tokens_while_money_is_in() {
    let w = world();
    w.v.deposit(&w.user, &(100 * T));
    let me = Address::generate(&w.e);
    assert!(w.a.try_sweep_reward_token(&w.t0, &me).is_err());
    let (x, y) = (symbol_short!("A"), symbol_short!("B"));
    assert!(w.a.try_set_oracle_guard(&me, &x, &y, &300, &900).is_err());
}
