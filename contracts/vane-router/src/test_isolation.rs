#![cfg(test)]
//! Broken venues, timelock gaps and loss accounting, with venues that can lie, fail or pay short.
use super::test_exit::{ThinVenue, ThinVenueClient};
use super::*;
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger},
    token::StellarAssetClient,
    Address, BytesN, Env, Symbol,
};

const T: i128 = 10_000_000;
const BIG: i128 = 1_000_000 * T;
const DAY: u64 = 86_400;

struct V<'a> {
    env: Env,
    mint: StellarAssetClient<'a>,
    r: VaneRouterClient<'a>,
    a: ThinVenueClient<'a>,
    b: ThinVenueClient<'a>,
    roles: Roles,
}

/// Two venues with 40% each, a 10% buffer and a 10% fee.
fn setup<'a>() -> V<'a> {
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
    let who = || Address::generate(&env);
    let roles = Roles {
        owner: who(),
        curator: who(),
        allocator: who(),
        guardian: who(),
        fee_receiver: who(),
        protocol_treasury: who(),
    };
    let r = VaneRouterClient::new(
        &env,
        &env.register(VaneRouter, (&asset, &roles, 1_000u32, 1_000u32)),
    );
    let mint = StellarAssetClient::new(&env, &asset);
    let v = V {
        a: venue(&env, &asset, &r.address),
        b: venue(&env, &asset, &r.address),
        mint,
        r,
        roles,
        env,
    };
    for id in [&v.a.address, &v.b.address] {
        v.r.add_adapter(id, &1, &9_000);
        v.caps(id, 4_000, AdapterStatus::Active);
    }
    v
}

fn venue<'a>(env: &Env, asset: &Address, router: &Address) -> ThinVenueClient<'a> {
    ThinVenueClient::new(env, &env.register(ThinVenue, (asset, router, 10_000i128)))
}

impl V<'_> {
    fn caps(&self, id: &Address, bps: u32, status: AdapterStatus) {
        self.r
            .set_adapter_caps(id, &bps, &if bps == 0 { 0 } else { BIG }, &status);
    }
    fn dep(&self, amount: i128) -> (Address, i128) {
        let user = Address::generate(&self.env);
        self.mint.mint(&user, &amount);
        let shares = self.r.deposit(&user, &amount);
        (user, shares)
    }
    fn next(&self, secs: u64) {
        self.env.ledger().with_mut(|l| {
            l.timestamp += secs;
            l.sequence_number += 1;
        })
    }
    /// Sets what the venue reports, and backs it with tokens when it grows.
    fn report(&self, v: &ThinVenueClient, x: i128) {
        let cur = v.real_assets();
        if x > cur {
            self.mint.mint(&v.address, &(x - cur));
        }
        self.env.as_contract(&v.address, || {
            self.env
                .storage()
                .instance()
                .set(&symbol_short!("real"), &x)
        });
    }
}

#[test]
fn guardian_can_isolate_two_venues_that_fail_together() {
    let v = setup();
    let (user, shares) = v.dep(1_000 * T);
    v.a.set_broken(&true);
    v.b.set_broken(&true);
    v.r.force_mark_impaired(&v.a.address);
    v.r.force_mark_impaired(&v.b.address);
    // Everything readable is paid out, down to the last share.
    assert_eq!(v.r.withdraw(&user, &shares), 200 * T);
}

#[test]
fn a_new_venue_cannot_inflate_the_vault_under_a_timelock() {
    let v = setup();
    v.dep(1_000 * T);
    v.r.set_timelock(&DAY);
    let liar = venue(&v.env, &v.mint.address, &v.r.address);
    v.report(&liar, 100_000 * T);
    v.r.add_adapter(&liar.address, &1, &9_000);
    assert_eq!(v.r.total_assets(), 1_000 * T);
    assert_eq!(
        v.r.try_set_adapter_caps(&liar.address, &0, &0, &AdapterStatus::Active),
        Err(Ok(RouterError::TimelockRequired))
    );
    // An honest venue goes live once its first cap has waited, unless the guardian vetoes it.
    v.r.submit_cap_increase(&liar.address, &1_000, &BIG, &AdapterStatus::Active);
    assert!(v.r.try_accept_cap_increase(&liar.address).is_err());
    v.r.revoke_pending_cap(&liar.address);
    v.next(DAY);
    assert!(v.r.try_accept_cap_increase(&liar.address).is_err());
}

#[test]
fn an_impaired_venue_reopens_only_after_the_timelock() {
    let v = setup();
    v.dep(1_000 * T);
    v.r.set_profit_unlock_period(&21_600);
    v.r.set_timelock(&DAY);
    v.r.force_mark_impaired(&v.a.address);
    v.r.submit_cap_increase(&v.a.address, &4_000, &BIG, &AdapterStatus::Active);
    v.next(DAY);
    let before = v.r.share_price();
    v.r.accept_cap_increase(&v.a.address);
    v.r.harvest_and_accrue();
    assert_eq!(v.r.total_assets(), 1_000 * T);
    // The returned value is released over time, so nobody can buy in just before it.
    assert!(
        v.r.share_price() <= before + 10,
        "{} -> {}",
        before,
        v.r.share_price()
    );
}

#[test]
fn the_last_holder_can_leave_a_broken_vault_in_full() {
    let v = setup();
    let (user, shares) = v.dep(1_000 * T);
    v.a.set_broken(&true);
    assert_eq!(v.r.withdraw_degraded(&user, &shares, &1), 600 * T);
}

#[test]
fn money_recovered_after_everyone_left_goes_to_the_treasury() {
    let v = setup();
    let (user, shares) = v.dep(1_000 * T);
    v.r.force_mark_impaired(&v.a.address);
    v.r.withdraw(&user, &shares);
    v.r.mark_impaired_and_unwind(&v.a.address);
    v.next(10);
    let (stranger, s) = v.dep(T);
    let out = v.r.withdraw(&stranger, &s);
    assert!(out <= T, "stranger put in 1 and took {out}");
    let kept =
        v.r.preview_redeem(&v.r.balance_of(&v.roles.protocol_treasury));
    assert!(kept >= 399 * T, "treasury holds {kept}");
}

#[test]
fn a_recovery_is_locked_like_any_other_gain() {
    let v = setup();
    v.r.set_profit_unlock_period(&21_600);
    v.caps(&v.a.address, 400, AdapterStatus::Active);
    let (_, holder) = v.dep(1_000 * T);
    v.r.force_mark_impaired(&v.a.address);
    assert_eq!(v.r.lost_assets(), 40 * T);
    v.next(10);
    let (sniper, s) = v.dep(9_000 * T);
    v.r.mark_impaired_and_unwind(&v.a.address);
    assert_eq!(v.r.lost_assets(), 0);
    let out = v.r.withdraw(&sniper, &s);
    assert!(out <= 9_000 * T, "sniper made {}", out - 9_000 * T);
    v.next(30_000);
    // The holder gets the recovery back, less the fee on it.
    assert!(v.r.preview_redeem(&holder) >= 990 * T);
}

#[test]
fn a_venue_winding_down_still_counts_towards_its_group() {
    let v = setup();
    let g = symbol_short!("amm");
    v.r.set_adapter_group(&v.a.address, &g);
    v.r.set_adapter_group(&v.b.address, &g);
    v.r.set_group_cap(&g, &4_000);
    v.caps(&v.b.address, 0, AdapterStatus::Active);
    v.dep(1_000 * T);
    v.caps(&v.a.address, 0, AdapterStatus::WindDown);
    v.caps(&v.b.address, 4_000, AdapterStatus::Active);
    v.next(10);
    v.dep(T);
    let used = v.a.real_assets() + v.b.real_assets();
    assert!(used <= v.r.total_assets() * 4 / 10, "group holds {used}");
}

#[test]
fn only_the_allocator_can_force_a_lossy_exit() {
    let v = setup();
    v.dep(1_000 * T);
    v.a.set_exit(&9_000);
    v.caps(&v.a.address, 0, AdapterStatus::WindDown);
    let anyone = Address::generate(&v.env);
    assert_eq!(
        v.r.try_force_deallocate(&anyone, &v.a.address, &(400 * T)),
        Err(Ok(RouterError::SlippageExceeded))
    );
    assert_eq!(v.r.total_assets(), 1_000 * T);
    assert_eq!(
        v.r.force_deallocate(&v.roles.allocator, &v.a.address, &(400 * T)),
        360 * T
    );
}

#[test]
fn locked_profit_absorbs_a_loss_before_holders_do() {
    let v = setup();
    v.r.set_profit_unlock_period(&604_800);
    let (first, s1) = v.dep(1_000 * T);
    v.next(1);
    let (_, s2) = v.dep(1_000 * T);
    v.next(1);
    let base = v.a.real_assets();
    v.report(&v.a, base + 100 * T);
    v.r.harvest_and_accrue();
    v.next(1);
    v.report(&v.a, base);
    let out = v.r.withdraw(&first, &s1);
    v.next(604_801);
    let rest = v.r.preview_redeem(&s2);
    assert!((out - rest).abs() < T, "first {out}, second {rest}");
}

#[test]
fn a_venue_paying_slightly_short_does_not_block_exits() {
    let v = setup();
    let (user, shares) = v.dep(1_000 * T);
    v.a.set_exit(&9_900);
    v.b.set_exit(&9_900);
    assert!(v.r.withdraw(&user, &(shares * 9 / 10)) >= 899 * T);
}

#[test]
fn raising_the_timelock_drops_everything_queued_before() {
    let v = setup();
    v.r.submit_fee_increase(&2_000);
    v.r.submit_cap_increase(&v.a.address, &10_000, &BIG, &AdapterStatus::Active);
    v.r.submit_upgrade(&BytesN::from_array(&v.env, &[7; 32]));
    v.r.set_timelock(&DAY);
    assert_eq!(
        v.r.try_accept_fee_increase(),
        Err(Ok(RouterError::NoPendingFee))
    );
    assert_eq!(
        v.r.try_accept_cap_increase(&v.a.address),
        Err(Ok(RouterError::NoPendingCap))
    );
    assert!(v.r.try_accept_upgrade().is_err());
}

#[test]
fn a_group_limit_can_only_tighten_under_a_timelock() {
    let v = setup();
    let g = symbol_short!("amm");
    v.r.set_adapter_group(&v.a.address, &g);
    v.r.set_group_cap(&g, &1_000);
    v.r.set_timelock(&DAY);
    for loose in [0u32, 1_001] {
        assert_eq!(
            v.r.try_set_group_cap(&g, &loose),
            Err(Ok(RouterError::TimelockRequired))
        );
    }
    assert_eq!(
        v.r.try_set_adapter_group(&v.a.address, &symbol_short!("other")),
        Err(Ok(RouterError::TimelockRequired))
    );
    v.r.set_group_cap(&g, &500);
    v.r.set_adapter_group(&v.b.address, &g);
}

#[test]
fn a_venue_holding_money_cannot_be_dropped() {
    let v = setup();
    v.dep(1_000 * T);
    assert_eq!(
        v.r.try_set_adapter_caps(&v.a.address, &0, &0, &AdapterStatus::Removed),
        Err(Ok(RouterError::InvalidConfig))
    );
    v.a.set_broken(&true);
    assert!(v
        .r
        .try_set_adapter_caps(&v.a.address, &0, &0, &AdapterStatus::Removed)
        .is_err());
}

#[test]
fn giving_up_fee_increases_also_covers_the_direct_call() {
    let v = setup();
    v.r.abdicate(&Symbol::new(&v.env, "fee_inc"));
    assert!(v.r.try_set_performance_fee_bps(&2_000).is_err());
    v.r.set_performance_fee_bps(&500);
}

#[test]
fn standard_vault_views_match_the_vault() {
    let v = setup();
    assert_eq!(v.r.total_supply(), 0);
    v.dep(1_000 * T);
    assert_eq!(v.r.query_asset(), v.r.get_vault_state().asset);
    assert_eq!(v.r.total_supply(), v.r.total_shares());
    assert_eq!(
        v.r.convert_to_shares(&(7 * T)),
        v.r.preview_deposit(&(7 * T))
    );
    assert_eq!(
        v.r.convert_to_assets(&(7 * T)),
        v.r.preview_redeem(&(7 * T))
    );
    assert_eq!(
        (v.r.convert_to_shares(&0), v.r.convert_to_assets(&0)),
        (0, 0)
    );
}

#[test]
fn the_allocator_can_rebalance_in_two_steps_with_a_cooldown_and_a_loss_limit() {
    let v = setup();
    v.r.set_rebalance_cooldown(&60);
    v.env.ledger().with_mut(|l| l.timestamp += 61);
    v.dep(1_000 * T);
    let before = v.r.get_vault_state();
    assert!(before.idle_assets >= 100 * T);
    let from = if v.a.real_assets() > 0 { &v.a } else { &v.b };
    let pull = |who: &Address| v.r.try_force_deallocate(who, &from.address, &(200 * T));

    // Cash is at its target, so nobody else may pull more.
    let anyone = Address::generate(&v.env);
    assert_eq!(pull(&anyone), Err(Ok(RouterError::DeallocateNotPermitted)));
    assert_eq!(pull(&v.roles.allocator), Ok(Ok(200 * T)));
    assert_eq!(v.r.route_to(&from.address, &(50 * T)), 50 * T);
    assert_eq!(
        pull(&v.roles.allocator),
        Err(Ok(RouterError::CooldownActive))
    );

    // A venue that pays 5% short is over the 1% limit.
    v.env.ledger().with_mut(|l| l.timestamp += 61);
    from.set_exit(&9_500);
    assert!(pull(&v.roles.allocator).is_err());
}
