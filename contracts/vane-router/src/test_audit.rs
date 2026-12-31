#![cfg(test)]
use super::test_exit::{ThinVenue, ThinVenueClient};
use super::*;
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger},
    token::StellarAssetClient,
    Address, Env, String,
};
use vane_adapter::{VaneAdapter, VaneAdapterClient};

const ONE: i128 = 10_000_000;

struct Vault<'a> {
    env: Env,
    mint: StellarAssetClient<'a>,
    router: VaneRouterClient<'a>,
    venue: VaneAdapterClient<'a>,
}

fn vault<'a>(cap_bps: u32) -> Vault<'a> {
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    env.mock_all_auths();
    env.ledger().with_mut(|l| {
        l.timestamp = 1_765_000_000;
        l.sequence_number = 100_000;
    });
    let asset = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let roles = Roles {
        owner: Address::generate(&env),
        curator: Address::generate(&env),
        allocator: Address::generate(&env),
        guardian: Address::generate(&env),
        fee_receiver: Address::generate(&env),
        protocol_treasury: Address::generate(&env),
    };
    let router = VaneRouterClient::new(
        &env,
        &env.register(VaneRouter, (&asset, &roles, 1_000u32, 1_000u32)),
    );
    let venue = VaneAdapterClient::new(
        &env,
        &env.register(
            VaneAdapter,
            (
                &roles.curator,
                &router.address,
                &asset,
                String::from_str(&env, "Venue"),
                symbol_short!("venue"),
                1u32,
                1_000u32,
                1_000u32,
                0u32,
            ),
        ),
    );
    router.add_adapter(&venue.address, &1, &9_000);
    router.set_adapter_caps(
        &venue.address,
        &cap_bps,
        &(1_000_000 * ONE),
        &AdapterStatus::Active,
    );
    router.set_profit_unlock_period(&21_600);
    Vault {
        mint: StellarAssetClient::new(&env, &asset),
        router,
        venue,
        env,
    }
}

impl Vault<'_> {
    fn deposit(&self, amount: i128) -> (Address, i128) {
        let user = Address::generate(&self.env);
        self.mint.mint(&user, &amount);
        let shares = self.router.deposit(&user, &amount);
        (user, shares)
    }
    fn fund_yield(&self, amount: i128) {
        let from = Address::generate(&self.env);
        self.mint.mint(&from, &amount);
        self.venue.fund_yield(&from, &amount);
    }
    fn warp(&self, secs: u64) {
        self.env.ledger().with_mut(|l| {
            l.timestamp += secs;
            l.sequence_number += (secs / 5) as u32;
        });
    }
}

fn fees_after_a_month(burn: bool) -> i128 {
    let v = vault(9_000);
    let (user, _) = v.deposit(10_000 * ONE);
    v.fund_yield(1_000 * ONE);
    for _ in 0..12 {
        v.warp(30 * 86_400 / 12);
        if burn {
            v.router.burn(&user, &1);
        }
        v.router.harvest_and_accrue();
    }
    v.router.get_vault_state().total_fees_minted
}

#[test]
fn burning_a_share_does_not_skip_the_performance_fee() {
    let (plain, burned) = (fees_after_a_month(false), fees_after_a_month(true));
    assert!(plain > 0);
    assert!(
        (plain - burned).abs() <= plain / 1_000,
        "{plain} became {burned}"
    );
}

#[test]
fn a_queued_cap_cannot_undo_a_later_cut() {
    let v = vault(1_000);
    v.router.set_timelock(&86_400);
    v.router.submit_cap_increase(
        &v.venue.address,
        &9_000,
        &(1_000_000 * ONE),
        &AdapterStatus::Active,
    );
    v.warp(86_401);
    v.router
        .set_adapter_caps(&v.venue.address, &0, &0, &AdapterStatus::WindDown);
    assert_eq!(
        v.router.try_accept_cap_increase(&v.venue.address),
        Err(Ok(RouterError::NoPendingCap))
    );
    v.deposit(1_000 * ONE);
    assert_eq!(v.venue.real_assets(), 0);
}

#[test]
fn a_queued_fee_or_timelock_cannot_undo_a_later_change() {
    let v = vault(1_000);
    v.router.set_timelock(&86_400);
    v.router.submit_fee_increase(&2_000);
    v.router.submit_timelock_reduction(&0);
    v.router.set_performance_fee_bps(&500);
    v.router.set_timelock(&604_800);
    v.warp(86_401);
    assert_eq!(
        v.router.try_accept_fee_increase(),
        Err(Ok(RouterError::NoPendingFee))
    );
    assert_eq!(
        v.router.try_accept_timelock_reduction(),
        Err(Ok(RouterError::NoPendingTimelock))
    );
    assert_eq!(v.router.timelock_seconds(), 604_800);
}

#[test]
fn the_last_holder_takes_locked_profit_through_withdraw_assets() {
    let v = vault(9_000);
    let (user, shares) = v.deposit(10_000 * ONE);
    v.fund_yield(1_000 * ONE);
    v.warp(60 * 86_400);
    v.router.harvest_and_accrue();
    let locked = v.router.locked_profit();
    assert!(locked > 0);
    let max = v.router.max_withdraw(&user);
    v.router.withdraw_assets(&user, &max, &shares);
    let paid = soroban_sdk::token::Client::new(&v.env, &v.mint.address).balance(&user);
    assert_eq!(v.router.total_shares(), 0);
    // Everything but the 10% fee on the locked gain leaves with the holder.
    assert!(
        paid >= max + locked * 89 / 100,
        "paid {paid}, max {max}, locked {locked}"
    );
    assert!(v.router.total_assets() <= 10);
}

#[test]
fn assets_left_in_an_empty_vault_do_not_cost_the_next_depositor() {
    let v = vault(0);
    let venue = ThinVenueClient::new(
        &v.env,
        &v.env
            .register(ThinVenue, (&v.mint.address, &v.router.address, 10_000i128)),
    );
    v.router.add_adapter(&venue.address, &1, &9_000);
    v.router.set_adapter_caps(
        &venue.address,
        &9_000,
        &(1_000_000 * ONE),
        &AdapterStatus::Active,
    );
    // Someone sends 10 to the venue while the vault has no shares.
    v.mint.mint(&venue.address, &(10 * ONE));
    v.env.as_contract(&venue.address, || {
        v.env
            .storage()
            .instance()
            .set(&symbol_short!("real"), &(10 * ONE));
    });
    v.router.harvest_and_accrue();
    v.warp(21_601);
    let (user, shares) = v.deposit(1_000 * ONE);
    let out = v.router.withdraw(&user, &shares);
    assert!(out >= 999 * ONE, "got back {out}");
}
