#![cfg(test)]
use super::*;
use crate::constants::REHEARSAL_BPS_BITS;
use soroban_sdk::{
    contract, contractclient, contractimpl, panic_with_error, symbol_short,
    testutils::{Address as _, Events, Ledger},
    token::{Client as TokenClient, StellarAssetClient},
    vec, Address, Env, String, Symbol,
};
use vane_adapter::{VaneAdapter, VaneAdapterClient};

const T: i128 = 10_000_000;

/// Books deposits at full value but only pays `exit_bps` back. `broken` makes every read fail.
#[contract]
pub(crate) struct ThinVenue;

#[contractimpl]
impl ThinVenue {
    pub fn __constructor(env: Env, asset: Address, router: Address, exit_bps: i128) {
        let s = env.storage().instance();
        s.set(&symbol_short!("asset"), &asset);
        s.set(&symbol_short!("router"), &router);
        s.set(&symbol_short!("exit"), &exit_bps);
    }
    pub fn set_exit(env: Env, exit_bps: i128) {
        env.storage()
            .instance()
            .set(&symbol_short!("exit"), &exit_bps);
    }
    pub fn set_broken(env: Env, broken: bool) {
        env.storage()
            .instance()
            .set(&symbol_short!("broken"), &broken);
    }
    fn addr(env: &Env, k: Symbol) -> Address {
        env.storage().instance().get(&k).unwrap()
    }
    fn check(env: &Env) {
        let b = env.storage().instance().get(&symbol_short!("broken"));
        assert!(!b.unwrap_or(false), "venue down");
    }
    pub fn deposit(env: Env, amount: i128) -> i128 {
        let router = Self::addr(&env, symbol_short!("router"));
        router.require_auth();
        TokenClient::new(&env, &Self::addr(&env, symbol_short!("asset"))).transfer(
            &router,
            env.current_contract_address(),
            &amount,
        );
        let next = Self::real_assets(env.clone()) + amount;
        env.storage().instance().set(&symbol_short!("real"), &next);
        next
    }
    pub fn withdraw(env: Env, amount: i128) -> i128 {
        Self::check(&env);
        let router = Self::addr(&env, symbol_short!("router"));
        router.require_auth();
        let next = Self::real_assets(env.clone()) - amount;
        env.storage().instance().set(&symbol_short!("real"), &next);
        let bps: i128 = env
            .storage()
            .instance()
            .get(&symbol_short!("exit"))
            .unwrap();
        let out = amount * bps / 10_000;
        TokenClient::new(&env, &Self::addr(&env, symbol_short!("asset"))).transfer(
            &env.current_contract_address(),
            &router,
            &out,
        );
        out
    }
    pub fn emergency_unwind(env: Env) -> i128 {
        let all = Self::real_assets(env.clone());
        Self::withdraw(env, all)
    }
    pub fn accrue_yield(env: Env) -> i128 {
        Self::check(&env);
        0
    }
    pub fn real_assets(env: Env) -> i128 {
        Self::check(&env);
        env.storage()
            .instance()
            .get(&symbol_short!("real"))
            .unwrap_or(0)
    }
    pub fn metrics(env: Env) -> VenueMetrics {
        let real_assets = Self::real_assets(env.clone());
        VenueMetrics {
            name: String::from_str(&env, "Thin"),
            protocol_tag: symbol_short!("thin"),
            risk_tier: 1,
            apy_bps: 5_000,
            utilization_bps: 1_000,
            backstop_bps: 0,
            real_assets,
            principal: real_assets,
        }
    }
    pub fn rehearse_exit(env: Env, amount: i128, salt: u32) -> i128 {
        let claimed = Self::real_assets(env.clone()) + amount;
        if amount > 0 {
            Self::deposit(env.clone(), amount);
        }
        let out = Self::emergency_unwind(env.clone());
        let bps = if claimed > 0 {
            out * 10_000 / claimed
        } else {
            10_000
        };
        panic_with_error!(
            &env,
            soroban_sdk::Error::from_contract_error((salt << REHEARSAL_BPS_BITS) | bps as u32)
        )
    }
}

/// A venue that fails with the code that would mean "100% recovered".
#[contract]
struct Forger;
#[contractimpl]
impl Forger {
    pub fn boom(env: Env) {
        panic_with_error!(
            &env,
            soroban_sdk::Error::from_contract_error((7 << REHEARSAL_BPS_BITS) | 10_000)
        )
    }
}
#[contractclient(name = "BoomClient")]
#[allow(dead_code)]
trait Boom {
    fn boom(env: Env);
}
#[contract]
struct ForgedVenueAdapter;
#[contractimpl]
impl ForgedVenueAdapter {
    pub fn __constructor(env: Env, venue: Address) {
        env.storage().instance().set(&symbol_short!("v"), &venue);
    }
    pub fn rehearse_exit(env: Env, _amount: i128, _salt: u32) -> i128 {
        let v: Address = env.storage().instance().get(&symbol_short!("v")).unwrap();
        BoomClient::new(&env, &v).boom();
        0
    }
}

struct H<'a> {
    env: Env,
    mint: StellarAssetClient<'a>,
    token: TokenClient<'a>,
    router: VaneRouterClient<'a>,
    good: VaneAdapterClient<'a>,
    thin: ThinVenueClient<'a>,
    roles: Roles,
}

fn setup<'a>(exit_bps: i128) -> H<'a> {
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_765_000_000);
    let asset = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let a = || Address::generate(&env);
    let roles = Roles {
        owner: a(),
        curator: a(),
        allocator: a(),
        guardian: a(),
        fee_receiver: a(),
        protocol_treasury: a(),
    };
    let rid = env.register(VaneRouter, (&asset, &roles, 1_000u32, 1_000u32));
    let router = VaneRouterClient::new(&env, &rid);
    let good = env.register(
        VaneAdapter,
        (
            &roles.curator,
            &rid,
            &asset,
            String::from_str(&env, "Good"),
            symbol_short!("good"),
            1u32,
            700u32,
            1_000u32,
            0u32,
        ),
    );
    let thin = env.register(ThinVenue, (&asset, &rid, exit_bps));
    for id in [&good, &thin] {
        router.add_adapter(id, &1, &9_000);
        router.set_adapter_caps(id, &4_000, &(1_000_000 * T), &AdapterStatus::Active);
    }
    H {
        mint: StellarAssetClient::new(&env, &asset),
        token: TokenClient::new(&env, &asset),
        good: VaneAdapterClient::new(&env, &good),
        thin: ThinVenueClient::new(&env, &thin),
        router,
        roles,
        env,
    }
}

fn deposit(h: &H, amount: i128) -> (Address, i128) {
    let u = Address::generate(&h.env);
    h.mint.mint(&u, &amount);
    let shares = h.router.deposit(&u, &amount);
    (u, shares)
}

fn route_all(h: &H) -> (i128, i128) {
    let max = 1_000_000 * T;
    (
        h.router.route_to(&h.good.address, &max),
        h.router.route_to(&h.thin.address, &max),
    )
}

#[test]
fn venue_that_cannot_pay_back_gets_no_money() {
    let h = setup(9_000);
    h.router.set_min_exit_bps(&9_900);
    deposit(&h, 1_000 * T);
    assert_eq!(h.router.get_vault_state().idle_assets, 1_000 * T);
    assert_eq!(route_all(&h), (400 * T, 0));
    assert_eq!(h.thin.real_assets(), 0);
    assert_eq!(h.good.real_assets(), 400 * T);
    let s = h.router.get_vault_state();
    assert_eq!((s.idle_assets, s.total_assets), (600 * T, 1_000 * T));
}

#[test]
fn guard_off_sends_money_to_the_same_venue() {
    let h = setup(9_000);
    deposit(&h, 1_000 * T);
    assert!(h.thin.real_assets() > 0);
}

#[test]
fn passing_venue_is_funded_and_refusal_is_recorded_at_the_exact_floor() {
    let h = setup(9_900);
    h.router.set_min_exit_bps(&9_900);
    // Closed during the deposit, so only the explicit `route_to` calls below can fund it.
    let caps = |s| {
        h.router
            .set_adapter_caps(&h.thin.address, &4_000, &(1_000_000 * T), &s)
    };
    caps(AdapterStatus::WindDown);
    deposit(&h, 1_000 * T);
    caps(AdapterStatus::Active);
    assert_eq!(h.router.route_to(&h.thin.address, &(50 * T)), 50 * T);
    assert_eq!(h.router.route_to(&h.thin.address, &(1_000 * T)), 350 * T);
    assert_eq!(h.router.route_to(&h.thin.address, &(1_000 * T)), 0);

    let h = setup(9_899);
    h.router.set_min_exit_bps(&9_900);
    deposit(&h, 1_000 * T);
    assert_eq!(h.router.route_to(&h.thin.address, &(1_000 * T)), 0);
    let events = h.env.events().all().filter_by_contract(&h.router.address);
    assert!(!events.events().is_empty());
    assert_eq!(h.thin.real_assets(), 0);
}

#[test]
fn report_measures_and_changes_nothing() {
    let h = setup(10_000);
    let (u, _) = deposit(&h, 1_000 * T);
    h.thin.set_exit(&5_000);
    let before = (
        h.router.get_vault_state(),
        h.good.real_assets(),
        h.thin.real_assets(),
        h.token.balance(&h.router.address),
        h.router.balance_of(&u),
    );
    let thin = h.thin.real_assets();
    let leg = h.router.exit_leg(&h.thin.address);
    assert_eq!((leg.claimed, leg.recoverable), (thin, thin / 2));
    assert_eq!(leg.recoverable_bps, 5_000);
    assert_eq!(h.router.exit_leg(&h.good.address).recoverable_bps, 10_000);
    assert_eq!(
        h.router.try_exit_leg(&u),
        Err(Ok(RouterError::AdapterNotFound))
    );
    let after = (
        h.router.get_vault_state(),
        h.good.real_assets(),
        h.thin.real_assets(),
        h.token.balance(&h.router.address),
        h.router.balance_of(&u),
    );
    assert_eq!(before, after);
}

#[test]
fn a_venue_cannot_forge_a_passing_rehearsal() {
    let h = setup(10_000);
    let venue = h.env.register(Forger, ());
    let id = h.env.register(ForgedVenueAdapter, (&venue,));
    h.env.as_contract(&h.router.address, || {
        assert_eq!(VaneRouter::rehearse_exit(&h.env, &id, 0), Ok(0));
    });
}

#[test]
fn rebalance_into_unproven_venue_is_rejected() {
    let h = setup(9_000);
    h.router.set_min_exit_bps(&9_900);
    deposit(&h, 1_000 * T);
    route_all(&h);
    assert_eq!(
        h.router
            .try_rebalance(&h.good.address, &h.thin.address, &(10 * T)),
        Err(Ok(RouterError::ExitNotProven))
    );
}

#[test]
fn floor_only_tightens_once_timelocked() {
    let h = setup(10_000);
    h.router.set_min_exit_bps(&9_000);
    h.router.set_min_exit_bps(&8_000);
    h.router.set_timelock(&86_400);
    h.router.set_min_exit_bps(&9_500);
    assert_eq!(
        h.router.try_set_min_exit_bps(&9_499),
        Err(Ok(RouterError::TimelockRequired))
    );
    assert_eq!(
        h.router.try_set_min_exit_bps(&10_001),
        Err(Ok(RouterError::InvalidConfig))
    );
}

#[test]
fn broken_venue_does_not_trap_depositors() {
    let h = setup(10_000);
    let (u, shares) = deposit(&h, 1_000 * T);
    let (u2, shares2) = deposit(&h, 1_000 * T);
    let stuck = h.thin.real_assets();
    assert_eq!(
        h.router.try_withdraw_degraded(&u, &shares, &1),
        Err(Ok(RouterError::VaultNotDegraded))
    );

    h.thin.set_broken(&true);
    assert!(h.router.try_withdraw(&u, &shares).is_err());
    assert!(h.router.try_deposit(&u, &1).is_err());

    let fair = (2_000 * T - stuck) / 2;
    assert_eq!(
        h.router.try_withdraw_degraded(&u, &shares, &0),
        Err(Ok(RouterError::InvalidAmount))
    );
    assert_eq!(
        h.router.try_withdraw_degraded(&u, &shares, &(fair + T)),
        Err(Ok(RouterError::SlippageExceeded))
    );
    let out = h.router.withdraw_degraded(&u, &shares, &(fair - T));
    assert!((out - fair).abs() < T);
    assert_eq!(h.token.balance(&u), out);

    // The depositor who stayed keeps the stuck position once the venue recovers.
    h.thin.set_broken(&false);
    let out2 = h.router.withdraw(&u2, &shares2);
    assert!(out2 > 1_000 * T);
    assert!(out + out2 <= 2_000 * T);
}

#[test]
fn a_new_fee_never_reaches_old_gains() {
    for start_fee in [0u32, 1_000] {
        let h = setup(10_000);
        h.router.set_performance_fee_bps(&start_fee);
        deposit(&h, 1_000 * T);
        let f = Address::generate(&h.env);
        h.mint.mint(&f, &(100 * T));
        h.good.fund_yield(&f, &(100 * T));
        h.env.ledger().with_mut(|l| l.timestamp += 180 * 86_400);
        // Unharvested gain exists here. The change must settle it at the old rate.
        h.router.set_performance_fee_bps(&2_000);
        let settled = h.router.balance_of(&h.roles.fee_receiver);
        assert_eq!(settled > 0, start_fee > 0);
        h.router.harvest_and_accrue();
        assert_eq!(h.router.balance_of(&h.roles.fee_receiver), settled);
    }
}

#[test]
fn deposits_fund_one_tested_venue_each_without_an_operator() {
    let h = setup(10_000);
    h.router.set_min_exit_bps(&9_900);
    // Equal room, so the higher score (thin) goes first and the next deposit fills the other venue.
    deposit(&h, 1_000 * T);
    assert_eq!((h.thin.real_assets(), h.good.real_assets()), (400 * T, 0));
    deposit(&h, 1_000 * T);
    assert_eq!(h.thin.real_assets(), 400 * T);
    assert!(h.good.real_assets() >= 400 * T);
}

#[test]
fn a_refused_venue_does_not_block_the_next_deposit() {
    let h = setup(9_000);
    h.router.set_min_exit_bps(&9_900);
    let (u, shares) = deposit(&h, 1_000 * T);
    assert!(shares > 0);
    assert_eq!(h.router.get_vault_state().idle_assets, 1_000 * T);
    deposit(&h, 1_000 * T);
    assert_eq!(h.thin.real_assets(), 0);
    let good = h.good.real_assets();
    assert!(good >= 400 * T);

    // Repaired venue: still skipped inside the hour, funded at its end.
    h.thin.set_exit(&10_000);
    h.env.ledger().with_mut(|l| l.timestamp += 3_599);
    deposit(&h, 10 * T);
    assert_eq!(h.thin.real_assets(), 0);
    h.env.ledger().with_mut(|l| l.timestamp += 1);
    deposit(&h, 10 * T);
    assert!(h.thin.real_assets() > 0);
    assert!(h.router.withdraw(&u, &shares) > 0);
}

#[test]
fn deposits_only_reach_venues_in_the_supply_queue() {
    let h = setup(10_000);
    h.router.set_min_exit_bps(&9_900);
    h.router
        .set_supply_queue(&vec![&h.env, h.good.address.clone()]);
    deposit(&h, 1_000 * T);
    deposit(&h, 1_000 * T);
    assert_eq!(h.thin.real_assets(), 0);
    assert!(h.good.real_assets() >= 400 * T);
    // The allocator can still fund the other venue on purpose.
    assert!(h.router.route_to(&h.thin.address, &(10 * T)) > 0);
}
