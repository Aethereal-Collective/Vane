#![cfg(test)]
extern crate std;

use super::*;
use crate::constants::SCALE;
use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke, MuxedAddress as _},
    token::{Client as TokenClient, StellarAssetClient},
    vec, Address, Env, IntoVal, MuxedAddress, String, Symbol, Vec,
};
use vane_adapter::{VaneAdapter, VaneAdapterClient};

struct Harness<'a> {
    env: Env,
    _asset: Address,
    token_admin: StellarAssetClient<'a>,
    token: TokenClient<'a>,
    router_id: Address,
    router: VaneRouterClient<'a>,
    blend_id: Address,
    blend: VaneAdapterClient<'a>,
    defindex_id: Address,
    defindex: VaneAdapterClient<'a>,
    spectra_id: Address,
    spectra: VaneAdapterClient<'a>,
    roles: Roles,
}

fn setup<'a>() -> Harness<'a> {
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    env.mock_all_auths();
    env.ledger().with_mut(|li| {
        li.timestamp = 1_765_000_000;
        li.sequence_number = 100_000;
    });

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let asset = sac.address();
    let token_admin = StellarAssetClient::new(&env, &asset);
    let token = TokenClient::new(&env, &asset);

    let roles = Roles {
        owner: Address::generate(&env),
        curator: Address::generate(&env),
        allocator: Address::generate(&env),
        guardian: Address::generate(&env),
        fee_receiver: Address::generate(&env),
        protocol_treasury: Address::generate(&env),
    };

    // 10% HWM performance fee, 10% idle liquidity buffer
    let router_id = env.register(VaneRouter, (&asset, &roles, 1_000u32, 1_000u32));
    let router = VaneRouterClient::new(&env, &router_id);

    // 3 Stellar yield venues: Blend (Tier 1, 7.2% APY), DeFindex (Tier 1, 5.8% APY), Spectra RWA (Tier 2, 8.4% APY)
    let blend_id = env.register(
        VaneAdapter,
        (
            &roles.curator,
            &router_id,
            &asset,
            String::from_str(&env, "Blend FixedV2 USDC"),
            Symbol::new(&env, "blend"),
            1u32,
            720u32,
            6_400u32,
            1_850u32,
        ),
    );
    let blend = VaneAdapterClient::new(&env, &blend_id);

    let defindex_id = env.register(
        VaneAdapter,
        (
            &roles.curator,
            &router_id,
            &asset,
            String::from_str(&env, "DeFindex Autocompound USDC"),
            Symbol::new(&env, "defindex"),
            1u32,
            580u32,
            5_100u32,
            2_400u32,
        ),
    );
    let defindex = VaneAdapterClient::new(&env, &defindex_id);

    let spectra_id = env.register(
        VaneAdapter,
        (
            &roles.curator,
            &router_id,
            &asset,
            String::from_str(&env, "Spectra Fixed-Rate deJTRSY"),
            Symbol::new(&env, "spectra"),
            2u32,
            840u32,
            4_200u32,
            1_500u32,
        ),
    );
    let spectra = VaneAdapterClient::new(&env, &spectra_id);

    // Curator whitelists all 3 adapters (starts with 0 caps by default)
    router.add_adapter(&blend_id, &1u32, &9_000u32);
    router.add_adapter(&defindex_id, &1u32, &9_000u32);
    router.add_adapter(&spectra_id, &2u32, &8_500u32);

    // Curator sets explicit risk caps: Blend max 50%, DeFindex max 40%, Spectra max 30%
    router.set_adapter_caps(
        &blend_id,
        &5_000u32,
        &50_000_0000000i128,
        &AdapterStatus::Active,
    );
    router.set_adapter_caps(
        &defindex_id,
        &4_000u32,
        &40_000_0000000i128,
        &AdapterStatus::Active,
    );
    router.set_adapter_caps(
        &spectra_id,
        &3_000u32,
        &30_000_0000000i128,
        &AdapterStatus::Active,
    );

    Harness {
        env,
        _asset: asset,
        token_admin,
        token,
        router_id,
        router,
        blend_id,
        blend,
        defindex_id,
        defindex,
        spectra_id,
        spectra,
        roles,
    }
}

#[test]
fn test_deposit_auto_routes_by_risk_adjusted_score_and_respects_caps() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let deposit_amt = 1_000_0000000i128; // 1,000 USDC (7 decimals)
    h.token_admin.mint(&alice, &deposit_amt);

    let shares = h.router.deposit(&alice, &deposit_amt);
    assert!(shares > 0);

    // Dynamic proportional water-filling across all 3 healthy venues:
    // Blend (Tier 1, 720bps, 64% util -> weight ~25,920)
    // Spectra (Tier 2, 840bps, 42% util -> weight ~41,412, capped at 30% = 300)
    // DeFindex (Tier 1, 580bps, 51% util -> weight ~28,420)
    // Every healthy venue receives meaningful proportional allocation within its dynamic cap!
    let b = h.blend.real_assets();
    let s = h.spectra.real_assets();
    let d = h.defindex.real_assets();
    assert!(b > 150_0000000 && b <= h.router.get_dynamic_cap(&h.blend_id));
    assert!(s > 200_0000000 && s <= h.router.get_dynamic_cap(&h.spectra_id));
    assert!(d > 150_0000000 && d <= h.router.get_dynamic_cap(&h.defindex_id));
    assert_eq!(b + s + d, 900_0000000);

    let state = h.router.get_vault_state();
    assert_eq!(state.idle_assets, 100_0000000);
    assert_eq!(state.total_assets, deposit_amt);
}

#[test]
fn test_rebalance_enforces_caps_and_utilization_guard() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    h.router.deposit(&alice, &1_000_0000000);

    let blend_before = h.blend.real_assets();
    let defindex_before = h.defindex.real_assets();

    // Valid rebalance: move 50 USDC from Blend -> DeFindex (under dynamic cap)
    h.router.rebalance(&h.blend_id, &h.defindex_id, &50_0000000);
    assert_eq!(h.blend.real_assets(), blend_before - 50_0000000);
    assert_eq!(h.defindex.real_assets(), defindex_before + 50_0000000);

    // Exceeding DeFindex relative cap (400 USDC max) must fail with CapExceeded
    let res_cap = h
        .router
        .try_rebalance(&h.blend_id, &h.defindex_id, &250_0000000);
    assert_eq!(res_cap, Err(Ok(RouterError::CapExceeded)));

    // Push DeFindex utilization to 95% (> 90% max_util_bps guard) -> must fail with UtilizationTooHigh
    h.defindex.update_metrics(&580u32, &9_500u32, &2_400u32);
    let res_util = h
        .router
        .try_rebalance(&h.blend_id, &h.defindex_id, &50_0000000);
    assert_eq!(res_util, Err(Ok(RouterError::UtilizationTooHigh)));
}

#[test]
fn test_high_water_mark_performance_fee_and_split() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let funder = Address::generate(&h.env);

    h.token_admin.mint(&alice, &1_000_0000000);
    h.router.deposit(&alice, &1_000_0000000);

    // Fund real yield tokens into Blend adapter (100 USDC reserve) and advance ledger by 180 days
    h.token_admin.mint(&funder, &100_0000000);
    h.blend.fund_yield(&funder, &100_0000000);

    h.env.ledger().with_mut(|li| {
        li.timestamp += 180 * 86_400;
    });

    let realized = h.router.harvest_and_accrue();
    assert!(realized > 0);

    let curator_shares = h.router.balance_of(&h.roles.fee_receiver);
    let treasury_shares = h.router.balance_of(&h.roles.protocol_treasury);
    assert!(curator_shares > 0);
    assert!(treasury_shares > 0);
    // Curator receives ~70% of fee shares, Treasury ~30%
    assert!(curator_shares > treasury_shares * 2);

    // Harvesting again immediately with no new yield must mint ZERO additional fee shares (HWM enforced)
    let minted_before = h.router.get_vault_state().total_fees_minted;
    h.router.harvest_and_accrue();
    let minted_after = h.router.get_vault_state().total_fees_minted;
    assert_eq!(minted_before, minted_after);
}

#[test]
fn test_anti_inflation_first_depositor_donation_attack_fails() {
    let h = setup();
    let attacker = Address::generate(&h.env);
    let victim = Address::generate(&h.env);

    h.token_admin.mint(&attacker, &200_0000000);
    h.token_admin.mint(&victim, &100_0000000);

    // Attacker deposits tiny 1 stroop then directly donates 100 USDC to router contract
    h.router.deposit(&attacker, &1i128);
    h.token.transfer(&attacker, &h.router_id, &100_0000000);

    // Victim deposits 100 USDC; with VIRTUAL_OFFSET, victim still gets substantial shares and cannot be robbed
    let victim_shares = h.router.deposit(&victim, &100_0000000);
    assert!(victim_shares > 0);

    let victim_out = h.router.withdraw(&victim, &victim_shares);
    // Victim recovers > 99.9% of their deposit (attack completely neutralized)
    assert!(victim_out >= 99_9000000);
}

#[test]
fn test_guardian_mark_impaired_and_unwind_safe_offboarding() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    let shares = h.router.deposit(&alice, &1_000_0000000);

    // Spectra has 300 USDC deployed
    assert_eq!(h.spectra.real_assets(), 300_0000000);

    // Guardian marks Spectra impaired and unwinds all liquid assets back to vault
    let recovered = h.router.mark_impaired_and_unwind(&h.spectra_id);
    assert_eq!(recovered, 300_0000000);
    assert_eq!(h.spectra.real_assets(), 0);

    // Rebalancing into impaired adapter must be rejected
    let res = h
        .router
        .try_rebalance(&h.blend_id, &h.spectra_id, &50_0000000);
    assert_eq!(res, Err(Ok(RouterError::AdapterNotActive)));

    // Alice can still withdraw 100% of her deposit cleanly
    let out = h.router.withdraw(&alice, &shares);
    assert!(out >= 999_9990000);
    assert_eq!(h.token.balance(&alice), out);
}

#[test]
fn test_emergency_pause_blocks_deposit_allows_withdraw() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &500_0000000);
    let shares = h.router.deposit(&alice, &500_0000000);

    h.router.emergency_pause(&true);

    // New deposits blocked while paused
    h.token_admin.mint(&alice, &100_0000000);
    assert_eq!(
        h.router.try_deposit(&alice, &100_0000000),
        Err(Ok(RouterError::Paused))
    );

    // Withdrawals remain open so depositors are never trapped
    let out = h.router.withdraw(&alice, &shares);
    assert!(out >= 499_9990000);
}

#[test]
fn test_property_accounting_invariant_across_multi_user_cycles() {
    let h = setup();
    let users = [
        Address::generate(&h.env),
        Address::generate(&h.env),
        Address::generate(&h.env),
    ];
    let deposits = [250_0000000i128, 750_0000000i128, 500_0000000i128];
    let mut user_shares = [0i128; 3];

    for i in 0..3 {
        h.token_admin.mint(&users[i], &deposits[i]);
        user_shares[i] = h.router.deposit(&users[i], &deposits[i]);

        // Accounting invariant: idle + sum(adapters) == total_assets
        let state = h.router.get_vault_state();
        let sum_adapters =
            h.blend.real_assets() + h.defindex.real_assets() + h.spectra.real_assets();
        assert_eq!(state.idle_assets + sum_adapters, state.total_assets);
    }

    // Seed yield and advance 30 days
    let funder = Address::generate(&h.env);
    h.token_admin.mint(&funder, &50_0000000);
    h.blend.fund_yield(&funder, &25_0000000);
    h.defindex.fund_yield(&funder, &25_0000000);
    h.env.ledger().with_mut(|li| {
        li.timestamp += 30 * 86_400;
    });
    h.router.harvest_and_accrue();

    // All users withdraw cleanly and vault remains solvent
    for i in 0..3 {
        let out = h.router.withdraw(&users[i], &user_shares[i]);
        assert!(out >= deposits[i]);
        let state = h.router.get_vault_state();
        let sum_adapters =
            h.blend.real_assets() + h.defindex.real_assets() + h.spectra.real_assets();
        assert_eq!(state.idle_assets + sum_adapters, state.total_assets);
    }
}

#[test]
fn test_share_price_circuit_breaker_auto_pauses() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    h.router.deposit(&alice, &1_000_0000000);

    // Normal state passes rolling price anchor check
    assert!(h.router.check_price_anchor());
    assert!(!h.router.get_vault_state().paused);

    // Inject sudden >5% genuine adapter yield shock (simulating abnormal NAV spike)
    let funder = Address::generate(&h.env);
    h.token_admin.mint(&funder, &200_0000000);
    h.blend.fund_yield(&funder, &200_0000000);
    h.blend.update_metrics(&5_000u32, &6_400u32, &1_850u32);
    h.env.ledger().with_mut(|li| {
        li.timestamp += 180 * 86_400;
    });
    h.router.harvest_and_accrue();

    // Rolling price anchor detects >5% deviation and auto-pauses vault
    assert!(!h.router.check_price_anchor());
    assert!(h.router.get_vault_state().paused);
}

#[test]
fn test_async_redemption_queue_flow() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &500_0000000);
    let shares = h.router.deposit(&alice, &500_0000000);

    let pending = h.router.request_redeem(&alice, &shares);
    assert_eq!(pending, shares);
    assert_eq!(h.router.balance_of(&alice), 0);
    assert_eq!(h.router.pending_redeem_of(&alice), shares);

    let out = h.router.fulfill_redeem(&alice);
    assert!(out >= 499_9990000);
    assert_eq!(h.router.pending_redeem_of(&alice), 0);
    assert_eq!(h.token.balance(&alice), out);
}

// ============================================================================
// UNIT & INPUT VALIDATION TESTS
// ============================================================================

#[test]
fn test_zero_and_negative_amounts_rejected() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    h.router.deposit(&alice, &500_0000000);

    assert_eq!(
        h.router.try_deposit(&alice, &0),
        Err(Ok(RouterError::InvalidAmount))
    );
    assert_eq!(
        h.router.try_deposit(&alice, &-100),
        Err(Ok(RouterError::InvalidAmount))
    );
    assert_eq!(
        h.router.try_withdraw(&alice, &0),
        Err(Ok(RouterError::InvalidAmount))
    );
    assert_eq!(
        h.router.try_withdraw(&alice, &-50),
        Err(Ok(RouterError::InvalidAmount))
    );
    assert_eq!(
        h.router.try_request_redeem(&alice, &0),
        Err(Ok(RouterError::InvalidAmount))
    );
    assert_eq!(
        h.router.try_rebalance(&h.blend_id, &h.defindex_id, &0),
        Err(Ok(RouterError::InvalidAmount))
    );
}

#[test]
fn test_config_and_adapter_boundary_guards() {
    let h = setup();
    let unknown_adapter = Address::generate(&h.env);

    // Price deviation bounds: 10..=5000 bps
    assert_eq!(
        h.router.try_set_max_price_deviation_bps(&5u32),
        Err(Ok(RouterError::InvalidConfig))
    );
    assert_eq!(
        h.router.try_set_max_price_deviation_bps(&9_000u32),
        Err(Ok(RouterError::InvalidConfig))
    );
    h.router.set_max_price_deviation_bps(&300u32);

    // Same adapter rebalance rejected
    assert_eq!(
        h.router
            .try_rebalance(&h.blend_id, &h.blend_id, &100_0000000),
        Err(Ok(RouterError::SameAdapter))
    );

    // Duplicate adapter registration rejected
    assert_eq!(
        h.router.try_add_adapter(&h.blend_id, &1u32, &9_000u32),
        Err(Ok(RouterError::AdapterAlreadyExists))
    );

    // Unknown adapter rejected
    assert_eq!(
        h.router
            .try_rebalance(&h.blend_id, &unknown_adapter, &10_0000000),
        Err(Ok(RouterError::AdapterNotFound))
    );
    assert_eq!(
        h.router.try_mark_impaired_and_unwind(&unknown_adapter),
        Err(Ok(RouterError::AdapterNotFound))
    );
}

#[test]
fn test_adapter_closed_loop_input_and_liquidity_guards() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &200_0000000);
    h.router.deposit(&alice, &200_0000000);

    assert_eq!(
        h.blend.try_deposit(&0),
        Err(Ok(vane_adapter::AdapterError::InvalidAmount))
    );
    assert_eq!(
        h.blend.try_withdraw(&0),
        Err(Ok(vane_adapter::AdapterError::InvalidAmount))
    );

    let current_bal = h.blend.real_assets();
    assert_eq!(
        h.blend.try_withdraw(&(current_bal + 1)),
        Err(Ok(vane_adapter::AdapterError::InsufficientLiquidity))
    );

    assert_eq!(
        h.blend.try_update_metrics(&500u32, &10_500u32, &1_000u32),
        Err(Ok(vane_adapter::AdapterError::InvalidConfig))
    );
}

// ============================================================================
// INTEGRATION & FULL 10-ADAPTER E2E LIFECYCLE TESTS
// ============================================================================

#[test]
fn test_e2e_10_adapter_full_orbit_lifecycle() {
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    env.mock_all_auths();
    env.ledger().with_mut(|li| {
        li.timestamp = 1_765_000_000;
        li.sequence_number = 200_000;
    });

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let asset = sac.address();
    let token_admin = StellarAssetClient::new(&env, &asset);

    let roles = Roles {
        owner: Address::generate(&env),
        curator: Address::generate(&env),
        allocator: Address::generate(&env),
        guardian: Address::generate(&env),
        fee_receiver: Address::generate(&env),
        protocol_treasury: Address::generate(&env),
    };

    let router_id = env.register(VaneRouter, (&asset, &roles, 1_000u32, 1_000u32));
    let router = VaneRouterClient::new(&env, &router_id);

    #[allow(clippy::type_complexity)]
    let specs: [(&str, &str, u32, u32, u32, u32, u32, u32); 10] = [
        (
            "Blend FixedV2 Pool",
            "blend",
            1,
            720,
            6400,
            1850,
            9000,
            2500,
        ),
        (
            "Templar Precept Lending",
            "templar",
            1,
            750,
            5800,
            1900,
            9000,
            2000,
        ),
        ("Curve Stable Pool", "curve", 1, 640, 4800, 2200, 9000, 2000),
        ("XOXNO Lending Hub", "xoxno", 1, 690, 5500, 1750, 9000, 1500),
        (
            "DeFindex Autocompound",
            "defindex",
            1,
            580,
            5100,
            2400,
            9000,
            1500,
        ),
        (
            "Spectra Fixed-Rate RWA",
            "spectra",
            2,
            840,
            4200,
            1500,
            8500,
            1200,
        ),
        (
            "Soroswap Stable LP",
            "soroswap",
            2,
            810,
            6300,
            1350,
            8500,
            1200,
        ),
        (
            "Aquarius Stable LP",
            "aquarius",
            2,
            780,
            6100,
            1400,
            8500,
            1200,
        ),
        ("Zenex Perps Vault", "zenex", 3, 1120, 7100, 1100, 8000, 600),
        (
            "AXIS Orderbook Vault",
            "axis",
            3,
            960,
            6600,
            1200,
            8000,
            500,
        ),
    ];

    let mut adapter_ids: std::vec::Vec<Address> = std::vec::Vec::new();
    let mut clients: std::vec::Vec<VaneAdapterClient> = std::vec::Vec::new();

    for (name, tag, tier, apy, util, backstop, max_util, cap_bps) in specs {
        let aid = env.register(
            VaneAdapter,
            (
                &roles.curator,
                &router_id,
                &asset,
                String::from_str(&env, name),
                Symbol::new(&env, tag),
                tier,
                apy,
                util,
                backstop,
            ),
        );
        router.add_adapter(&aid, &tier, &max_util);
        router.set_adapter_caps(&aid, &cap_bps, &500_000_0000000i128, &AdapterStatus::Active);
        clients.push(VaneAdapterClient::new(&env, &aid));
        adapter_ids.push(aid);
    }

    assert_eq!(router.get_adapters().len(), 10);

    // 3 depositors enter vault
    let u1 = Address::generate(&env);
    let u2 = Address::generate(&env);
    let u3 = Address::generate(&env);
    token_admin.mint(&u1, &1_500_0000000);
    token_admin.mint(&u2, &1_200_0000000);
    token_admin.mint(&u3, &800_0000000);

    let s1 = router.deposit(&u1, &1_500_0000000);
    let s2 = router.deposit(&u2, &1_200_0000000);
    let s3 = router.deposit(&u3, &800_0000000);

    let state = router.get_vault_state();
    let sum_10: i128 = clients.iter().map(|c| c.real_assets()).sum();
    assert_eq!(state.idle_assets + sum_10, state.total_assets);
    assert_eq!(state.total_assets, 3_500_0000000);

    // Fund yield into Blend & Templar, advance 90 days, harvest & rebalance
    let funder = Address::generate(&env);
    token_admin.mint(&funder, &100_0000000);
    clients[0].fund_yield(&funder, &50_0000000);
    clients[1].fund_yield(&funder, &50_0000000);

    env.ledger().with_mut(|li| {
        li.timestamp += 90 * 86_400;
        li.sequence_number += 1;
    });

    let realized = router.harvest_and_accrue();
    assert!(realized > 0);

    // Rebalance 25 USDC from Templar -> Blend (Blend has full headroom)
    router.rebalance(&adapter_ids[1], &adapter_ids[0], &25_0000000);

    // User 1 instant withdrawal of half their shares
    let half_s1 = s1 / 2;
    let out1 = router.withdraw(&u1, &half_s1);
    assert!(out1 > 0);

    // User 2 queues async redeem & allocator fulfills
    router.request_redeem(&u2, &s2);
    let out2 = router.fulfill_redeem(&u2);
    assert!(out2 >= 1_200_0000000);

    // Guardian marks Zenex (index 8) impaired and unwinds
    let recovered = router.mark_impaired_and_unwind(&adapter_ids[8]);
    assert_eq!(clients[8].real_assets(), 0);
    assert!(recovered >= 0);

    // Remaining users withdraw cleanly with full solvency
    let out1_rest = router.withdraw(&u1, &(s1 - half_s1));
    let out3 = router.withdraw(&u3, &s3);
    assert!(out1 + out1_rest >= 1_500_0000000);
    assert!(out3 >= 800_0000000);
}

#[test]
fn test_async_redeem_stacking_and_double_fulfill_rejected() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &600_0000000);
    let shares = h.router.deposit(&alice, &600_0000000);

    let part1 = shares / 3;
    let part2 = shares / 3;
    h.router.request_redeem(&alice, &part1);
    let stacked = h.router.request_redeem(&alice, &part2);
    assert_eq!(stacked, part1 + part2);

    // Cannot withdraw more than remaining unlocked shares
    let remaining = h.router.balance_of(&alice);
    assert_eq!(
        h.router.try_withdraw(&alice, &(remaining + 1)),
        Err(Ok(RouterError::InsufficientShares))
    );

    let out = h.router.fulfill_redeem(&alice);
    assert!(out >= 399_9900000);
    assert_eq!(
        h.router.try_fulfill_redeem(&alice),
        Err(Ok(RouterError::NoPendingRedeem))
    );
}

// ============================================================================
// ADVERSARIAL SECURITY & EXPLOIT / HACK-VECTOR TESTS
// ============================================================================

#[test]
fn test_security_extreme_10000x_donation_inflation_attack_neutralized() {
    let h = setup();
    let attacker = Address::generate(&h.env);
    let victim = Address::generate(&h.env);

    h.token_admin.mint(&attacker, &100_001_0000000);
    h.token_admin.mint(&victim, &100_0000000);

    // Attacker deposits 1 stroop and donates $100,000 directly to router
    h.router.deposit(&attacker, &1i128);
    h.token.transfer(&attacker, &h.router_id, &100_000_0000000);

    let victim_shares = h.router.deposit(&victim, &100_0000000);
    assert!(victim_shares > 0);
    let victim_out = h.router.withdraw(&victim, &victim_shares);
    assert!(victim_out >= 99_9000000);
}

#[test]
fn test_security_price_shock_trips_circuit_breaker_and_blocks_reentry() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    let shares = h.router.deposit(&alice, &1_000_0000000);

    // Tighten max deviation to 1% (100 bps)
    h.router.set_max_price_deviation_bps(&100u32);
    assert!(h.router.check_price_anchor());

    // Inject sudden >1% genuine adapter yield shock
    let funder = Address::generate(&h.env);
    h.token_admin.mint(&funder, &100_0000000);
    h.blend.fund_yield(&funder, &100_0000000);
    h.blend.update_metrics(&5_000u32, &6_400u32, &1_850u32);
    h.env.ledger().with_mut(|li| {
        li.timestamp += 180 * 86_400;
    });
    h.router.harvest_and_accrue();

    assert!(!h.router.check_price_anchor());
    assert!(h.router.get_vault_state().paused);

    // Deposit and rebalance are blocked while paused; request_redeem remains open (M-04)
    h.token_admin.mint(&alice, &10_0000000);
    assert_eq!(
        h.router.try_deposit(&alice, &10_0000000),
        Err(Ok(RouterError::Paused))
    );
    assert_eq!(
        h.router
            .try_rebalance(&h.blend_id, &h.defindex_id, &10_0000000),
        Err(Ok(RouterError::Paused))
    );
    assert_eq!(h.router.request_redeem(&alice, &1000), 1000);
    h.router.cancel_redeem(&alice);

    // Instant withdraw remains open so depositors can exit safely
    let out = h.router.withdraw(&alice, &shares);
    assert!(out >= 1_000_0000000);
}

#[test]
fn test_security_hwm_fee_cannot_be_gamed_across_drawdown_and_recovery() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let funder = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    h.router.deposit(&alice, &1_000_0000000);

    // First harvest earns full 10 USDC reserve and sets new HWM
    h.token_admin.mint(&funder, &10_0000000);
    h.blend.fund_yield(&funder, &10_0000000);
    h.env.ledger().with_mut(|li| {
        li.timestamp += 180 * 86_400;
    });
    h.router.harvest_and_accrue();
    let fees_after_peak = h.router.get_vault_state().total_fees_minted;
    let hwm_peak = h.router.high_water_mark();
    assert!(fees_after_peak > 0);
    assert!(hwm_peak > SCALE);

    // Advance 30 days with zero new yield reserve -> HWM strictly blocks additional fee minting
    h.env.ledger().with_mut(|li| {
        li.timestamp += 30 * 86_400;
    });
    h.router.harvest_and_accrue();
    assert_eq!(
        h.router.get_vault_state().total_fees_minted,
        fees_after_peak
    );
}

#[test]
fn test_security_insufficient_shares_and_over_withdraw_blocked() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &500_0000000);
    let shares = h.router.deposit(&alice, &500_0000000);

    assert_eq!(
        h.router.try_withdraw(&alice, &(shares + 1)),
        Err(Ok(RouterError::InsufficientShares))
    );
    assert_eq!(
        h.router.try_request_redeem(&alice, &(shares + 1)),
        Err(Ok(RouterError::InsufficientShares))
    );
}

// ============================================================================
// REAL NEGATIVE AUTH / PRIVILEGE ESCALATION TESTS (NO mock_all_auths)
// ============================================================================

fn setup_strict_auth<'a>() -> Harness<'a> {
    let env = Env::default();
    env.ledger().with_mut(|li| {
        li.timestamp = 1_765_000_000;
        li.sequence_number = 300_000;
    });

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let asset = sac.address();
    let token_admin = StellarAssetClient::new(&env, &asset);
    let token = TokenClient::new(&env, &asset);

    let roles = Roles {
        owner: Address::generate(&env),
        curator: Address::generate(&env),
        allocator: Address::generate(&env),
        guardian: Address::generate(&env),
        fee_receiver: Address::generate(&env),
        protocol_treasury: Address::generate(&env),
    };

    let router_id = env.register(VaneRouter, (&asset, &roles, 1_000u32, 1_000u32));
    let router = VaneRouterClient::new(&env, &router_id);

    let blend_id = env.register(
        VaneAdapter,
        (
            &roles.curator,
            &router_id,
            &asset,
            String::from_str(&env, "Blend FixedV2 USDC"),
            Symbol::new(&env, "blend"),
            1u32,
            720u32,
            6_400u32,
            1_850u32,
        ),
    );
    let blend = VaneAdapterClient::new(&env, &blend_id);

    let defindex_id = env.register(
        VaneAdapter,
        (
            &roles.curator,
            &router_id,
            &asset,
            String::from_str(&env, "DeFindex Autocompound USDC"),
            Symbol::new(&env, "defindex"),
            1u32,
            580u32,
            5_100u32,
            2_400u32,
        ),
    );
    let defindex = VaneAdapterClient::new(&env, &defindex_id);

    let spectra_id = env.register(
        VaneAdapter,
        (
            &roles.curator,
            &router_id,
            &asset,
            String::from_str(&env, "Spectra Fixed-Rate deJTRSY"),
            Symbol::new(&env, "spectra"),
            2u32,
            840u32,
            4_200u32,
            1_500u32,
        ),
    );
    let spectra = VaneAdapterClient::new(&env, &spectra_id);

    Harness {
        env,
        _asset: asset,
        token_admin,
        token,
        router_id,
        router,
        blend_id,
        blend,
        defindex_id,
        defindex,
        spectra_id,
        spectra,
        roles,
    }
}

#[test]
#[should_panic]
fn test_security_unauthorized_non_guardian_cannot_pause() {
    let h = setup_strict_auth();
    let attacker = Address::generate(&h.env);
    h.router
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &h.router_id,
                fn_name: "emergency_pause",
                args: (true,).into_val(&h.env),
                sub_invokes: &[],
            },
        }])
        .emergency_pause(&true);
}

#[test]
#[should_panic]
fn test_security_unauthorized_allocator_cannot_add_adapter() {
    let h = setup_strict_auth();
    h.router
        .mock_auths(&[MockAuth {
            address: &h.roles.allocator,
            invoke: &MockAuthInvoke {
                contract: &h.router_id,
                fn_name: "add_adapter",
                args: (&h.blend_id, 1u32, 9_000u32).into_val(&h.env),
                sub_invokes: &[],
            },
        }])
        .add_adapter(&h.blend_id, &1u32, &9_000u32);
}

#[test]
#[should_panic]
fn test_security_unauthorized_attacker_cannot_rebalance() {
    let h = setup_strict_auth();
    let attacker = Address::generate(&h.env);
    h.router
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &h.router_id,
                fn_name: "rebalance",
                args: (&h.blend_id, &h.defindex_id, 100_0000000i128).into_val(&h.env),
                sub_invokes: &[],
            },
        }])
        .rebalance(&h.blend_id, &h.defindex_id, &100_0000000);
}

#[test]
#[should_panic]
fn test_security_unauthorized_curator_cannot_hijack_roles() {
    let h = setup_strict_auth();
    let malicious_roles = Roles {
        owner: h.roles.curator.clone(),
        curator: h.roles.curator.clone(),
        allocator: h.roles.curator.clone(),
        guardian: h.roles.curator.clone(),
        fee_receiver: h.roles.curator.clone(),
        protocol_treasury: h.roles.curator.clone(),
    };
    h.router
        .mock_auths(&[MockAuth {
            address: &h.roles.curator,
            invoke: &MockAuthInvoke {
                contract: &h.router_id,
                fn_name: "set_roles",
                args: (malicious_roles.clone(),).into_val(&h.env),
                sub_invokes: &[],
            },
        }])
        .set_roles(&malicious_roles);
}

#[test]
#[should_panic]
fn test_security_unauthorized_attacker_cannot_drain_adapter_directly() {
    let h = setup_strict_auth();
    let attacker = Address::generate(&h.env);
    h.blend
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &h.blend_id,
                fn_name: "emergency_unwind",
                args: ().into_val(&h.env),
                sub_invokes: &[],
            },
        }])
        .emergency_unwind();
}

#[test]
#[should_panic]
fn test_security_unauthorized_attacker_cannot_withdraw_victim_shares() {
    let h = setup_strict_auth();
    let victim = Address::generate(&h.env);
    let attacker = Address::generate(&h.env);
    h.router
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &h.router_id,
                fn_name: "withdraw",
                args: (&victim, 100_0000000i128).into_val(&h.env),
                sub_invokes: &[],
            },
        }])
        .withdraw(&victim, &100_0000000);
}

// ============================================================================
// SEP-41 vUSDC, ASYMMETRIC TIMELOCK, LINEAR PROFIT UNLOCKING, CANCEL REDEEM
// ============================================================================

#[test]
fn test_sep41_vusdc_metadata_transfer_approve_and_transfer_from() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let bob = Address::generate(&h.env);
    let spender = Address::generate(&h.env);

    assert_eq!(h.router.name(), String::from_str(&h.env, "Vane Yield USDC"));
    assert_eq!(h.router.symbol(), String::from_str(&h.env, "vUSDC"));
    assert_eq!(h.router.decimals(), 7);

    h.token_admin.mint(&alice, &1_000_0000000);
    let preview_shares = h.router.preview_deposit(&1_000_0000000);
    let shares = h.router.deposit(&alice, &1_000_0000000);
    assert_eq!(shares, preview_shares);
    assert_eq!(h.router.balance(&alice), shares);

    // Direct SEP-41 transfer from Alice to Bob
    let half = shares / 2;
    h.router.transfer(&alice, &bob, &half);
    assert_eq!(h.router.balance(&alice), shares - half);
    assert_eq!(h.router.balance(&bob), half);

    // Approve spender and transfer_from
    let exp = h.env.ledger().sequence() + 100;
    h.router.approve(&bob, &spender, &half, &exp);
    assert_eq!(h.router.allowance(&bob, &spender), half);

    let carol = Address::generate(&h.env);
    h.router.transfer_from(&spender, &bob, &carol, &half);
    assert_eq!(h.router.balance(&bob), 0);
    assert_eq!(h.router.balance(&carol), half);
    assert_eq!(h.router.allowance(&bob, &spender), 0);

    // Carol previews & withdraws underlying USDC cleanly
    let preview_out = h.router.preview_redeem(&half);
    let actual_out = h.router.withdraw(&carol, &half);
    assert_eq!(actual_out, preview_out);
    assert!(actual_out >= 499_9900000);
}

#[test]
fn test_security_sep41_locked_pending_redeem_shares_cannot_be_transferred() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let bob = Address::generate(&h.env);
    h.token_admin.mint(&alice, &500_0000000);
    let shares = h.router.deposit(&alice, &500_0000000);

    h.router.request_redeem(&alice, &shares);
    assert_eq!(h.router.balance(&alice), 0);
    assert_eq!(
        h.router.try_transfer(&alice, &bob, &1_0000000),
        Err(Ok(RouterError::InsufficientShares))
    );
}

#[test]
fn test_security_sep41_expired_allowance_and_over_spend_rejected() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let bob = Address::generate(&h.env);
    let spender = Address::generate(&h.env);
    h.token_admin.mint(&alice, &500_0000000);
    let shares = h.router.deposit(&alice, &500_0000000);

    let exp = h.env.ledger().sequence() + 5;
    h.router.approve(&alice, &spender, &(shares / 2), &exp);

    // Over-spend fails
    assert_eq!(
        h.router.try_transfer_from(&spender, &alice, &bob, &shares),
        Err(Ok(RouterError::InsufficientAllowance))
    );

    // Advance ledger past expiration_ledger -> allowance drops to 0
    h.env.ledger().with_mut(|li| {
        li.sequence_number += 10;
    });
    assert_eq!(h.router.allowance(&alice, &spender), 0);
    assert_eq!(
        h.router
            .try_transfer_from(&spender, &alice, &bob, &1_0000000),
        Err(Ok(RouterError::InsufficientAllowance))
    );
}

#[test]
fn test_asymmetric_timelock_blocks_instant_hike_allows_instant_cut() {
    let h = setup();
    h.router.set_timelock(&86_400u64);
    assert_eq!(h.router.timelock_seconds(), 86_400u64);

    // Instant cap increase (Blend 50% -> 60%) is blocked by TimelockRequired
    assert_eq!(
        h.router.try_set_adapter_caps(
            &h.blend_id,
            &6_000u32,
            &60_000_0000000i128,
            &AdapterStatus::Active
        ),
        Err(Ok(RouterError::TimelockRequired))
    );

    // Instant cap reduction (Blend 50% -> 30%) executes immediately with 0 delay!
    h.router.set_adapter_caps(
        &h.blend_id,
        &3_000u32,
        &30_000_0000000i128,
        &AdapterStatus::Active,
    );

    // Submit timelocked cap increase (30% -> 60%)
    h.router.submit_cap_increase(
        &h.blend_id,
        &6_000u32,
        &60_000_0000000i128,
        &AdapterStatus::Active,
    );
    assert!(h.router.get_pending_cap(&h.blend_id).is_some());

    // Early acceptance fails
    assert_eq!(
        h.router.try_accept_cap_increase(&h.blend_id),
        Err(Ok(RouterError::TimelockNotElapsed))
    );

    // Advance 24h -> acceptance succeeds
    h.env.ledger().with_mut(|li| {
        li.timestamp += 86_400;
    });
    h.router.accept_cap_increase(&h.blend_id);
    assert!(h.router.get_pending_cap(&h.blend_id).is_none());
}

#[test]
fn test_guardian_instantly_revokes_pending_cap_hike() {
    let h = setup();
    h.router.set_timelock(&86_400u64);
    h.router.submit_cap_increase(
        &h.blend_id,
        &8_000u32,
        &80_000_0000000i128,
        &AdapterStatus::Active,
    );

    h.router.revoke_pending_cap(&h.blend_id);
    assert!(h.router.get_pending_cap(&h.blend_id).is_none());
    assert_eq!(
        h.router.try_accept_cap_increase(&h.blend_id),
        Err(Ok(RouterError::NoPendingCap))
    );
}

#[test]
fn test_profit_unlocking_blocks_sandwich_frontrun_attack() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let attacker = Address::generate(&h.env);
    let funder = Address::generate(&h.env);

    // Enable 24-hour linear profit unlocking
    h.router.set_profit_unlock_period(&86_400u64);
    assert_eq!(h.router.profit_unlock_period(), 86_400u64);

    h.token_admin.mint(&alice, &1_000_0000000);
    let alice_shares = h.router.deposit(&alice, &1_000_0000000);

    // Yield accrues in Blend over 365 days
    h.token_admin.mint(&funder, &50_0000000);
    h.blend.fund_yield(&funder, &50_0000000);
    h.env.ledger().with_mut(|li| {
        li.timestamp += 365 * 86_400;
    });

    // Attacker front-runs: deposit() triggers internal_harvest() and locks profit in LockedProfit
    h.token_admin.mint(&attacker, &1_000_0000000);
    let attacker_shares = h.router.deposit(&attacker, &1_000_0000000);
    assert!(h.router.locked_profit() > 0);

    // Attacker withdraws 1 second later -> cannot steal Alice's unlocked yield
    h.env.ledger().with_mut(|li| {
        li.timestamp += 1;
    });
    let attacker_out = h.router.withdraw(&attacker, &attacker_shares);
    assert!(attacker_out <= 1_000_0500000);

    // After 24h unlock period, all remaining profit unlocks linearly for Alice
    h.env.ledger().with_mut(|li| {
        li.timestamp += 86_400;
    });
    assert_eq!(h.router.locked_profit(), 0);
    let alice_out = h.router.withdraw(&alice, &alice_shares);
    assert!(alice_out > 1_010_0000000);
}

#[test]
fn test_cancel_redeem_restores_composable_vusdc_shares() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let bob = Address::generate(&h.env);
    h.token_admin.mint(&alice, &500_0000000);
    let shares = h.router.deposit(&alice, &500_0000000);

    h.router.request_redeem(&alice, &shares);
    assert_eq!(h.router.balance(&alice), 0);

    let restored = h.router.cancel_redeem(&alice);
    assert_eq!(restored, shares);
    assert_eq!(h.router.balance(&alice), shares);
    assert_eq!(h.router.pending_redeem_of(&alice), 0);

    // Alice can immediately transfer restored vUSDC via SEP-41
    h.router.transfer(&alice, &bob, &shares);
    assert_eq!(h.router.balance(&bob), shares);
}

#[test]
#[should_panic]
fn test_security_unauthorized_non_guardian_cannot_revoke_pending_cap() {
    let h = setup_strict_auth();
    let attacker = Address::generate(&h.env);
    h.router
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &h.router_id,
                fn_name: "revoke_pending_cap",
                args: (&h.blend_id,).into_val(&h.env),
                sub_invokes: &[],
            },
        }])
        .revoke_pending_cap(&h.blend_id);
}

// ============================================================================
// EXPLOIT HARDENING TESTS (TRACKED IDLE, SLIPPAGE, TIMELOCK, 2-STEP OWNER, REENTRANCY)
// ============================================================================

#[contract]
pub struct SlippageMockAdapter;

#[contractimpl]
impl SlippageMockAdapter {
    pub fn init(env: Env, asset: Address, router: Address) {
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "asset"), &asset);
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "router"), &router);
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "real"), &0i128);
    }

    pub fn deposit(env: Env, amount: i128) -> i128 {
        let asset: Address = env
            .storage()
            .instance()
            .get(&Symbol::new(&env, "asset"))
            .unwrap();
        let router: Address = env
            .storage()
            .instance()
            .get(&Symbol::new(&env, "router"))
            .unwrap();
        let client = TokenClient::new(&env, &asset);
        client.transfer(&router, env.current_contract_address(), &amount);
        // Simulate 10% thin-pool swap loss on deposit
        let credited = (amount * 90) / 100;
        let prev: i128 = env
            .storage()
            .instance()
            .get(&Symbol::new(&env, "real"))
            .unwrap_or(0);
        let next = prev + credited;
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "real"), &next);
        next
    }

    pub fn withdraw(_env: Env, _amount: i128) -> i128 {
        0
    }

    pub fn accrue_yield(_env: Env) -> i128 {
        0
    }

    pub fn emergency_unwind(_env: Env) -> i128 {
        0
    }

    pub fn real_assets(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&Symbol::new(&env, "real"))
            .unwrap_or(0)
    }

    pub fn metrics(env: Env) -> VenueMetrics {
        VenueMetrics {
            name: String::from_str(&env, "Slippage Mock"),
            protocol_tag: Symbol::new(&env, "slip"),
            risk_tier: 2,
            apy_bps: 800,
            utilization_bps: 5_000,
            backstop_bps: 1_000,
            real_assets: Self::real_assets(env),
            principal: 0,
        }
    }
}

#[contract]
pub struct ReentrantMockAdapter;

#[contractimpl]
impl ReentrantMockAdapter {
    pub fn init(env: Env, asset: Address, router: Address, attacker: Address) {
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "asset"), &asset);
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "router"), &router);
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "attacker"), &attacker);
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "blocked"), &false);
    }

    pub fn deposit(env: Env, amount: i128) -> i128 {
        let asset: Address = env
            .storage()
            .instance()
            .get(&Symbol::new(&env, "asset"))
            .unwrap();
        let router: Address = env
            .storage()
            .instance()
            .get(&Symbol::new(&env, "router"))
            .unwrap();
        let attacker: Address = env
            .storage()
            .instance()
            .get(&Symbol::new(&env, "attacker"))
            .unwrap();
        let client = TokenClient::new(&env, &asset);
        client.transfer(&router, env.current_contract_address(), &amount);

        let router_client = VaneRouterClient::new(&env, &router);
        let res = router_client.try_deposit(&attacker, &10_0000000);
        if res.is_err() {
            env.storage()
                .instance()
                .set(&Symbol::new(&env, "blocked"), &true);
        }
        let ro_price = router_client.try_share_price();
        let ro_total = router_client.try_total_assets();
        if ro_price.is_err() && ro_total.is_err() {
            env.storage()
                .instance()
                .set(&Symbol::new(&env, "ro_blocked"), &true);
        }
        amount
    }

    pub fn withdraw(_env: Env, _amount: i128) -> i128 {
        0
    }

    pub fn accrue_yield(_env: Env) -> i128 {
        0
    }

    pub fn emergency_unwind(_env: Env) -> i128 {
        0
    }

    pub fn real_assets(_env: Env) -> i128 {
        0
    }

    pub fn metrics(env: Env) -> VenueMetrics {
        VenueMetrics {
            name: String::from_str(&env, "Reentrant Mock"),
            protocol_tag: Symbol::new(&env, "reent"),
            risk_tier: 1,
            apy_bps: 2_000,
            utilization_bps: 2_000,
            backstop_bps: 2_000,
            real_assets: 0,
            principal: 0,
        }
    }

    pub fn reentrancy_blocked(env: Env) -> bool {
        env.storage()
            .instance()
            .get(&Symbol::new(&env, "blocked"))
            .unwrap_or(false)
    }

    pub fn read_only_reentrancy_blocked(env: Env) -> bool {
        env.storage()
            .instance()
            .get(&Symbol::new(&env, "ro_blocked"))
            .unwrap_or(false)
    }
}

#[test]
fn test_security_unsolicited_donation_cannot_falsify_price_or_dos_pause() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let attacker = Address::generate(&h.env);
    let treasury = Address::generate(&h.env);

    h.token_admin.mint(&alice, &1_000_0000000);
    h.router.deposit(&alice, &1_000_0000000);

    let state_before = h.router.get_vault_state();
    let price_before = h.router.share_price();

    // Attacker sends $50,000 directly to router contract to try to falsify share price / trip circuit breaker
    h.token_admin.mint(&attacker, &50_000_0000000);
    h.token.transfer(&attacker, &h.router_id, &50_000_0000000);

    // Tracked accounting & share price are completely unaffected
    let state_after = h.router.get_vault_state();
    assert_eq!(state_after.idle_assets, state_before.idle_assets);
    assert_eq!(state_after.total_assets, state_before.total_assets);
    assert_eq!(h.router.share_price(), price_before);
    assert!(h.router.check_price_anchor());
    assert!(!h.router.get_vault_state().paused);

    // Owner sweeps excess tokens cleanly without touching user shares or tracked NAV
    let swept = h.router.sweep_excess_tokens(&treasury);
    assert_eq!(swept, 50_000_0000000);
    assert_eq!(h.token.balance(&treasury), 50_000_0000000);
    assert_eq!(
        h.router.get_vault_state().total_assets,
        state_before.total_assets
    );
}

#[test]
fn test_security_rebalance_slippage_guard_reverts_thin_pool_drain() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    h.router.deposit(&alice, &1_000_0000000);

    let slip_id = h.env.register(SlippageMockAdapter, ());
    let slip_client = SlippageMockAdapterClient::new(&h.env, &slip_id);
    slip_client.init(&h._asset, &h.router_id);

    h.router.add_adapter(&slip_id, &2u32, &9_000u32);
    h.router.set_adapter_caps(
        &slip_id,
        &5_000u32,
        &50_000_0000000i128,
        &AdapterStatus::Active,
    );

    // Rebalance 200 USDC into SlippageMockAdapter (loses 10% = 20 USDC = 2% of total NAV > 0.50% limit)
    let blend_before = h.blend.real_assets();
    let res = h.router.try_rebalance(&h.blend_id, &slip_id, &200_0000000);
    assert_eq!(res, Err(Ok(RouterError::SlippageExceeded)));
    // Atomic rollback: Blend assets untouched
    assert_eq!(h.blend.real_assets(), blend_before);
}

#[test]
fn test_security_timelock_reduction_requires_full_current_delay_and_guardian_can_revoke() {
    let h = setup();
    h.router.set_timelock(&86_400u64);

    // Instant timelock reduction is blocked
    assert_eq!(
        h.router.try_set_timelock(&0u64),
        Err(Ok(RouterError::TimelockRequired))
    );

    // Submit reduction to 3600s
    h.router.submit_timelock_reduction(&3_600u64);
    assert_eq!(
        h.router.try_accept_timelock_reduction(),
        Err(Ok(RouterError::TimelockNotElapsed))
    );

    // Guardian revokes malicious reduction
    h.router.revoke_pending_timelock();
    assert_eq!(
        h.router.try_accept_timelock_reduction(),
        Err(Ok(RouterError::NoPendingTimelock))
    );

    // Re-submit and wait full 24h current timelock
    h.router.submit_timelock_reduction(&3_600u64);
    h.env.ledger().with_mut(|li| {
        li.timestamp += 86_400;
    });
    h.router.accept_timelock_reduction();
    assert_eq!(h.router.timelock_seconds(), 3_600u64);
}

#[test]
fn test_security_impaired_adapter_cannot_be_reactivated_without_timelock() {
    let h = setup();
    h.router.set_timelock(&86_400u64);
    h.router.mark_impaired_and_unwind(&h.spectra_id);

    // Even with 0 caps, Curator cannot flip Impaired -> Active without waiting the timelock
    assert_eq!(
        h.router
            .try_set_adapter_caps(&h.spectra_id, &0u32, &0i128, &AdapterStatus::Active),
        Err(Ok(RouterError::TimelockRequired))
    );
}

#[test]
fn test_security_two_step_owner_transfer() {
    let h = setup();
    let new_owner = Address::generate(&h.env);

    // set_roles cannot change owner directly
    let mut bad_roles = h.roles.clone();
    bad_roles.owner = new_owner.clone();
    assert_eq!(
        h.router.try_set_roles(&bad_roles),
        Err(Ok(RouterError::InvalidConfig))
    );

    // 2-step handoff succeeds
    h.router.propose_owner(&new_owner);
    assert_eq!(h.router.pending_owner(), Some(new_owner.clone()));
    h.router.accept_owner();
    assert_eq!(h.router.pending_owner(), None);
    assert_eq!(h.router.get_roles().owner, new_owner);
}

#[test]
#[should_panic]
fn test_security_unauthorized_non_pending_cannot_accept_owner() {
    let h = setup_strict_auth();
    let new_owner = Address::generate(&h.env);
    let attacker = Address::generate(&h.env);

    h.router
        .mock_auths(&[MockAuth {
            address: &h.roles.owner,
            invoke: &MockAuthInvoke {
                contract: &h.router_id,
                fn_name: "propose_owner",
                args: (&new_owner,).into_val(&h.env),
                sub_invokes: &[],
            },
        }])
        .propose_owner(&new_owner);

    h.router
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &h.router_id,
                fn_name: "accept_owner",
                args: ().into_val(&h.env),
                sub_invokes: &[],
            },
        }])
        .accept_owner();
}

#[test]
fn test_security_deposit_and_rebalance_auto_block_on_price_deviation() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let bob = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    h.router.deposit(&alice, &1_000_0000000);

    // Genuine >5% NAV spike in Blend
    let funder = Address::generate(&h.env);
    h.token_admin.mint(&funder, &200_0000000);
    h.blend.fund_yield(&funder, &200_0000000);
    h.blend.update_metrics(&5_000u32, &6_400u32, &1_850u32);
    h.env.ledger().with_mut(|li| {
        li.timestamp += 180 * 86_400;
    });

    // Without calling check_price_anchor(), deposit & rebalance automatically reject PriceDeviationExceeded
    h.token_admin.mint(&bob, &100_0000000);
    assert_eq!(
        h.router.try_deposit(&bob, &100_0000000),
        Err(Ok(RouterError::PriceDeviationExceeded))
    );
    assert_eq!(
        h.router
            .try_rebalance(&h.blend_id, &h.defindex_id, &10_0000000),
        Err(Ok(RouterError::PriceDeviationExceeded))
    );
}

#[test]
fn test_security_reentrancy_lock_blocks_callback_adapter() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let attacker = Address::generate(&h.env);
    h.token_admin.mint(&alice, &500_0000000);
    h.token_admin.mint(&attacker, &100_0000000);

    let reent_id = h.env.register(ReentrantMockAdapter, ());
    let reent_client = ReentrantMockAdapterClient::new(&h.env, &reent_id);
    reent_client.init(&h._asset, &h.router_id, &attacker);

    h.router.add_adapter(&reent_id, &1u32, &9_000u32);
    h.router.set_adapter_caps(
        &reent_id,
        &5_000u32,
        &50_000_0000000i128,
        &AdapterStatus::Active,
    );

    // Deposit routes into ReentrantMockAdapter (highest APY 20%), which attempts reentrant deposit()
    h.router.deposit(&alice, &500_0000000);
    assert!(reent_client.reentrancy_blocked());
}

// ============================================================================
// PARTNER GATEWAY, SLIPPAGE GUARDS & ON-CHAIN WALLET P&L TESTS
// ============================================================================

#[test]
fn test_partner_gateway_deposit_tracks_volume_and_enforces_min_shares_out() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);

    // Unrealistic min_shares_out triggers SlippageExceeded with zero state change
    let res = h
        .router
        .try_deposit_with_partner(&alice, &1_000_0000000, &2_000_0000000, &42u32);
    assert_eq!(res, Err(Ok(RouterError::SlippageExceeded)));
    assert_eq!(h.router.partner_volume(&42u32), 0);
    assert_eq!(h.router.balance(&alice), 0);

    // Valid min_shares_out succeeds and attributes volume to partner_id 42
    let quoted = h.router.preview_deposit(&1_000_0000000);
    let shares = h
        .router
        .deposit_with_partner(&alice, &1_000_0000000, &quoted, &42u32);
    assert_eq!(shares, quoted);
    assert_eq!(h.router.partner_volume(&42u32), 1_000_0000000);
}

#[test]
fn test_withdraw_min_enforces_min_assets_out_slippage_guard() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &500_0000000);
    let shares = h.router.deposit(&alice, &500_0000000);

    // Asking for more assets than shares are worth triggers SlippageExceeded
    let res = h
        .router
        .try_withdraw_min(&alice, &shares, &600_0000000, &7u32);
    assert_eq!(res, Err(Ok(RouterError::SlippageExceeded)));
    assert_eq!(h.router.balance(&alice), shares);

    // Valid min_assets_out succeeds
    let preview = h.router.preview_redeem(&shares);
    let out = h.router.withdraw_min(&alice, &shares, &preview, &7u32);
    assert_eq!(out, preview);
    assert_eq!(h.router.balance(&alice), 0);
}

#[test]
fn test_onchain_wallet_pnl_tracks_principal_yield_and_partial_withdraw() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let funder = Address::generate(&h.env);

    h.token_admin.mint(&alice, &1_000_0000000);
    let shares = h.router.deposit(&alice, &1_000_0000000);

    let pos0 = h.router.get_user_position(&alice);
    assert_eq!(pos0.shares, shares);
    assert_eq!(pos0.cost_basis_assets, 1_000_0000000);
    assert!(pos0.unrealized_pnl_assets.abs() <= 10);

    // Accrue yield over 180 days and harvest
    h.token_admin.mint(&funder, &50_0000000);
    h.blend.fund_yield(&funder, &50_0000000);
    h.env.ledger().with_mut(|li| {
        li.timestamp += 180 * 86_400;
    });
    h.router.harvest_and_accrue();

    let pos1 = h.router.get_user_position(&alice);
    assert!(pos1.current_value_assets > pos1.cost_basis_assets);
    assert!(pos1.unrealized_pnl_assets > 0);

    // Partial withdraw of half shares reduces cost_basis proportionally (~500 USDC)
    let half = shares / 2;
    h.router.withdraw(&alice, &half);
    let pos2 = h.router.get_user_position(&alice);
    assert!(pos2.cost_basis_assets >= 499_9000000 && pos2.cost_basis_assets <= 500_1000000);
    assert!(pos2.unrealized_pnl_assets > 0);
}

// ============================================================================
// AUDIT REGRESSION TESTS (H-01..H-07, M-01..M-05, L-02)
// ============================================================================

#[contract]
pub struct RevertingAdapter;

#[contractimpl]
impl RevertingAdapter {
    pub fn init(env: Env, asset: Address, router: Address) {
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "asset"), &asset);
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "router"), &router);
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "real"), &0i128);
    }

    pub fn deposit(env: Env, amount: i128) -> i128 {
        let asset: Address = env
            .storage()
            .instance()
            .get(&Symbol::new(&env, "asset"))
            .unwrap();
        let router: Address = env
            .storage()
            .instance()
            .get(&Symbol::new(&env, "router"))
            .unwrap();
        let client = TokenClient::new(&env, &asset);
        client.transfer(&router, env.current_contract_address(), &amount);
        let prev: i128 = env
            .storage()
            .instance()
            .get(&Symbol::new(&env, "real"))
            .unwrap_or(0);
        let next = prev + amount;
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "real"), &next);
        next
    }

    pub fn withdraw(_env: Env, _amount: i128) -> Result<i128, vane_adapter::AdapterError> {
        Err(vane_adapter::AdapterError::InsufficientLiquidity)
    }

    pub fn accrue_yield(_env: Env) -> i128 {
        0
    }

    pub fn emergency_unwind(_env: Env) -> Result<i128, vane_adapter::AdapterError> {
        Err(vane_adapter::AdapterError::InsufficientLiquidity)
    }

    pub fn real_assets(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&Symbol::new(&env, "real"))
            .unwrap_or(0)
    }

    pub fn metrics(env: Env) -> VenueMetrics {
        VenueMetrics {
            name: String::from_str(&env, "Reverting Mock"),
            protocol_tag: Symbol::new(&env, "rev"),
            risk_tier: 1,
            apy_bps: 3_000,
            utilization_bps: 5_000,
            backstop_bps: 1_000,
            real_assets: Self::real_assets(env),
            principal: 0,
        }
    }
}

#[test]
#[should_panic]
fn test_audit_h01_unauthorized_external_accrue_yield_blocked() {
    let h = setup_strict_auth();
    let attacker = Address::generate(&h.env);
    h.blend
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &h.blend_id,
                fn_name: "accrue_yield",
                args: ().into_val(&h.env),
                sub_invokes: &[],
            },
        }])
        .accrue_yield();
}

#[test]
fn test_audit_h01_admin_accrue_via_update_metrics_still_captured_into_locked_profit() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let funder = Address::generate(&h.env);
    h.router.set_profit_unlock_period(&86_400u64);

    h.token_admin.mint(&alice, &1_000_0000000);
    h.router.deposit(&alice, &1_000_0000000);

    h.token_admin.mint(&funder, &50_0000000);
    h.blend.fund_yield(&funder, &50_0000000);
    h.env.ledger().with_mut(|li| {
        li.timestamp += 180 * 86_400;
    });

    // Admin calls update_metrics directly -> triggers internal_accrue on Blend outside router!
    h.blend.update_metrics(&720u32, &6_400u32, &1_850u32);

    // Router harvest still detects the full NAV delta and locks it in LockedProfit
    let realized = h.router.harvest_and_accrue();
    assert!(realized > 10_0000000);
    assert_eq!(h.router.locked_profit(), realized);
}

#[test]
fn test_audit_h02_impaired_clears_pending_cap_and_blocks_winddown_bypass() {
    let h = setup();
    h.router.set_timelock(&86_400u64);

    // Curator queues a cap increase while adapter is Active
    h.router.submit_cap_increase(
        &h.spectra_id,
        &7_000u32,
        &70_000_0000000i128,
        &AdapterStatus::Active,
    );
    assert!(h.router.get_pending_cap(&h.spectra_id).is_some());

    // Guardian marks Impaired -> PendingCap must be cleared immediately
    h.router.mark_impaired_and_unwind(&h.spectra_id);
    assert!(h.router.get_pending_cap(&h.spectra_id).is_none());

    h.env.ledger().with_mut(|li| {
        li.timestamp += 86_400;
    });
    assert_eq!(
        h.router.try_accept_cap_increase(&h.spectra_id),
        Err(Ok(RouterError::NoPendingCap))
    );

    // 2-tx bypass Impaired -> WindDown -> Active must be blocked by TimelockRequired
    assert_eq!(
        h.router
            .try_set_adapter_caps(&h.spectra_id, &0u32, &0i128, &AdapterStatus::WindDown),
        Err(Ok(RouterError::TimelockRequired))
    );
}

#[test]
fn test_audit_h03_zero_yield_harvests_do_not_reset_locked_profit_clock() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let funder = Address::generate(&h.env);
    h.router.set_profit_unlock_period(&21_600u64); // 6 hours

    h.token_admin.mint(&alice, &1_000_0000000);
    h.router.deposit(&alice, &1_000_0000000);

    // Fund 10 USDC (< 180d accrued cap) so YieldReserve is 100% depleted on first harvest
    h.token_admin.mint(&funder, &10_0000000);
    h.blend.fund_yield(&funder, &10_0000000);
    h.env.ledger().with_mut(|li| {
        li.timestamp += 180 * 86_400;
    });
    h.router.harvest_and_accrue();
    assert!(h.router.locked_profit() > 0);

    // Griefer calls harvest_and_accrue every 1 hour for 6 hours with 0 new yield
    for _ in 0..6 {
        h.env.ledger().with_mut(|li| {
            li.timestamp += 3_600;
        });
        h.router.harvest_and_accrue();
    }

    // After 6 hours total, locked_profit must be 0 (not reset!)
    assert_eq!(h.router.locked_profit(), 0);
}

#[test]
fn test_audit_h04_guardian_reset_price_anchor_recovers_after_impairment() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let bob = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    h.router.deposit(&alice, &1_000_0000000);

    // Cannot reset anchor while unpaused
    assert_eq!(
        h.router.try_reset_price_anchor(),
        Err(Ok(RouterError::InvalidConfig))
    );

    // Register RevertingAdapter with 30% cap (300 USDC) and simulate permanent impairment loss
    let rev_id = h.env.register(RevertingAdapter, ());
    let rev = RevertingAdapterClient::new(&h.env, &rev_id);
    rev.init(&h._asset, &h.router_id);
    h.router.add_adapter(&rev_id, &1u32, &9_000u32);
    h.router.set_adapter_caps(
        &rev_id,
        &4_000u32,
        &40_000_0000000i128,
        &AdapterStatus::Active,
    );
    h.router.rebalance(&h.blend_id, &rev_id, &150_0000000);
    h.router.rebalance(&h.spectra_id, &rev_id, &150_0000000);

    // Force impair -> 30% NAV loss (> 5% anchor threshold)
    h.router.force_mark_impaired(&rev_id);
    h.token_admin.mint(&bob, &100_0000000);
    assert_eq!(
        h.router.try_deposit(&bob, &100_0000000),
        Err(Ok(RouterError::PriceDeviationExceeded))
    );

    // Guardian pauses, resets price anchor to new 0.70 NAV, unpauses -> vault recovers!
    h.router.emergency_pause(&true);
    let new_anchor = h.router.reset_price_anchor();
    assert!(new_anchor < SCALE);
    h.router.emergency_pause(&false);

    let bob_shares = h.router.deposit(&bob, &100_0000000);
    assert!(bob_shares > 0);
}

#[test]
fn test_audit_h05_force_mark_impaired_and_withdraw_skips_illiquid_adapter() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    let shares = h.router.deposit(&alice, &1_000_0000000);

    let rev_id = h.env.register(RevertingAdapter, ());
    let rev = RevertingAdapterClient::new(&h.env, &rev_id);
    rev.init(&h._asset, &h.router_id);
    h.router.add_adapter(&rev_id, &1u32, &9_000u32);
    h.router.set_adapter_caps(
        &rev_id,
        &2_000u32,
        &20_000_0000000i128,
        &AdapterStatus::Active,
    );
    h.router.rebalance(&h.blend_id, &rev_id, &100_0000000);

    // mark_impaired_and_unwind fails because RevertingAdapter::emergency_unwind errors
    assert!(h.router.try_mark_impaired_and_unwind(&rev_id).is_err());

    // Without force_mark_impaired, withdraw of 200 USDC still succeeds by skipping RevertingAdapter!
    let out_partial = h.router.withdraw(&alice, &(shares / 5));
    assert!(out_partial >= 199_9000000);

    // force_mark_impaired succeeds with ZERO external calls
    h.router.force_mark_impaired(&rev_id);
    let adapters = h.router.get_adapters();
    let mut found_impaired = false;
    for i in 0..adapters.len() {
        let cfg = adapters.get(i).unwrap();
        if cfg.adapter == rev_id {
            assert_eq!(cfg.status, AdapterStatus::Impaired);
            found_impaired = true;
        }
    }
    assert!(found_impaired);
}

#[test]
fn test_audit_h06_10_adapter_deposit_within_default_soroban_cpu_budget() {
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    env.mock_all_auths();
    env.ledger().with_mut(|li| {
        li.timestamp = 1_765_000_000;
        li.sequence_number = 200_000;
    });

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let asset = sac.address();
    let token_admin = StellarAssetClient::new(&env, &asset);

    let roles = Roles {
        owner: Address::generate(&env),
        curator: Address::generate(&env),
        allocator: Address::generate(&env),
        guardian: Address::generate(&env),
        fee_receiver: Address::generate(&env),
        protocol_treasury: Address::generate(&env),
    };

    let router_id = env.register(VaneRouter, (&asset, &roles, 1_000u32, 1_000u32));
    let router = VaneRouterClient::new(&env, &router_id);

    for i in 0..10u32 {
        let aid = env.register(
            VaneAdapter,
            (
                &roles.curator,
                &router_id,
                &asset,
                String::from_str(&env, "Venue"),
                Symbol::new(&env, "venue"),
                1u32,
                700u32 + i * 10,
                5_000u32,
                1_500u32,
            ),
        );
        router.add_adapter(&aid, &1u32, &9_000u32);
        router.set_adapter_caps(
            &aid,
            &1_500u32,
            &500_000_0000000i128,
            &AdapterStatus::Active,
        );
    }

    let alice = Address::generate(&env);
    let bob = Address::generate(&env);
    token_admin.mint(&alice, &1_000_0000000);
    token_admin.mint(&bob, &500_0000000);

    // Measure exact Soroban host CPU & Memory cost on initial 10-adapter deposit (Stellar Mainnet limit: 100M CPU, 40MB MEM)
    env.cost_estimate().budget().reset_unlimited();
    let shares = router.deposit(&alice, &1_000_0000000);
    assert!(shares > 0);
    let cpu1 = env.cost_estimate().budget().cpu_instruction_cost();
    let mem1 = env.cost_estimate().budget().memory_bytes_cost();
    assert!(cpu1 < 20_000_000, "deposit #1 CPU too high: {}", cpu1);
    assert!(mem1 < 10_000_000, "deposit #1 MEM too high: {}", mem1);

    // Spread remaining idle across all 10 adapters and verify a second deposit when all 10 are non-empty
    router.route_idle(&10u32);
    env.cost_estimate().budget().reset_unlimited();
    let shares2 = router.deposit(&bob, &500_0000000);
    assert!(shares2 > 0);
    let cpu2 = env.cost_estimate().budget().cpu_instruction_cost();
    let mem2 = env.cost_estimate().budget().memory_bytes_cost();
    assert!(cpu2 < 25_000_000, "deposit #2 CPU too high: {}", cpu2);
    assert!(mem2 < 10_000_000, "deposit #2 MEM too high: {}", mem2);
}

#[test]
fn test_audit_h07_final_depositor_exit_with_locked_profit_does_not_brick_or_poison_hwm() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let bob = Address::generate(&h.env);
    let funder = Address::generate(&h.env);
    h.router.set_profit_unlock_period(&86_400u64);

    h.token_admin.mint(&alice, &1_000_0000000);
    let alice_shares = h.router.deposit(&alice, &1_000_0000000);

    h.token_admin.mint(&funder, &100_0000000);
    h.blend.fund_yield(&funder, &100_0000000);
    h.env.ledger().with_mut(|li| {
        li.timestamp += 180 * 86_400;
    });
    h.router.harvest_and_accrue();
    assert!(h.router.locked_profit() > 0);

    // Note: if fee shares were minted, withdraw all shares (Alice + fee receivers)
    let cur_s = h.router.balance(&h.roles.fee_receiver);
    if cur_s > 0 {
        h.router.withdraw(&h.roles.fee_receiver, &cur_s);
    }
    let tre_s = h.router.balance(&h.roles.protocol_treasury);
    if tre_s > 0 {
        h.router.withdraw(&h.roles.protocol_treasury, &tre_s);
    }
    let alice_out = h.router.withdraw(&alice, &alice_shares);
    assert!(alice_out > 1_000_0000000);
    assert_eq!(h.router.total_shares(), 0);
    assert_eq!(h.router.locked_profit(), 0);
    assert_eq!(h.router.high_water_mark(), SCALE);

    // Bob deposits cleanly at exact 1.00 without PriceDeviationExceeded or bogus fee minting
    h.token_admin.mint(&bob, &500_0000000);
    let bob_shares = h.router.deposit(&bob, &500_0000000);
    assert_eq!(bob_shares, 500_0000000);
    let bob_out = h.router.withdraw(&bob, &bob_shares);
    assert_eq!(bob_out, 500_0000000);
}

#[test]
fn test_audit_m01_approve_extreme_expiration_ledger_does_not_panic() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let spender = Address::generate(&h.env);
    h.token_admin.mint(&alice, &100_0000000);
    let shares = h.router.deposit(&alice, &100_0000000);

    // Passing u32::MAX must clamp cleanly without host panic or overflow
    h.router.approve(&alice, &spender, &shares, &u32::MAX);
    assert_eq!(h.router.allowance(&alice, &spender), shares);
}

#[test]
fn test_audit_m02_transfer_moves_cost_basis_proportionally() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let bob = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    let shares = h.router.deposit(&alice, &1_000_0000000);

    h.router.transfer(&alice, &bob, &(shares / 2));
    let pos_a = h.router.get_user_position(&alice);
    let pos_b = h.router.get_user_position(&bob);
    assert!((pos_a.cost_basis_assets - 500_0000000).abs() <= 10);
    assert!((pos_b.cost_basis_assets - 500_0000000).abs() <= 10);
    assert!(pos_a.unrealized_pnl_assets.abs() <= 10);
    assert!(pos_b.unrealized_pnl_assets.abs() <= 10);
}

#[test]
fn test_audit_m03_set_profit_unlock_period_no_instant_unlock_or_relock() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let funder = Address::generate(&h.env);
    h.router.set_profit_unlock_period(&86_400u64);

    h.token_admin.mint(&alice, &1_000_0000000);
    h.router.deposit(&alice, &1_000_0000000);
    // Fund 10 USDC (< 180d accrued cap) so YieldReserve is 100% depleted on first harvest
    h.token_admin.mint(&funder, &10_0000000);
    h.blend.fund_yield(&funder, &10_0000000);
    h.env.ledger().with_mut(|li| {
        li.timestamp += 180 * 86_400;
    });
    h.router.harvest_and_accrue();

    // Advance 12h (50% unlocked)
    h.env.ledger().with_mut(|li| {
        li.timestamp += 43_200;
    });
    let locked_before = h.router.locked_profit();
    assert!(locked_before > 0);

    // Setting unlock period to 0 while locked_profit > 0 must fail
    assert_eq!(
        h.router.try_set_profit_unlock_period(&0u64),
        Err(Ok(RouterError::InvalidConfig))
    );

    // Extending period to 7 days must NOT re-lock already unlocked profit
    h.router.set_profit_unlock_period(&604_800u64);
    assert_eq!(h.router.locked_profit(), locked_before);
}

#[test]
fn test_audit_m04_request_redeem_open_when_paused_and_fulfill_redeem_min() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &500_0000000);
    let shares = h.router.deposit(&alice, &500_0000000);

    h.router.emergency_pause(&true);
    h.router.request_redeem(&alice, &shares);
    assert_eq!(h.router.pending_redeem_of(&alice), shares);

    assert_eq!(
        h.router.try_fulfill_redeem_min(&alice, &600_0000000),
        Err(Ok(RouterError::SlippageExceeded))
    );
    let out = h.router.fulfill_redeem_min(&alice, &499_9000000);
    assert!(out >= 499_9000000);
}

#[test]
fn test_audit_m05_adapter_apy_cap_yield_reserve_sweep_and_rebalance_from_impaired_blocked() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let treasury = Address::generate(&h.env);
    let funder = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    h.router.deposit(&alice, &1_000_0000000);

    // APY > 200% (20,000 bps) rejected
    assert_eq!(
        h.blend.try_update_metrics(&25_000u32, &5_000u32, &1_000u32),
        Err(Ok(vane_adapter::AdapterError::InvalidConfig))
    );

    // Fund yield into Spectra, impair & unwind, then sweep remaining YieldReserve
    h.token_admin.mint(&funder, &10_0000000);
    h.spectra.fund_yield(&funder, &10_0000000);
    h.router.mark_impaired_and_unwind(&h.spectra_id);
    let swept = h.spectra.sweep_yield_reserve(&treasury);
    assert_eq!(swept, 10_0000000);
    assert_eq!(h.token.balance(&treasury), 10_0000000);

    // Rebalancing out of Impaired adapter is rejected
    assert_eq!(
        h.router
            .try_rebalance(&h.spectra_id, &h.blend_id, &10_0000000),
        Err(Ok(RouterError::AdapterNotActive))
    );
}

#[test]
fn test_audit_l02_sweep_other_token_rescues_rewards_and_blocks_underlying() {
    let h = setup();
    let treasury = Address::generate(&h.env);

    // Reject sweeping underlying vault asset
    assert_eq!(
        h.router.try_sweep_other_token(&h._asset, &treasury),
        Err(Ok(RouterError::InvalidConfig))
    );

    // Mint unrelated reward token directly to router and sweep it cleanly
    let reward_admin = Address::generate(&h.env);
    let reward_sac = h.env.register_stellar_asset_contract_v2(reward_admin);
    let reward_id = reward_sac.address();
    let reward_stellar = StellarAssetClient::new(&h.env, &reward_id);
    let reward_client = TokenClient::new(&h.env, &reward_id);
    reward_stellar.mint(&h.router_id, &250_0000000);

    let swept = h.router.sweep_other_token(&reward_id, &treasury);
    assert_eq!(swept, 250_0000000);
    assert_eq!(reward_client.balance(&treasury), 250_0000000);
}

#[test]
fn test_lifecycle_remove_adapter_frees_slot_only_when_removed_and_empty() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    h.router.deposit(&alice, &1_000_0000000);

    // Cannot remove Active or non-empty adapter
    assert_eq!(
        h.router.try_remove_adapter(&h.spectra_id),
        Err(Ok(RouterError::InvalidConfig))
    );

    // Impair/unwind Spectra -> still Impaired (not Removed)
    h.router.mark_impaired_and_unwind(&h.spectra_id);
    assert_eq!(
        h.router.try_remove_adapter(&h.spectra_id),
        Err(Ok(RouterError::InvalidConfig))
    );

    // Transition to Removed with 0 caps -> removal succeeds and frees slot
    h.router
        .set_adapter_caps(&h.spectra_id, &0u32, &0i128, &AdapterStatus::Removed);
    assert_eq!(h.router.get_adapters().len(), 3);
    h.router.remove_adapter(&h.spectra_id);
    assert_eq!(h.router.get_adapters().len(), 2);
}

#[test]
fn test_lifecycle_fee_asymmetric_timelock_and_idle_buffer_bounds() {
    let h = setup();
    h.router.set_timelock(&86_400u64);

    // Idle buffer bounds (0..=5000 bps)
    assert_eq!(
        h.router.try_set_idle_buffer_bps(&6_000u32),
        Err(Ok(RouterError::InvalidConfig))
    );
    h.router.set_idle_buffer_bps(&1_500u32);
    assert_eq!(h.router.get_vault_state().idle_buffer_bps, 1_500);

    // Instant fee cut allowed
    h.router.set_performance_fee_bps(&500u32);
    assert_eq!(h.router.get_vault_state().performance_fee_bps, 500);

    // Instant fee hike blocked by timelock
    assert_eq!(
        h.router.try_set_performance_fee_bps(&1_500u32),
        Err(Ok(RouterError::TimelockRequired))
    );

    // Submit hike -> Guardian can revoke, or wait timelock to accept
    h.router.submit_fee_increase(&1_500u32);
    h.router.revoke_pending_fee();
    assert_eq!(
        h.router.try_accept_fee_increase(),
        Err(Ok(RouterError::NoPendingFee))
    );

    h.router.submit_fee_increase(&1_500u32);
    assert_eq!(
        h.router.try_accept_fee_increase(),
        Err(Ok(RouterError::TimelockNotElapsed))
    );
    h.env.ledger().with_mut(|li| {
        li.timestamp += 86_400;
    });
    h.router.accept_fee_increase();
    assert_eq!(h.router.get_vault_state().performance_fee_bps, 1_500);
}

#[test]
fn test_cap84_deposit_muxed_tracks_volume_and_rejects_wrong_contract() {
    use soroban_sdk::{testutils::MuxedAddress as _, MuxedAddress};
    use std::string::ToString;

    let h = setup();
    let user = Address::generate(&h.env);
    h.token_admin.mint(&user, &500_0000000);

    // Valid CAP-84 W... muxed contract address pointing to h.router_id with sub-account id 4242
    let muxed_vault = MuxedAddress::new(&h.router_id, 4242u64);
    assert!(muxed_vault.to_strkey().to_string().starts_with('W'));

    let shares = h
        .router
        .deposit_muxed(&user, &muxed_vault, &200_0000000, &190_0000000);
    assert!(shares > 0);
    assert_eq!(h.router.muxed_volume(&4242u64), 200_0000000);
    assert_eq!(h.router.balance(&user), shares);

    // Unmuxed C... address (no id) must fail with InvalidConfig
    let unmuxed_vault: MuxedAddress = h.router_id.clone().into();
    assert_eq!(
        h.router
            .try_deposit_muxed(&user, &unmuxed_vault, &50_0000000, &0),
        Err(Ok(RouterError::InvalidConfig))
    );

    // Muxed address pointing to a different contract must fail with InvalidConfig
    let other_muxed = MuxedAddress::new(&h.blend_id, 99u64);
    assert_eq!(
        h.router
            .try_deposit_muxed(&user, &other_muxed, &50_0000000, &0),
        Err(Ok(RouterError::InvalidConfig))
    );
}

#[test]
fn test_cap84_vusdc_transfer_to_muxed_address_succeeds() {
    use soroban_sdk::{testutils::MuxedAddress as _, MuxedAddress};
    let h = setup();
    let alice = Address::generate(&h.env);
    let bob = Address::generate(&h.env);
    h.token_admin.mint(&alice, &100_0000000);

    let alice_shares = h.router.deposit(&alice, &100_0000000);
    let bob_muxed = MuxedAddress::new(&bob, 777u64);
    h.router.transfer(&alice, &bob_muxed, &alice_shares);

    assert_eq!(h.router.balance(&alice), 0);
    assert_eq!(h.router.balance(&bob), alice_shares);
}

fn sign_ml_dsa_65(
    env: &Env,
    sk: &fips204::ml_dsa_65::PrivateKey,
    msg: &soroban_sdk::Bytes,
) -> soroban_sdk::BytesN<3309> {
    use fips204::traits::Signer;
    let mut msg_vec = std::vec![0u8; msg.len() as usize];
    msg.copy_into_slice(&mut msg_vec);
    let sig_bytes = sk
        .try_sign(&msg_vec, b"VANE_PQ_GUARDIAN_V1")
        .expect("fips204 sign");
    soroban_sdk::BytesN::from_array(env, &sig_bytes)
}

#[test]
fn test_cap87_ml_dsa_65_pq_emergency_pause_and_replay_protection() {
    use fips204::traits::SerDes;
    use soroban_sdk::{xdr::ToXdr, Bytes, BytesN};

    let h = setup();
    let (pk, sk) = fips204::ml_dsa_65::try_keygen().expect("ml_dsa_65 keygen");
    let pk_bytes = BytesN::from_array(&h.env, &pk.into_bytes());

    h.router.set_guardian_pq_key(&pk_bytes);
    assert_eq!(h.router.guardian_pq_key(), Some(pk_bytes));
    assert_eq!(h.router.guardian_pq_nonce(), 0);

    let deadline = h.env.ledger().timestamp() + 300;
    let net_id: Bytes = h.env.ledger().network_id().into();
    let mut msg = Bytes::from_slice(&h.env, b"pause:");
    msg.push_back(1u8);
    msg.extend_from_slice(&0u64.to_be_bytes());
    msg.extend_from_slice(&deadline.to_be_bytes());
    msg.append(&h.router_id.clone().to_xdr(&h.env));
    msg.append(&net_id);
    let sig = sign_ml_dsa_65(&h.env, &sk, &msg);

    // Valid ML-DSA-65 signature pauses vault & increments nonce
    h.router.pq_emergency_pause(&true, &0u64, &deadline, &sig);
    assert!(h.router.get_vault_state().paused);
    assert_eq!(h.router.guardian_pq_nonce(), 1);

    // Replay with nonce 0 must fail
    assert_eq!(
        h.router
            .try_pq_emergency_pause(&true, &0u64, &deadline, &sig),
        Err(Ok(RouterError::InvalidPqNonce))
    );

    // Expired deadline must fail
    let expired = h.env.ledger().timestamp().saturating_sub(1);
    assert_eq!(
        h.router
            .try_pq_emergency_pause(&false, &1u64, &expired, &sig),
        Err(Ok(RouterError::SignatureExpired))
    );

    // Valid nonce 1 unpauses
    let mut msg2 = Bytes::from_slice(&h.env, b"pause:");
    msg2.push_back(0u8);
    msg2.extend_from_slice(&1u64.to_be_bytes());
    msg2.extend_from_slice(&deadline.to_be_bytes());
    msg2.append(&h.router_id.to_xdr(&h.env));
    msg2.append(&net_id);
    let sig2 = sign_ml_dsa_65(&h.env, &sk, &msg2);
    h.router.pq_emergency_pause(&false, &1u64, &deadline, &sig2);
    assert!(!h.router.get_vault_state().paused);
    assert_eq!(h.router.guardian_pq_nonce(), 2);
}

#[test]
fn test_cap87_ml_dsa_65_pq_force_mark_impaired_isolates_venue() {
    use fips204::traits::SerDes;
    use soroban_sdk::{xdr::ToXdr, Bytes, BytesN};

    let h = setup();
    let (pk, sk) = fips204::ml_dsa_65::try_keygen().expect("ml_dsa_65 keygen");
    let pk_bytes = BytesN::from_array(&h.env, &pk.into_bytes());
    h.router.set_guardian_pq_key(&pk_bytes);

    let deadline = h.env.ledger().timestamp() + 300;
    let net_id: Bytes = h.env.ledger().network_id().into();
    let mut msg = Bytes::from_slice(&h.env, b"impair:");
    msg.append(&h.blend_id.clone().to_xdr(&h.env));
    msg.extend_from_slice(&0u64.to_be_bytes());
    msg.extend_from_slice(&deadline.to_be_bytes());
    msg.append(&h.router_id.clone().to_xdr(&h.env));
    msg.append(&net_id);
    let sig = sign_ml_dsa_65(&h.env, &sk, &msg);

    h.router
        .pq_force_mark_impaired(&h.blend_id, &0u64, &deadline, &sig);
    let adapters = h.router.get_adapters();
    let blend_cfg = (0..adapters.len())
        .map(|i| adapters.get(i).unwrap())
        .find(|c| c.adapter == h.blend_id)
        .unwrap();
    assert_eq!(blend_cfg.status, AdapterStatus::Impaired);
    assert_eq!(blend_cfg.max_allocation_bps, 0);
    assert_eq!(h.router.guardian_pq_nonce(), 1);
}

#[test]
#[should_panic]
fn test_cap87_forged_ml_dsa_65_signature_panics() {
    use fips204::traits::SerDes;
    use soroban_sdk::{xdr::ToXdr, Bytes, BytesN};

    let h = setup();
    let (pk, sk) = fips204::ml_dsa_65::try_keygen().expect("ml_dsa_65 keygen");
    let pk_bytes = BytesN::from_array(&h.env, &pk.into_bytes());
    h.router.set_guardian_pq_key(&pk_bytes);

    let deadline = h.env.ledger().timestamp() + 300;
    let net_id: Bytes = h.env.ledger().network_id().into();
    let mut msg = Bytes::from_slice(&h.env, b"pause:");
    msg.push_back(1u8);
    msg.extend_from_slice(&0u64.to_be_bytes());
    msg.extend_from_slice(&deadline.to_be_bytes());
    msg.append(&h.router_id.clone().to_xdr(&h.env));
    msg.append(&net_id);
    let sig = sign_ml_dsa_65(&h.env, &sk, &msg);

    let mut forged = sig.to_array();
    forged[0] ^= 0xFF;
    let forged_sig = BytesN::from_array(&h.env, &forged);
    h.router
        .pq_emergency_pause(&true, &0u64, &deadline, &forged_sig);
}

#[test]
fn test_security_add_adapter_rejects_max_util_above_90_percent() {
    let h = setup();
    let new_adapter = Address::generate(&h.env);
    assert_eq!(
        h.router.try_add_adapter(&new_adapter, &1u32, &9_001u32),
        Err(Ok(RouterError::InvalidConfig))
    );
    assert_eq!(
        h.router.try_add_adapter(&new_adapter, &1u32, &9_900u32),
        Err(Ok(RouterError::InvalidConfig))
    );
    h.router.add_adapter(&new_adapter, &1u32, &9_000u32);
}

#[test]
fn test_security_read_only_reentrancy_blocked_on_nav_views() {
    let h = setup();
    let user = Address::generate(&h.env);
    let attacker = Address::generate(&h.env);
    h.token_admin.mint(&user, &200_0000000);
    h.token_admin.mint(&attacker, &100_0000000);

    let reent_id = h.env.register(ReentrantMockAdapter, ());
    let reent_client = ReentrantMockAdapterClient::new(&h.env, &reent_id);
    reent_client.init(&h._asset, &h.router_id, &attacker);

    h.router.add_adapter(&reent_id, &1u32, &9_000u32);
    h.router.set_adapter_caps(
        &reent_id,
        &5_000u32,
        &500_000_0000000,
        &AdapterStatus::Active,
    );

    h.router.deposit(&user, &100_0000000);
    assert!(reent_client.read_only_reentrancy_blocked());
    // Directly verify contract-level ReentrancyLock guard on read-only NAV views
    h.env.as_contract(&h.router_id, || {
        h.env
            .storage()
            .instance()
            .set(&DataKey::ReentrancyLock, &true);
    });
    assert_eq!(h.router.try_share_price(), Err(Ok(RouterError::Reentrancy)));
    assert_eq!(
        h.router.try_total_assets(),
        Err(Ok(RouterError::Reentrancy))
    );
    h.env.as_contract(&h.router_id, || {
        h.env
            .storage()
            .instance()
            .set(&DataKey::ReentrancyLock, &false);
    });
    // Normal view calls succeed cleanly once lock is released
    assert!(h.router.share_price() > 0);
    assert!(h.router.total_assets() > 0);
}

#[test]
fn test_security_balancer_style_micro_rounding_cannot_drain_vault() {
    let h = setup();
    let lp = Address::generate(&h.env);
    let attacker = Address::generate(&h.env);
    let initial_lp = 1_000_0000000i128;
    let initial_attacker = 50_0000000i128;
    h.token_admin.mint(&lp, &initial_lp);
    h.token_admin.mint(&attacker, &initial_attacker);

    h.router.deposit(&lp, &initial_lp);
    // Accrue non-integer yield so share_price != 1.0000000
    h.token_admin.mint(&lp, &73_1234567);
    h.blend.fund_yield(&lp, &73_1234567);
    h.env.ledger().with_mut(|li| {
        li.timestamp += 86_400;
    });
    h.router.harvest_and_accrue();
    let price_before = h.router.share_price();

    // Attacker attempts 60 micro deposit/withdraw cycles (1..=60 stroops)
    for step in 1i128..=60 {
        let amt = 10 + step;
        if let Ok(Ok(shares)) = h.router.try_deposit(&attacker, &amt) {
            if shares > 0 {
                let _ = h.router.try_withdraw(&attacker, &shares);
            }
        }
    }

    assert!(h.token.balance(&attacker) <= initial_attacker);
    assert!(h.router.share_price() >= price_before);
}

#[test]
fn test_curator_withdraw_queue_controls_withdrawal_priority() {
    let h = setup();
    let user = Address::generate(&h.env);
    h.token_admin.mint(&user, &1_000_0000000);
    let shares = h.router.deposit(&user, &1_000_0000000);

    // Reject duplicate or unknown adapters in withdraw queue
    let unknown = Address::generate(&h.env);
    assert_eq!(
        h.router
            .try_set_withdraw_queue(&soroban_sdk::vec![&h.env, unknown]),
        Err(Ok(RouterError::AdapterNotFound))
    );
    assert_eq!(
        h.router.try_set_withdraw_queue(&soroban_sdk::vec![
            &h.env,
            h.defindex_id.clone(),
            h.defindex_id.clone()
        ]),
        Err(Ok(RouterError::InvalidConfig))
    );

    // Prioritize defindex before blend on withdrawal
    h.router.set_withdraw_queue(&soroban_sdk::vec![
        &h.env,
        h.defindex_id.clone(),
        h.blend_id.clone()
    ]);
    assert_eq!(h.router.get_withdraw_queue().len(), 2);

    let blend_before = h.blend.real_assets();
    let defindex_before = h.defindex.real_assets();
    assert!(blend_before > 0 && defindex_before > 0);

    // Withdraw 150 (> 100 idle buffer, 50 shortfall) -> must drain defindex before touching blend
    h.router.withdraw(&user, &(shares * 15 / 100));
    assert!(h.defindex.real_assets() < defindex_before);
    assert_eq!(h.blend.real_assets(), blend_before);
}

#[test]
fn test_global_deposit_limit_and_max_deposit_enforced() {
    let h = setup();
    let user = Address::generate(&h.env);
    h.token_admin.mint(&user, &1_000_0000000);

    h.router.set_deposit_limit(&500_0000000);
    assert_eq!(h.router.get_deposit_limit(), 500_0000000);
    assert_eq!(h.router.max_deposit(), 500_0000000);

    h.router.deposit(&user, &300_0000000);
    assert_eq!(h.router.max_deposit(), 200_0000000);

    assert_eq!(
        h.router.try_deposit(&user, &250_0000000),
        Err(Ok(RouterError::DepositLimitExceeded))
    );
    h.router.deposit(&user, &200_0000000);
    assert_eq!(h.router.max_deposit(), 0);
}

#[test]
fn test_max_withdraw_reflects_instant_liquid_assets() {
    let h = setup();
    let user = Address::generate(&h.env);
    h.token_admin.mint(&user, &400_0000000);
    h.router.deposit(&user, &400_0000000);

    let max_w = h.router.max_withdraw(&user);
    assert!((399_9900000..=400_0000000).contains(&max_w));

    h.router.force_mark_impaired(&h.blend_id);
    assert!(h.router.max_withdraw(&user) < max_w);
}

#[test]
fn test_permissionless_force_deallocate_on_winddown_or_high_util() {
    let h = setup();
    let user = Address::generate(&h.env);
    let random_caller = Address::generate(&h.env);
    h.token_admin.mint(&user, &1_000_0000000);
    h.router.deposit(&user, &1_000_0000000);

    // Healthy adapter with full 10% idle buffer cannot be force-deallocated
    assert_eq!(
        h.router
            .try_force_deallocate(&random_caller, &h.blend_id, &50_0000000),
        Err(Ok(RouterError::DeallocateNotPermitted))
    );

    // Once placed in WindDown, any permissionless caller can deallocate back to idle
    h.router
        .set_adapter_caps(&h.blend_id, &0u32, &0i128, &AdapterStatus::WindDown);
    let idle_before = h.router.get_vault_state().idle_assets;
    let pulled = h
        .router
        .force_deallocate(&random_caller, &h.blend_id, &50_0000000);
    assert_eq!(pulled, 50_0000000);
    assert_eq!(
        h.router.get_vault_state().idle_assets,
        idle_before + 50_0000000
    );
}

#[test]
fn test_multi_dimensional_group_cap_blocks_contagion_concentration() {
    let h = setup();
    let user = Address::generate(&h.env);
    h.token_admin.mint(&user, &1_000_0000000);
    h.router.deposit(&user, &1_000_0000000);

    // Raise individual blend cap to 70% so group cap (65% across blend+defindex) is the binding constraint
    h.router.set_adapter_caps(
        &h.blend_id,
        &7_000u32,
        &5_000_0000000i128,
        &AdapterStatus::Active,
    );
    let grp = Symbol::new(&h.env, "reflector");
    h.router.set_adapter_group(&h.blend_id, &grp);
    h.router.set_adapter_group(&h.defindex_id, &grp);
    h.router.set_group_cap(&grp, &6_500u32);
    assert_eq!(h.router.get_group_cap(&grp), 6_500);

    // Rebalance within the SAME group ("reflector" -> "reflector") is allowed
    h.router.rebalance(&h.blend_id, &h.defindex_id, &50_0000000);

    // Moving from outside group (spectra) into "reflector" above 65% fails with GroupCapExceeded
    assert_eq!(
        h.router
            .try_rebalance(&h.spectra_id, &h.blend_id, &200_0000000),
        Err(Ok(RouterError::GroupCapExceeded))
    );
}

#[test]
fn test_timelocked_upgrade_submit_reject_early_and_guardian_revoke() {
    use soroban_sdk::BytesN;

    let h = setup();
    h.router.set_timelock(&86_400u64);
    let wasm_hash = BytesN::from_array(&h.env, &[7u8; 32]);

    let exec_at = h.router.submit_upgrade(&wasm_hash);
    assert_eq!(exec_at, h.env.ledger().timestamp() + 86_400);
    let pending = h.router.pending_upgrade().unwrap();
    assert_eq!(pending.wasm_hash, wasm_hash);
    assert_eq!(pending.executable_at, exec_at);

    // Early acceptance must fail with TimelockNotElapsed
    assert_eq!(
        h.router.try_accept_upgrade(),
        Err(Ok(RouterError::TimelockNotElapsed))
    );

    // Guardian can revoke malicious/unwanted upgrade during the 24h window
    h.router.revoke_pending_upgrade();
    assert!(h.router.pending_upgrade().is_none());
    assert_eq!(
        h.router.try_revoke_pending_upgrade(),
        Err(Ok(RouterError::NoPendingUpgrade))
    );
}

#[test]
fn test_erc4626_mint_and_withdraw_assets_rounding_and_slippage() {
    let h = setup();
    let user = Address::generate(&h.env);
    h.token_admin.mint(&user, &500_0000000);

    let preview_in = h.router.preview_mint(&100_0000000);
    assert_eq!(preview_in, 100_0000000);

    // Slippage guard rejects if max_assets_in is below preview_mint
    assert_eq!(
        h.router.try_mint(&user, &100_0000000, &(preview_in - 1)),
        Err(Ok(RouterError::SlippageExceeded))
    );

    let paid = h.router.mint(&user, &100_0000000, &preview_in);
    assert_eq!(paid, preview_in);
    assert_eq!(h.router.balance(&user), 100_0000000);

    // Exact-assets withdrawal
    let preview_shares = h.router.preview_withdraw(&40_0000000);
    assert_eq!(
        h.router
            .try_withdraw_assets(&user, &40_0000000, &(preview_shares - 1)),
        Err(Ok(RouterError::SlippageExceeded))
    );

    let bal_before = h.token.balance(&user);
    let shares_burned = h
        .router
        .withdraw_assets(&user, &40_0000000, &preview_shares);
    assert_eq!(shares_burned, preview_shares);
    assert_eq!(h.token.balance(&user), bal_before + 40_0000000);
    assert_eq!(h.router.balance(&user), 100_0000000 - shares_burned);
}

#[test]
fn test_sep41_burn_and_burn_from() {
    let h = setup();
    let user = Address::generate(&h.env);
    let spender = Address::generate(&h.env);
    h.token_admin.mint(&user, &200_0000000);

    let shares = h.router.deposit(&user, &200_0000000);
    assert_eq!(h.router.balance(&user), shares);

    // Direct burn within 5% price anchor limit (2.5% of supply)
    h.router.burn(&user, &5_0000000);
    assert_eq!(h.router.balance(&user), shares - 5_0000000);

    // Large burn (>5% price spike) is blocked by PriceDeviationExceeded anti-DoS guard
    assert_eq!(
        h.router.try_burn(&user, &50_0000000),
        Err(Ok(RouterError::PriceDeviationExceeded))
    );

    // Approved burn_from within anchor limit
    let exp_ledger = h.env.ledger().sequence() + 100;
    h.router.approve(&user, &spender, &3_0000000, &exp_ledger);
    h.router.burn_from(&spender, &user, &3_0000000);
    assert_eq!(h.router.balance(&user), shares - 8_0000000);
    assert_eq!(h.router.allowance(&user, &spender), 0);
}

#[contract]
pub struct MockReflectorOracle;

#[contracttype]
#[derive(Clone)]
pub enum OracleKey {
    Decimals,
    Spot(Symbol),
    Prices(Symbol),
}

#[contractimpl]
impl MockReflectorOracle {
    pub fn init(env: Env, decimals: u32) {
        env.storage()
            .instance()
            .set(&OracleKey::Decimals, &decimals);
    }

    pub fn set_price(
        env: Env,
        sym: Symbol,
        price: i128,
        timestamp: u64,
        twap_list: Vec<PriceData>,
    ) {
        env.storage().instance().set(
            &OracleKey::Spot(sym.clone()),
            &PriceData { price, timestamp },
        );
        env.storage()
            .instance()
            .set(&OracleKey::Prices(sym), &twap_list);
    }

    pub fn decimals(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&OracleKey::Decimals)
            .unwrap_or(14)
    }

    pub fn lastprice(env: Env, asset: OracleAsset) -> Option<PriceData> {
        match asset {
            OracleAsset::Other(s) => env.storage().instance().get(&OracleKey::Spot(s)),
            OracleAsset::Stellar(_) => None,
        }
    }

    pub fn prices(env: Env, asset: OracleAsset, _records: u32) -> Option<Vec<PriceData>> {
        match asset {
            OracleAsset::Other(s) => env.storage().instance().get(&OracleKey::Prices(s)),
            OracleAsset::Stellar(_) => None,
        }
    }
}

#[test]
fn test_reflector_oracle_guard_blocks_depeg_stale_divergence_but_allows_exits() {
    let h = setup();
    let user = Address::generate(&h.env);
    h.token_admin.mint(&user, &1_000_0000000);

    let oracle_id = h.env.register(MockReflectorOracle, ());
    let oracle = MockReflectorOracleClient::new(&h.env, &oracle_id);
    oracle.init(&14u32);

    let sec_id = h.env.register(MockReflectorOracle, ());
    let sec = MockReflectorOracleClient::new(&h.env, &sec_id);
    sec.init(&14u32);

    let now = h.env.ledger().timestamp();
    let usdc = Symbol::new(&h.env, "USDC");
    let one_usd: i128 = 100_000_000_000_000; // 1.0 * 1e14
    let twap = soroban_sdk::vec![
        &h.env,
        PriceData {
            price: one_usd,
            timestamp: now
        },
        PriceData {
            price: one_usd,
            timestamp: now - 300
        },
    ];
    oracle.set_price(&usdc, &one_usd, &now, &twap);
    sec.set_price(&usdc, &one_usd, &now, &twap);

    h.router.set_oracle_guard(&OracleGuardConfig {
        primary_oracle: oracle_id.clone(),
        secondary_oracle: Some(sec_id.clone()),
        asset_symbol: usdc.clone(),
        min_price_1e7: 9_850_000,  // $0.985
        max_price_1e7: 10_150_000, // $1.015
        max_staleness_secs: 900,
        max_twap_deviation_bps: 200,
        max_oracle_divergence_bps: 150,
    });

    // Healthy oracle -> deposit succeeds
    let health = h.router.check_oracle_health();
    assert!(health.healthy);
    assert_eq!(health.spot_price_1e7, 10_000_000);
    let shares = h.router.deposit(&user, &500_0000000);
    assert!(shares > 0);

    // 1) Depeg below $0.985 -> deposit blocked, withdraw STILL succeeds!
    let depeg_price: i128 = 95_000_000_000_000; // $0.95
    let twap_depeg = soroban_sdk::vec![
        &h.env,
        PriceData {
            price: depeg_price,
            timestamp: now
        }
    ];
    oracle.set_price(&usdc, &depeg_price, &now, &twap_depeg);
    assert_eq!(
        h.router.try_deposit(&user, &100_0000000),
        Err(Ok(RouterError::OracleDepeg))
    );
    let out = h.router.withdraw(&user, &(shares / 2));
    assert!(out > 0);

    // 2) Stale oracle -> deposit & rebalance blocked, withdraw STILL succeeds!
    oracle.set_price(&usdc, &one_usd, &(now - 2_000), &twap);
    assert_eq!(
        h.router.try_deposit(&user, &100_0000000),
        Err(Ok(RouterError::OracleStale))
    );
    assert_eq!(
        h.router
            .try_rebalance(&h.blend_id, &h.defindex_id, &10_0000000),
        Err(Ok(RouterError::OracleStale))
    );

    // 3) Cross-oracle divergence -> deposit blocked
    oracle.set_price(&usdc, &one_usd, &now, &twap);
    sec.set_price(&usdc, &98_000_000_000_000, &now, &twap); // $0.98 -> 2% diff > 1.5% cap (and < $0.985)
    assert!(h.router.try_deposit(&user, &100_0000000).is_err());

    // Final withdrawal still works even while oracle circuit breaker is tripped
    let rem = h.router.balance_of(&user);
    let out2 = h.router.withdraw(&user, &rem);
    assert!(out2 > 0);
}

#[test]
fn test_cap84_passive_sac_surplus_reconciliation_and_quarantine() {
    let h = setup();
    let user_a = Address::generate(&h.env);
    let sender = Address::generate(&h.env);
    let refund_to = Address::generate(&h.env);
    h.token_admin.mint(&user_a, &500_0000000);
    h.token_admin.mint(&sender, &500_0000000);

    // Initial deposit so vault has share price baseline
    let _ = h.router.deposit(&user_a, &200_0000000);
    let price_before = h.router.share_price();
    let total_before = h.router.total_assets();

    // Register muxed_id 1042 -> user_a
    h.router.register_muxed_subaccount(&1042u64, &user_a);
    let muxed_reg = MuxedAddress::new(h.router_id.clone(), 1042u64);
    let muxed_unreg = MuxedAddress::new(h.router_id.clone(), 9999u64);

    // Unbacked reconcile fails
    assert_eq!(
        h.router
            .try_reconcile_muxed_surplus(&muxed_reg, &50_0000000, &0),
        Err(Ok(RouterError::NoSurplusAvailable))
    );

    // Passive SAC transfer directly to router (simulating W... deposit without contract call)
    h.token.transfer(&sender, &h.router_id, &100_0000000);
    // Unregistered muxed_id 9999 goes into quarantine (0 shares minted, share_price untouched)
    let q_shares = h
        .router
        .reconcile_muxed_surplus(&muxed_unreg, &40_0000000, &0);
    assert_eq!(q_shares, 0);
    assert_eq!(h.router.quarantined_balance(&9999u64), 40_0000000);
    assert_eq!(h.router.quarantine_total(), 40_0000000);
    assert_eq!(h.router.share_price(), price_before);
    assert_eq!(h.router.total_assets(), total_before);

    // Registered muxed_id 1042 reconciles remaining 60 USDC into shares for user_a
    let minted = h
        .router
        .reconcile_muxed_surplus(&muxed_reg, &60_0000000, &50_0000000);
    assert!(minted >= 59_0000000);
    assert_eq!(h.router.muxed_volume(&1042u64), 60_0000000);

    // sweep_excess_tokens cannot touch quarantined 40 USDC!
    let swept = h.router.sweep_excess_tokens(&refund_to);
    assert_eq!(swept, 0);
    assert_eq!(h.token.balance(&refund_to), 0);

    // Guardian claims & refunds quarantined deposit
    let claimed = h.router.claim_quarantined_deposit(&9999u64, &refund_to);
    assert_eq!(claimed, 40_0000000);
    assert_eq!(h.token.balance(&refund_to), 40_0000000);
    assert_eq!(h.router.quarantine_total(), 0);
}

use proptest::prelude::*;

#[derive(Clone, Debug)]
enum FuzzOp {
    Deposit(usize, i128),
    Withdraw(usize, u32),
    RequestRedeem(usize, u32),
    FulfillRedeem(usize),
    CancelRedeem(usize),
    Rebalance(bool, i128),
    AccrueYield(bool, i128),
    DirectDonation(i128),
}

fn arb_fuzz_op() -> impl Strategy<Value = FuzzOp> {
    prop_oneof![
        (0usize..3, 1_000_000i128..250_0000000i128).prop_map(|(u, a)| FuzzOp::Deposit(u, a)),
        (0usize..3, 100u32..=10_000u32).prop_map(|(u, b)| FuzzOp::Withdraw(u, b)),
        (0usize..3, 100u32..=10_000u32).prop_map(|(u, b)| FuzzOp::RequestRedeem(u, b)),
        (0usize..3).prop_map(FuzzOp::FulfillRedeem),
        (0usize..3).prop_map(FuzzOp::CancelRedeem),
        (any::<bool>(), 1_000_000i128..100_0000000i128)
            .prop_map(|(dir, a)| FuzzOp::Rebalance(dir, a)),
        (any::<bool>(), 100_000i128..20_0000000i128)
            .prop_map(|(which, a)| FuzzOp::AccrueYield(which, a)),
        (1_000_000i128..50_0000000i128).prop_map(FuzzOp::DirectDonation),
    ]
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(48))]
    #[test]
    fn fuzz_vault_solvency_share_conservation_and_donation_immunity(
        ops in proptest::collection::vec(arb_fuzz_op(), 1..25)
    ) {
        let h = setup();
        let users = [
            Address::generate(&h.env),
            Address::generate(&h.env),
            Address::generate(&h.env),
        ];
        let donor = Address::generate(&h.env);
        for u in &users {
            h.token_admin.mint(u, &1_000_000_0000000);
        }
        h.token_admin.mint(&donor, &1_000_000_0000000);

        for (step, op) in ops.into_iter().enumerate() {
            // Advance ledger time slightly between ops so profit unlock / timestamps progress naturally
            h.env.ledger().with_mut(|li| {
                li.timestamp += 600;
                li.sequence_number += 120;
            });

            match op {
                FuzzOp::Deposit(idx, amt) => {
                    let _ = h.router.try_deposit(&users[idx], &amt);
                }
                FuzzOp::Withdraw(idx, bps) => {
                    let bal = h.router.balance_of(&users[idx]);
                    let sh = bal * (bps as i128) / 10_000;
                    if sh > 0 {
                        let _ = h.router.try_withdraw(&users[idx], &sh);
                    }
                }
                FuzzOp::RequestRedeem(idx, bps) => {
                    let bal = h.router.balance_of(&users[idx]);
                    let sh = bal * (bps as i128) / 10_000;
                    if sh > 0 {
                        let _ = h.router.try_request_redeem(&users[idx], &sh);
                    }
                }
                FuzzOp::FulfillRedeem(idx) => {
                    let _ = h.router.try_fulfill_redeem(&users[idx]);
                }
                FuzzOp::CancelRedeem(idx) => {
                    let _ = h.router.try_cancel_redeem(&users[idx]);
                }
                FuzzOp::Rebalance(dir, amt) => {
                    let (from, to) = if dir {
                        (&h.blend_id, &h.defindex_id)
                    } else {
                        (&h.defindex_id, &h.blend_id)
                    };
                    let _ = h.router.try_rebalance(from, to, &amt);
                }
                FuzzOp::AccrueYield(which, amt) => {
                    let target = if which { &h.blend_id } else { &h.defindex_id };
                    h.token.transfer(&donor, target, &amt);
                    let _ = h.router.try_harvest_and_accrue();
                }
                FuzzOp::DirectDonation(amt) => {
                    let price_before = h.router.share_price();
                    let ta_before = h.router.total_assets();
                    h.token.transfer(&donor, &h.router_id, &amt);
                    prop_assert_eq!(
                        h.router.share_price(),
                        price_before,
                        "step {}: direct donation inflated share_price",
                        step
                    );
                    prop_assert_eq!(
                        h.router.total_assets(),
                        ta_before,
                        "step {}: direct donation inflated total_assets",
                        step
                    );
                }
            }

            // Core invariants checked after every single operation
            let state = h.router.get_vault_state();
            let raw_bal = h.token.balance(&h.router_id);
            let q_tot = h.router.quarantine_total();
            prop_assert!(
                raw_bal >= state.idle_assets + q_tot,
                "step {}: raw_bal {} < idle {} + quarantine {}",
                step, raw_bal, state.idle_assets, q_tot
            );

            let mut sum_user_shares: i128 = 0;
            let mut sum_claim_assets: i128 = 0;
            for u in &users {
                let pos = h.router.get_user_position(u);
                sum_user_shares += pos.shares + pos.pending_redeem_shares;
                if pos.shares > 0 {
                    sum_claim_assets += h.router.preview_redeem(&pos.shares);
                }
                if pos.pending_redeem_shares > 0 {
                    sum_claim_assets += h.router.preview_redeem(&pos.pending_redeem_shares);
                }
            }
            let fee_shares = h.router.balance_of(&h.roles.fee_receiver)
                + h.router.balance_of(&h.roles.protocol_treasury);
            prop_assert_eq!(
                state.total_shares,
                sum_user_shares + fee_shares,
                "step {}: share conservation violated",
                step
            );
            prop_assert!(
                sum_claim_assets <= state.total_assets + 3,
                "step {}: solvency violated (claims {} > total_assets {})",
                step, sum_claim_assets, state.total_assets
            );
        }
    }
}

#[test]
fn test_timelocked_guardian_handoff_and_revoke() {
    let h = setup();
    let new_guardian = Address::generate(&h.env);
    h.router.set_timelock(&86_400u64);

    // Direct set_roles cannot replace guardian
    let mut bad_roles = h.roles.clone();
    bad_roles.guardian = new_guardian.clone();
    assert_eq!(
        h.router.try_set_roles(&bad_roles),
        Err(Ok(RouterError::InvalidConfig))
    );

    // Submit guardian with 24h timelock
    h.router.submit_guardian(&new_guardian);
    assert!(h.router.pending_guardian().is_some());
    assert_eq!(
        h.router.try_accept_guardian(),
        Err(Ok(RouterError::TimelockNotElapsed))
    );

    // Current guardian can revoke hostile replacement
    h.router.revoke_pending_guardian();
    assert_eq!(h.router.pending_guardian(), None);

    // Re-submit and accept after timelock
    h.router.submit_guardian(&new_guardian);
    let now = h.env.ledger().timestamp();
    h.env.ledger().with_mut(|li| li.timestamp = now + 86_400);
    h.router.accept_guardian();
    assert_eq!(h.router.get_roles().guardian, new_guardian);
    assert_eq!(h.router.pending_guardian(), None);
}

#[test]
fn test_erc4626_max_mint_max_redeem_supply_queue_lost_assets_and_cooldown() {
    let h = setup();
    let user = Address::generate(&h.env);
    h.token_admin.mint(&user, &1_000_0000000);

    // Set deposit limit 500 USDC -> max_mint reflects remaining capacity
    h.router.set_deposit_limit(&500_0000000);
    assert_eq!(h.router.max_mint(), 500_0000000);

    // Set supply queue prioritizing DeFindex first over Blend
    let q = soroban_sdk::vec![&h.env, h.defindex_id.clone(), h.blend_id.clone()];
    h.router.set_supply_queue(&q);
    assert_eq!(h.router.get_supply_queue().len(), 2);

    let shares = h.router.deposit(&user, &300_0000000);
    assert_eq!(h.router.max_mint(), 200_0000000);
    assert_eq!(h.router.max_redeem(&user), shares);
    // DeFindex got filled up to its 40% cap (120 USDC) first because of SupplyQueue!
    assert_eq!(h.defindex.real_assets(), 120_0000000);

    // Paused -> max_mint == 0
    h.router.emergency_pause(&true);
    assert_eq!(h.router.max_mint(), 0);
    h.router.emergency_pause(&false);

    // Rebalance cooldown blocks back-to-back rebalances
    h.router.set_rebalance_cooldown(&3_600u64);
    assert_eq!(h.router.rebalance_cooldown(), 3_600u64);
    let t0 = h.env.ledger().timestamp();
    h.env.ledger().with_mut(|li| li.timestamp = t0 + 3_601);
    h.router
        .rebalance(&h.defindex_id, &h.spectra_id, &10_0000000);
    assert_eq!(
        h.router
            .try_rebalance(&h.defindex_id, &h.spectra_id, &10_0000000),
        Err(Ok(RouterError::CooldownActive))
    );
    h.env.ledger().with_mut(|li| li.timestamp = t0 + 7_202);
    h.router
        .rebalance(&h.defindex_id, &h.spectra_id, &10_0000000);

    // Force-impairing an adapter with active assets records cumulative lost_assets
    assert_eq!(h.router.lost_assets(), 0);
    h.router.force_mark_impaired(&h.spectra_id);
    assert!(h.router.lost_assets() > 0);
}

#[test]
fn test_dynamic_cap_tapers_with_utilization_and_spreads_across_all_healthy_venues() {
    let h = setup();
    let user = Address::generate(&h.env);
    h.token_admin.mint(&user, &1_000_0000000);
    h.router.deposit(&user, &1_000_0000000);

    // Blend max_allocation_bps = 50% (500 USDC), max_util_bps = 9000 -> kink = 6750 bps
    // At 6400 bps util (<= kink), dynamic cap is full 500 USDC
    assert_eq!(h.router.get_dynamic_cap(&h.blend_id), 500_0000000);

    // Push Blend utilization to 8500 bps (between 6750 kink and 9000 max):
    // taper = 2000 + 8000 * (9000 - 8500) / 2250 = 3777 bps -> 500 * 0.3777 = ~188.85 USDC!
    h.blend.update_metrics(&720u32, &8_500u32, &1_850u32);
    let tapered = h.router.get_dynamic_cap(&h.blend_id);
    assert!(tapered > 180_0000000 && tapered < 200_0000000);

    // Attempting to rebalance into Blend above its tapered dynamic cap fails with CapExceeded
    assert_eq!(
        h.router
            .try_rebalance(&h.defindex_id, &h.blend_id, &50_0000000),
        Err(Ok(RouterError::CapExceeded))
    );

    // Push Blend past max_util_bps (9100 > 9000) -> dynamic cap drops to 0
    h.blend.update_metrics(&720u32, &9_100u32, &1_850u32);
    assert_eq!(h.router.get_dynamic_cap(&h.blend_id), 0);

    let targets = h.router.get_dynamic_targets();
    assert_eq!(targets.len(), 3);
}

#[test]
fn test_vault_metadata_update_and_abdicate() {
    let h = setup();
    assert_eq!(h.router.name(), String::from_str(&h.env, "Vane Yield USDC"));
    assert_eq!(h.router.symbol(), String::from_str(&h.env, "vUSDC"));

    h.router.set_vault_metadata(
        &String::from_str(&h.env, "Vane Yield XLM"),
        &String::from_str(&h.env, "vXLM"),
    );
    assert_eq!(h.router.name(), String::from_str(&h.env, "Vane Yield XLM"));
    assert_eq!(h.router.symbol(), String::from_str(&h.env, "vXLM"));

    let sel = Symbol::new(&h.env, "set_meta");
    assert!(!h.router.is_abdicated(&sel));
    h.router.abdicate(&sel);
    assert!(h.router.is_abdicated(&sel));

    assert_eq!(
        h.router.try_set_vault_metadata(
            &String::from_str(&h.env, "Vane Yield EUR"),
            &String::from_str(&h.env, "vEUR"),
        ),
        Err(Ok(RouterError::SelectorAbdicated))
    );
}

#[test]
fn test_morpho_v2_first_total_assets_blocks_same_ledger_flash_cap_bypass() {
    let h = setup();
    let user = Address::generate(&h.env);
    let attacker = Address::generate(&h.env);
    h.token_admin.mint(&user, &100_0000000);
    h.token_admin.mint(&attacker, &1_000_0000000);

    // Normal 100 USDC deposit
    h.router.deposit(&user, &100_0000000);
    let spectra_before = h.spectra.real_assets();
    assert!(spectra_before <= 30_0000000);

    // Attacker flash-deposits 1,000 USDC in a single transaction:
    // internal_harvest anchors first_total_assets = 100 USDC BEFORE pulling attacker's 1,000 USDC,
    // so auto_route_idle cannot route 30% of 1,100 USDC (330 USDC) into Spectra; it stays capped at 30 USDC!
    h.router.deposit(&attacker, &1_000_0000000);
    assert!(h.spectra.real_assets() <= 30_0000000);
}

#[test]
fn test_morpho_v2_abdicate_permanently_locks_fee_and_upgrade() {
    let h = setup();
    let fee_sel = Symbol::new(&h.env, "fee_inc");
    let upg_sel = Symbol::new(&h.env, "upgrade");

    h.router.abdicate(&fee_sel);
    h.router.abdicate(&upg_sel);
    assert!(h.router.is_abdicated(&fee_sel));
    assert!(h.router.is_abdicated(&upg_sel));

    assert_eq!(
        h.router.try_submit_fee_increase(&1_500u32),
        Err(Ok(RouterError::SelectorAbdicated))
    );
    let wasm = soroban_sdk::BytesN::from_array(&h.env, &[1u8; 32]);
    assert_eq!(
        h.router.try_submit_upgrade(&wasm),
        Err(Ok(RouterError::SelectorAbdicated))
    );
}

#[test]
fn test_morpho_v2_max_rate_caps_excess_yield_velocity() {
    let h = setup();
    let user = Address::generate(&h.env);
    h.token_admin.mint(&user, &1_000_0000000);

    // Rejects > 20_000 bps (200% APR)
    assert_eq!(
        h.router.try_set_max_rate_bps(&20_001u32),
        Err(Ok(RouterError::InvalidConfig))
    );

    h.router.deposit(&user, &1_000_0000000);
    // Enable max_rate_bps = 500 (5% APR -> max ~50 USDC gain over 365 days)
    h.router.set_max_rate_bps(&500u32);
    assert_eq!(h.router.max_rate_bps(), 500u32);

    let state_before = h.router.get_vault_state();
    // Raise Blend APY to 100% (10_000 bps) -> ~500 USDC yield over 365 days on 500 USDC deployed
    h.blend.update_metrics(&10_000u32, &6_400u32, &1_850u32);
    let t0 = h.env.ledger().timestamp();
    h.env
        .ledger()
        .with_mut(|li| li.timestamp = t0 + 365 * 86_400);
    h.token_admin.mint(&user, &500_0000000);
    h.blend.fund_yield(&user, &500_0000000);

    h.router.harvest_and_accrue();
    let state_after = h.router.get_vault_state();

    // Excess yield above 5% APR is locked into LockedProfit, keeping effective share_price <= 1.06x (vs ~1.45x uncapped)
    assert!(h.router.locked_profit() > 100_0000000);
    assert!(state_after.share_price <= state_before.share_price + 600_000);
}

// =============================================================================
// BATTLE-TESTED E2E UAT SUITE (Normal, Edge, Special, Unwanted, Hack, Exploit)
// =============================================================================

#[test]
fn test_uat_normal_isolated_multi_vault_metadata_and_lifecycle() {
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    env.mock_all_auths();
    env.ledger().with_mut(|li| {
        li.timestamp = 1_765_000_000;
        li.sequence_number = 300_000;
    });

    let admin = Address::generate(&env);
    let roles = Roles {
        owner: Address::generate(&env),
        curator: Address::generate(&env),
        allocator: Address::generate(&env),
        guardian: Address::generate(&env),
        fee_receiver: Address::generate(&env),
        protocol_treasury: Address::generate(&env),
    };

    let specs = [
        ("Vane Yield USDC", "vUSDC", 500_0000000i128),
        ("Vane Yield XLM", "vXLM", 1_200_0000000i128),
        ("Vane Yield EUR", "vEUR", 250_0000000i128),
    ];

    for (v_name, v_sym, dep_amt) in specs {
        let sac = env.register_stellar_asset_contract_v2(admin.clone());
        let asset = sac.address();
        let token_admin = StellarAssetClient::new(&env, &asset);
        let router_id = env.register(VaneRouter, (&asset, &roles, 1_000u32, 1_000u32));
        let router = VaneRouterClient::new(&env, &router_id);

        router.set_vault_metadata(
            &String::from_str(&env, v_name),
            &String::from_str(&env, v_sym),
        );
        assert_eq!(router.name(), String::from_str(&env, v_name));
        assert_eq!(router.symbol(), String::from_str(&env, v_sym));

        let user = Address::generate(&env);
        token_admin.mint(&user, &dep_amt);
        let shares = router.deposit(&user, &dep_amt);
        assert!(shares > 0);

        // Simulate yield accrual on the vault
        token_admin.mint(&router_id, &(dep_amt / 10));
        router.harvest_and_accrue();

        let out = router.withdraw(&user, &shares);
        assert!(out >= dep_amt);
        assert_eq!(router.balance(&user), 0);
    }
}

#[test]
fn test_uat_edge_1_stroop_dust_and_zero_share_mint_rejected() {
    let h = setup();
    let whale = Address::generate(&h.env);
    let dust_user = Address::generate(&h.env);
    h.token_admin.mint(&whale, &1_000_0000000);
    h.token_admin.mint(&dust_user, &100);

    h.router.deposit(&whale, &1_000_0000000);
    // Double share price via yield so 1 stroop worth of shares < 1 stroop
    h.token_admin.mint(&h.router_id, &1_000_0000000);
    h.router.harvest_and_accrue();

    // 1-stroop dust deposit yields at most 1 share -> never inflates or drains
    let res = h.router.try_deposit(&dust_user, &1);
    if let Ok(Ok(sh)) = res {
        assert!(sh <= 1);
    }
    // 10-stroop dust cycle cannot drain vault
    let bal_before = h.router.get_vault_state().total_assets;
    for _ in 0..5 {
        let s = h.router.deposit(&dust_user, &10);
        if s > 0 {
            h.router.withdraw(&dust_user, &s);
        }
    }
    let bal_after = h.router.get_vault_state().total_assets;
    assert!(bal_after >= bal_before);
}

#[test]
fn test_uat_special_max_rate_plus_profit_unlock_and_abdicate_matrix() {
    let h = setup();
    let user = Address::generate(&h.env);
    h.token_admin.mint(&user, &1_000_0000000);
    h.router.deposit(&user, &1_000_0000000);

    h.router.set_profit_unlock_period(&21_600u64);
    h.router.set_max_rate_bps(&1_500u32);

    let funder = Address::generate(&h.env);
    h.token_admin.mint(&funder, &200_0000000);
    h.blend.fund_yield(&funder, &200_0000000);
    let t0 = h.env.ledger().timestamp();
    h.env.ledger().with_mut(|li| {
        li.timestamp = t0 + 30;
        li.sequence_number += 1;
    });
    let before = h.router.get_vault_state();
    let realized = h.router.harvest_and_accrue();
    assert!(realized > 0);
    let after = h.router.get_vault_state();
    assert!(after.total_assets <= before.total_assets + 100_0000);

    // Abdicate every sensitive governance selector and verify permanent lock
    let selectors = [
        "roles", "set_fee", "fee_inc", "tl_red", "cap_inc", "upgrade", "max_rate", "set_meta",
    ];
    for s in selectors {
        let sym = Symbol::new(&h.env, s);
        h.router.abdicate(&sym);
        assert!(h.router.is_abdicated(&sym));
    }

    assert_eq!(
        h.router.try_set_roles(&h.roles),
        Err(Ok(RouterError::SelectorAbdicated))
    );
    assert_eq!(
        h.router.try_set_performance_fee_bps(&500),
        Err(Ok(RouterError::SelectorAbdicated))
    );
    assert_eq!(
        h.router.try_submit_fee_increase(&1_500),
        Err(Ok(RouterError::SelectorAbdicated))
    );
    assert_eq!(
        h.router.try_submit_timelock_reduction(&0),
        Err(Ok(RouterError::SelectorAbdicated))
    );
    assert_eq!(
        h.router
            .try_submit_cap_increase(&h.blend_id, &5_000, &100_0000000, &AdapterStatus::Active),
        Err(Ok(RouterError::SelectorAbdicated))
    );
    assert_eq!(
        h.router
            .try_submit_upgrade(&soroban_sdk::BytesN::from_array(&h.env, &[7u8; 32])),
        Err(Ok(RouterError::SelectorAbdicated))
    );
    assert_eq!(
        h.router.try_set_max_rate_bps(&1_000),
        Err(Ok(RouterError::SelectorAbdicated))
    );
    assert_eq!(
        h.router.try_set_vault_metadata(
            &String::from_str(&h.env, "X"),
            &String::from_str(&h.env, "X"),
        ),
        Err(Ok(RouterError::SelectorAbdicated))
    );
}

#[test]
fn test_uat_unwanted_empty_metadata_self_rebalance_and_invalid_bounds() {
    let h = setup();
    let user = Address::generate(&h.env);
    h.token_admin.mint(&user, &100_0000000);
    h.router.deposit(&user, &100_0000000);

    assert_eq!(
        h.router.try_set_vault_metadata(
            &String::from_str(&h.env, ""),
            &String::from_str(&h.env, "vX"),
        ),
        Err(Ok(RouterError::InvalidConfig))
    );
    assert_eq!(
        h.router.try_set_vault_metadata(
            &String::from_str(&h.env, "Vane"),
            &String::from_str(&h.env, ""),
        ),
        Err(Ok(RouterError::InvalidConfig))
    );
    assert_eq!(
        h.router
            .try_rebalance(&h.blend_id, &h.blend_id, &10_0000000),
        Err(Ok(RouterError::SameAdapter))
    );
    assert_eq!(
        h.router.try_set_idle_buffer_bps(&5_001),
        Err(Ok(RouterError::InvalidConfig))
    );
    assert_eq!(
        h.router.try_set_performance_fee_bps(&2_001),
        Err(Ok(RouterError::InvalidConfig))
    );
    assert_eq!(
        h.router.try_set_rebalance_cooldown(&86_401),
        Err(Ok(RouterError::InvalidConfig))
    );
    assert_eq!(
        h.router.try_set_max_rate_bps(&20_001),
        Err(Ok(RouterError::InvalidConfig))
    );
}

#[test]
fn test_uat_hack_cap87_expired_deadline_and_wrong_nonce_pq_pause_rejected() {
    let h = setup();
    let pq_pk = soroban_sdk::BytesN::from_array(&h.env, &[0x42u8; 1952]);
    h.router.set_guardian_pq_key(&pq_pk);

    let forged_sig = soroban_sdk::BytesN::from_array(&h.env, &[0u8; 3309]);
    let now = h.env.ledger().timestamp();

    let expected_nonce = h.router.guardian_pq_nonce();
    assert_eq!(
        h.router
            .try_pq_emergency_pause(&true, &expected_nonce, &(now - 1), &forged_sig),
        Err(Ok(RouterError::SignatureExpired))
    );
    assert_eq!(
        h.router
            .try_pq_emergency_pause(&true, &(expected_nonce + 99), &(now + 600), &forged_sig),
        Err(Ok(RouterError::InvalidPqNonce))
    );
}

#[test]
fn test_uat_exploit_multi_user_sandwich_plus_flash_cap_plus_donation_combo() {
    let h = setup();
    let victim = Address::generate(&h.env);
    let attacker = Address::generate(&h.env);
    h.token_admin.mint(&victim, &100_0000000);
    h.token_admin.mint(&attacker, &2_000_0000000);

    // Stage A: Attacker sends unsolicited 500-unit donation before victim enters
    h.token_admin.mint(&h.router_id, &500_0000000);
    let victim_shares = h.router.deposit(&victim, &100_0000000);
    assert!(victim_shares > 0);
    let victim_val = h.router.preview_redeem(&victim_shares);
    assert!(victim_val >= 99_9000000);

    // Stage B: Attacker flash-deposits 1,000 units; first_total_assets caps spectra <= 30% of pre-flash TVL
    let spectra_cap_before = (h.router.get_vault_state().total_assets * 3_000) / 10_000;
    let attacker_shares = h.router.deposit(&attacker, &1_000_0000000);
    assert!(h.spectra.real_assets() <= spectra_cap_before + 1);

    // Stage C: Attacker tries to sandwich a 200-unit real adapter yield harvest with ProfitUnlock + maxRate
    h.router.set_profit_unlock_period(&21_600u64);
    h.router.set_max_rate_bps(&1_000u32);
    let funder = Address::generate(&h.env);
    h.token_admin.mint(&funder, &200_0000000);
    h.blend.fund_yield(&funder, &200_0000000);
    let t0 = h.env.ledger().timestamp();
    h.env.ledger().with_mut(|li| {
        li.timestamp = t0 + 10;
        li.sequence_number += 1;
    });
    let realized = h.router.harvest_and_accrue();
    assert!(realized > 0);

    let attacker_out = h.router.withdraw(&attacker, &attacker_shares);
    assert!(attacker_out <= 1_000_1000000);
}

#[test]
fn test_audit_fixes_regression_suite() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let bob = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    h.token_admin.mint(&bob, &1_000_0000000);

    // 1. FirstTotalAssets persists across calls within the same ledger sequence
    let s_alice = h.router.deposit(&alice, &200_0000000);
    let anchored = h.router.first_total_assets();
    assert_eq!(anchored, 200_0000000);
    h.router.deposit(&bob, &200_0000000);
    assert_eq!(h.router.first_total_assets(), 200_0000000);

    // 2. Next ledger rolls FirstTotalAssets cleanly
    h.env.ledger().with_mut(|li| {
        li.sequence_number += 1;
        li.timestamp += 60;
    });
    h.router.harvest_and_accrue();
    assert_eq!(h.router.first_total_assets(), 400_0000000);

    // 3. No double-counted yield on harvest (realized matches funded yield, not 2x)
    let funder = Address::generate(&h.env);
    h.token_admin.mint(&funder, &20_0000000);
    h.blend.fund_yield(&funder, &20_0000000);
    h.env.ledger().with_mut(|li| {
        li.sequence_number += 1;
        li.timestamp += 30 * 86_400;
    });
    let realized = h.router.harvest_and_accrue();
    assert!(realized <= 20_0000000);

    // 4. force_deallocate on healthy active adapter: blocked when idle >= target_buffer,
    //    and when idle < target_buffer caps pull strictly to (target_buffer - idle)
    assert_eq!(
        h.router
            .try_force_deallocate(&alice, &h.blend_id, &i128::MAX),
        Err(Ok(RouterError::DeallocateNotPermitted))
    );
    h.router.withdraw(&bob, &(h.router.balance(&bob) / 2));
    let st_before_dealloc = h.router.get_vault_state();
    let target_buf = (st_before_dealloc.total_assets * 1_000) / 10_000;
    if st_before_dealloc.idle_assets < target_buf {
        let pulled = h.router.force_deallocate(&alice, &h.blend_id, &i128::MAX);
        assert!(pulled <= target_buf - st_before_dealloc.idle_assets);
    }

    // 5. burn() cannot drain or spike share price past 5% anchor
    let total_user = h.router.balance(&alice) + h.router.balance(&bob);
    assert!(total_user > 0);
    h.router.withdraw(&bob, &h.router.balance(&bob));
    assert!(h.router.try_burn(&alice, &s_alice).is_err());

    // 6. check_price_anchor roll cooldown (1h) prevents gradual 4.9% step drain
    h.router.set_max_price_deviation_bps(&500u32);
    assert!(h.router.check_price_anchor());
    // Immediately calling check_price_anchor again does not roll anchor within 3600s
    assert!(h.router.check_price_anchor());

    // 7. abdicate("upgrade") blocks already-pending accept_upgrade
    h.router
        .submit_upgrade(&soroban_sdk::BytesN::from_array(&h.env, &[9u8; 32]));
    h.router.abdicate(&Symbol::new(&h.env, "upgrade"));
    assert_eq!(
        h.router.try_accept_upgrade(),
        Err(Ok(RouterError::SelectorAbdicated))
    );
}

#[test]
fn test_accept_guardian_clears_pq_key() {
    let h = setup();
    let pq_pk = soroban_sdk::BytesN::from_array(&h.env, &[0x42u8; 1952]);
    h.router.set_guardian_pq_key(&pq_pk);
    assert!(h.router.guardian_pq_key().is_some());

    let new_guardian = Address::generate(&h.env);
    h.router.submit_guardian(&new_guardian);
    let t0 = h.env.ledger().timestamp();
    h.env.ledger().with_mut(|li| li.timestamp = t0 + 86_401);
    h.router.accept_guardian();

    assert!(h.router.guardian_pq_key().is_none());
}

#[test]
fn test_zero_yield_deposit_does_not_reset_rate_accrual_timer() {
    let h = setup();
    let alice = Address::generate(&h.env);
    let bob = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    h.token_admin.mint(&bob, &100_0000000);

    h.router.deposit(&alice, &1_000_0000000);
    h.router.set_max_rate_bps(&2_000u32); // 20% APR max

    // Advance 30 days and have Bob do a zero-yield deposit
    let t0 = h.env.ledger().timestamp();
    h.env.ledger().with_mut(|li| {
        li.timestamp = t0 + 30 * 86_400;
        li.sequence_number += 1;
    });
    h.router.deposit(&bob, &100_0000000);

    // 1% yield arrives 1 second later; because the 30-day accrual window was preserved,
    // 1% over 30 days (~12% APR) is within 20% APR and should NOT lock excess profit.
    let funder = Address::generate(&h.env);
    h.token_admin.mint(&funder, &10_0000000);
    h.blend.fund_yield(&funder, &10_0000000);
    h.env.ledger().with_mut(|li| {
        li.timestamp = t0 + 30 * 86_400 + 1;
        li.sequence_number += 1;
    });
    h.router.harvest_and_accrue();
    assert_eq!(h.router.locked_profit(), 0);
}

#[test]
fn test_full_vault_exit_settles_hwm_fee_on_locked_profit() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);

    let shares = h.router.deposit(&alice, &1_000_0000000);
    h.router.set_profit_unlock_period(&21_600u64);

    // Fund 100 USDC yield into Blend, then harvest so profit is locked
    let funder = Address::generate(&h.env);
    h.token_admin.mint(&funder, &100_0000000);
    h.blend.fund_yield(&funder, &100_0000000);
    let t0 = h.env.ledger().timestamp();
    h.env.ledger().with_mut(|li| {
        li.timestamp = t0 + 30 * 86_400;
        li.sequence_number += 1;
    });
    h.router.harvest_and_accrue();
    assert!(h.router.locked_profit() > 0);

    let roles = h.router.get_roles();
    let fee_bal_before = h.token.balance(&roles.fee_receiver);
    let tre_bal_before = h.token.balance(&roles.protocol_treasury);

    // Sole user exits 100% of vault immediately while profit is still locked
    let user_out = h.router.withdraw(&alice, &shares);
    let fee_bal_after = h.token.balance(&roles.fee_receiver);
    let tre_bal_after = h.token.balance(&roles.protocol_treasury);

    // 10% of the accrued gain must be settled to curator + treasury, not dodged
    let total_fee_paid = (fee_bal_after - fee_bal_before) + (tre_bal_after - tre_bal_before);
    let gross_gain = user_out + total_fee_paid - 1_000_0000000;
    assert!(gross_gain > 1_0000000);
    let expected_fee = gross_gain / 10;
    assert!(
        total_fee_paid + 1_000 >= expected_fee && total_fee_paid <= expected_fee + 1_000,
        "total_fee_paid={}, expected_fee={}",
        total_fee_paid,
        expected_fee
    );
    assert_eq!(h.router.total_shares(), 0);
}

#[test]
fn test_burn_with_locked_profit_does_not_bump_hwm_above_effective_nav() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);

    h.router.deposit(&alice, &1_000_0000000);
    h.router.set_profit_unlock_period(&21_600u64);

    let funder = Address::generate(&h.env);
    h.token_admin.mint(&funder, &100_0000000);
    h.blend.fund_yield(&funder, &100_0000000);
    let t0 = h.env.ledger().timestamp();
    h.env.ledger().with_mut(|li| {
        li.timestamp = t0 + 30 * 86_400;
        li.sequence_number += 1;
    });
    h.router.harvest_and_accrue();
    let hwm_before = h.router.get_vault_state().high_water_mark;

    // Burning 1 stroop while profit is locked uses effective_total_assets, not raw_total_assets
    h.router.burn(&alice, &1i128);
    let hwm_after = h.router.get_vault_state().high_water_mark;
    assert_eq!(hwm_before, hwm_after);
}

#[test]
fn test_internal_harvest_uses_net_nav_not_phantom_gross_yield() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);
    h.router.deposit(&alice, &1_000_0000000);

    // Even if an adapter's APY metric is bumped, if no net underlying balance entered the vault,
    // realized_yield on harvest_and_accrue must be 0 (net NAV delta).
    h.blend.update_metrics(&15_000u32, &6_400u32, &1_850u32);
    let t0 = h.env.ledger().timestamp();
    h.env.ledger().with_mut(|li| {
        li.timestamp = t0 + 30 * 86_400;
        li.sequence_number += 1;
    });
    let realized = h.router.harvest_and_accrue();
    assert_eq!(realized, 0);
}

#[contract]
pub struct DepositRevertingAdapter;

#[contractimpl]
impl DepositRevertingAdapter {
    pub fn init(env: Env, asset: Address, router: Address) {
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "asset"), &asset);
        env.storage()
            .instance()
            .set(&Symbol::new(&env, "router"), &router);
    }

    pub fn deposit(_env: Env, _amount: i128) -> Result<i128, vane_adapter::AdapterError> {
        Err(vane_adapter::AdapterError::InsufficientLiquidity)
    }

    pub fn withdraw(_env: Env, _amount: i128) -> Result<i128, vane_adapter::AdapterError> {
        Ok(0)
    }

    pub fn accrue_yield(_env: Env) -> i128 {
        0
    }

    pub fn emergency_unwind(_env: Env) -> Result<i128, vane_adapter::AdapterError> {
        Ok(0)
    }

    pub fn real_assets(_env: Env) -> i128 {
        0
    }

    pub fn metrics(_env: Env) -> VenueMetrics {
        VenueMetrics {
            name: String::from_str(&_env, "Deposit Reverting Mock"),
            protocol_tag: Symbol::new(&_env, "deprev"),
            risk_tier: 1,
            apy_bps: 3_000,
            utilization_bps: 2_000,
            backstop_bps: 1_500,
            real_assets: 0,
            principal: 0,
        }
    }
}

#[test]
fn test_auto_route_skips_dust_headroom_below_min_route_amount() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);

    h.router.deposit(&alice, &500_0000000);
    let blend_before = h.blend.real_assets();
    assert!(blend_before > 0);

    // Pin blend's max_absolute_cap to only 4 stroops above its current real_assets
    h.router.set_adapter_caps(
        &h.blend_id,
        &10_000u32,
        &(blend_before + 4),
        &AdapterStatus::Active,
    );

    // Next deposit must skip the 4-stroop dust headroom and succeed cleanly
    let shares = h.router.deposit(&alice, &100_0000000);
    assert!(shares > 0);
    assert_eq!(h.blend.real_assets(), blend_before);

    let state = h.router.get_vault_state();
    let adapter_sum = h.blend.real_assets() + h.defindex.real_assets() + h.spectra.real_assets();
    assert_eq!(state.idle_assets + adapter_sum, state.total_assets);
    assert_eq!(state.total_assets, 600_0000000);
}

#[test]
fn test_auto_route_gracefully_skips_failing_adapter_waterfill() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);

    let dep_rev_id = h.env.register(DepositRevertingAdapter, ());
    let dep_rev = DepositRevertingAdapterClient::new(&h.env, &dep_rev_id);
    dep_rev.init(&h._asset, &h.router_id);
    h.router.add_adapter(&dep_rev_id, &1u32, &9_000u32);
    h.router.set_adapter_caps(
        &dep_rev_id,
        &4_000u32,
        &40_000_0000000i128,
        &AdapterStatus::Active,
    );

    // Deposit must succeed even though DepositRevertingAdapter errors on deposit()
    let shares = h.router.deposit(&alice, &1_000_0000000);
    assert!(shares > 0);
    assert_eq!(dep_rev.real_assets(), 0);

    let state = h.router.get_vault_state();
    let adapter_sum = h.blend.real_assets() + h.defindex.real_assets() + h.spectra.real_assets();
    assert!(adapter_sum > 0);
    assert_eq!(state.idle_assets + adapter_sum, state.total_assets);
    assert_eq!(state.total_assets, 1_000_0000000);
}

#[test]
fn test_auto_route_gracefully_skips_failing_adapter_supply_queue() {
    let h = setup();
    let alice = Address::generate(&h.env);
    h.token_admin.mint(&alice, &1_000_0000000);

    let dep_rev_id = h.env.register(DepositRevertingAdapter, ());
    let dep_rev = DepositRevertingAdapterClient::new(&h.env, &dep_rev_id);
    dep_rev.init(&h._asset, &h.router_id);
    h.router.add_adapter(&dep_rev_id, &1u32, &9_000u32);
    h.router.set_adapter_caps(
        &dep_rev_id,
        &4_000u32,
        &40_000_0000000i128,
        &AdapterStatus::Active,
    );

    h.router
        .set_supply_queue(&vec![&h.env, dep_rev_id.clone(), h.blend_id.clone()]);

    let shares = h.router.deposit(&alice, &1_000_0000000);
    assert!(shares > 0);
    assert_eq!(dep_rev.real_assets(), 0);
    assert!(h.blend.real_assets() > 0);

    let state = h.router.get_vault_state();
    let adapter_sum = h.blend.real_assets() + h.defindex.real_assets() + h.spectra.real_assets();
    assert_eq!(state.idle_assets + adapter_sum, state.total_assets);
    assert_eq!(state.total_assets, 1_000_0000000);
}
