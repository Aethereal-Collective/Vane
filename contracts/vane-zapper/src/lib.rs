#![no_std]
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, token, vec,
    Address, Env, IntoVal, Symbol,
};

#[contractclient(name = "SoroswapPairClient")]
pub trait SoroswapPairInterface {
    fn token_0(env: Env) -> Address;
    fn token_1(env: Env) -> Address;
    fn get_reserves(env: Env) -> (i128, i128);
    fn swap(env: Env, amount_0_out: i128, amount_1_out: i128, to: Address);
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VaultState {
    pub asset: Address,
    pub paused: bool,
    pub total_assets: i128,
    pub idle_assets: i128,
    pub total_shares: i128,
    pub share_price: i128,
    pub high_water_mark: i128,
    pub performance_fee_bps: u32,
    pub idle_buffer_bps: u32,
    pub adapter_count: u32,
    pub total_fees_minted: i128,
    pub last_rebalance_ts: u64,
}

#[contractclient(name = "VaneVaultClient")]
pub trait VaneVaultInterface {
    fn get_vault_state(env: Env) -> VaultState;
    fn preview_deposit(env: Env, assets: i128) -> i128;
    fn deposit(env: Env, user: Address, amount: i128) -> i128;
    fn transfer(env: Env, from: Address, to: Address, amount: i128);
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum ZapperError {
    InvalidAmount = 1,
    SameToken = 2,
    PairMismatch = 3,
    InsufficientLiquidity = 4,
    SlippageExceeded = 5,
    Overflow = 6,
    ZeroShares = 7,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ZapQuote {
    pub amount_out: i128,
    pub estimated_shares: i128,
    pub target_asset: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ZapRouteQuote {
    pub amount_out: i128,
    pub estimated_shares: i128,
    pub price_impact_bps: u32,
    pub target_asset: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BestRouteComparison {
    pub best_kind: u32,
    pub best_direct_bps: u32,
    pub best_amount_out: i128,
    pub best_estimated_shares: i128,
    pub best_price_impact_bps: u32,
    pub direct_amount_out: i128,
    pub direct_estimated_shares: i128,
    pub direct_price_impact_bps: u32,
    pub multi_hop_amount_out: i128,
    pub multi_hop_estimated_shares: i128,
    pub multi_hop_price_impact_bps: u32,
    pub split_amount_out: i128,
    pub split_estimated_shares: i128,
    pub split_direct_bps: u32,
    pub split_price_impact_bps: u32,
    pub target_asset: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ZapDeposited {
    #[topic]
    pub user: Address,
    #[topic]
    pub target_vault: Address,
    pub token_in: Address,
    pub amount_in: i128,
    pub amount_swapped: i128,
    pub shares_out: i128,
}

#[contract]
pub struct VaneZapper;

impl VaneZapper {
    fn compute_amount_out(
        amount_in: i128,
        reserve_in: i128,
        reserve_out: i128,
    ) -> Result<i128, ZapperError> {
        if amount_in <= 0 {
            return Err(ZapperError::InvalidAmount);
        }
        if reserve_in <= 0 || reserve_out <= 0 {
            return Err(ZapperError::InsufficientLiquidity);
        }
        let fee = amount_in
            .checked_mul(3)
            .ok_or(ZapperError::Overflow)?
            .checked_add(999)
            .ok_or(ZapperError::Overflow)?
            / 1_000;
        let net_in = amount_in.checked_sub(fee).ok_or(ZapperError::Overflow)?;
        if net_in <= 0 {
            return Err(ZapperError::InsufficientLiquidity);
        }
        let numerator = net_in
            .checked_mul(reserve_out)
            .ok_or(ZapperError::Overflow)?;
        let denominator = reserve_in
            .checked_add(net_in)
            .ok_or(ZapperError::Overflow)?;
        if denominator <= 0 {
            return Err(ZapperError::InsufficientLiquidity);
        }
        Ok(numerator / denominator)
    }

    fn resolve_pair<'a>(
        env: &'a Env,
        pair: &Address,
        token_in: &Address,
        target_asset: &Address,
    ) -> Result<(SoroswapPairClient<'a>, bool, i128, i128), ZapperError> {
        if token_in == target_asset {
            return Err(ZapperError::SameToken);
        }
        let client = SoroswapPairClient::new(env, pair);
        let t0 = client.token_0();
        let t1 = client.token_1();
        let (r0, r1) = client.get_reserves();
        if &t0 == token_in && &t1 == target_asset {
            Ok((client, true, r0, r1))
        } else if &t1 == token_in && &t0 == target_asset {
            Ok((client, false, r1, r0))
        } else {
            Err(ZapperError::PairMismatch)
        }
    }

    fn compute_price_impact_bps(spot_out: i128, actual_out: i128) -> u32 {
        if spot_out <= 0 || actual_out >= spot_out {
            return 0;
        }
        let diff = spot_out.saturating_sub(actual_out);
        let bps = diff.saturating_mul(10_000) / spot_out;
        bps.clamp(0, 10_000) as u32
    }

    fn compute_spot_out_single(
        amount_in: i128,
        r_in: i128,
        r_out: i128,
    ) -> Result<i128, ZapperError> {
        if amount_in <= 0 {
            return Err(ZapperError::InvalidAmount);
        }
        if r_in <= 0 || r_out <= 0 {
            return Err(ZapperError::InsufficientLiquidity);
        }
        Ok(amount_in.checked_mul(r_out).ok_or(ZapperError::Overflow)? / r_in)
    }

    fn compute_spot_out_two_hop(
        amount_in: i128,
        r1_in: i128,
        r1_out: i128,
        r2_in: i128,
        r2_out: i128,
    ) -> Result<i128, ZapperError> {
        if amount_in <= 0 {
            return Err(ZapperError::InvalidAmount);
        }
        if r1_in <= 0 || r1_out <= 0 || r2_in <= 0 || r2_out <= 0 {
            return Err(ZapperError::InsufficientLiquidity);
        }
        let scaled_mid = amount_in
            .checked_mul(10_000)
            .ok_or(ZapperError::Overflow)?
            .checked_mul(r1_out)
            .ok_or(ZapperError::Overflow)?
            / r1_in;
        let denom = r2_in.checked_mul(10_000).ok_or(ZapperError::Overflow)?;
        Ok(scaled_mid
            .checked_mul(r2_out)
            .ok_or(ZapperError::Overflow)?
            / denom)
    }

    fn deposit_and_deliver(
        env: &Env,
        user: &Address,
        target_vault: &Address,
        target_asset: &Address,
        received: i128,
        min_shares_out: i128,
    ) -> Result<i128, ZapperError> {
        let self_addr = env.current_contract_address();
        let vault_client = VaneVaultClient::new(env, target_vault);

        env.authorize_as_current_contract(vec![
            env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: target_asset.clone(),
                    fn_name: Symbol::new(env, "transfer"),
                    args: vec![
                        env,
                        self_addr.into_val(env),
                        target_vault.into_val(env),
                        received.into_val(env),
                    ],
                },
                sub_invocations: vec![env],
            }),
        ]);

        let shares = vault_client.deposit(&self_addr, &received);
        if shares <= 0 {
            return Err(ZapperError::ZeroShares);
        }
        if shares < min_shares_out {
            return Err(ZapperError::SlippageExceeded);
        }

        vault_client.transfer(&self_addr, user, &shares);
        Ok(shares)
    }

    fn execute_swap_leg(
        pair_client: &SoroswapPairClient,
        in_is_0: bool,
        expected_out: i128,
        to: &Address,
    ) {
        let (amt0_out, amt1_out) = if in_is_0 {
            (0i128, expected_out)
        } else {
            (expected_out, 0i128)
        };
        pair_client.swap(&amt0_out, &amt1_out, to);
    }
}

#[contractimpl]
impl VaneZapper {
    /// Quotes an atomic Soroswap swap + Vane vault deposit without mutating state.
    pub fn preview_zap_deposit(
        env: Env,
        token_in: Address,
        amount_in: i128,
        target_vault: Address,
        pair: Address,
    ) -> Result<ZapQuote, ZapperError> {
        let vault_client = VaneVaultClient::new(&env, &target_vault);
        let target_asset = vault_client.get_vault_state().asset;
        let (_pair_client, _in_is_0, r_in, r_out) =
            Self::resolve_pair(&env, &pair, &token_in, &target_asset)?;
        let amount_out = Self::compute_amount_out(amount_in, r_in, r_out)?;
        if amount_out <= 0 {
            return Err(ZapperError::InsufficientLiquidity);
        }
        let estimated_shares = vault_client.preview_deposit(&amount_out);
        Ok(ZapQuote {
            amount_out,
            estimated_shares,
            target_asset,
        })
    }

    /// Atomically swaps `token_in` into `target_vault`'s underlying SAC via Soroswap,
    /// deposits into `target_vault`, and delivers vault shares to `user`.
    pub fn zap_deposit(
        env: Env,
        user: Address,
        token_in: Address,
        amount_in: i128,
        target_vault: Address,
        pair: Address,
        min_swapped_out: i128,
        min_shares_out: i128,
    ) -> Result<i128, ZapperError> {
        user.require_auth();
        if amount_in <= 0 || min_swapped_out < 0 || min_shares_out < 0 {
            return Err(ZapperError::InvalidAmount);
        }

        let vault_client = VaneVaultClient::new(&env, &target_vault);
        let target_asset = vault_client.get_vault_state().asset;
        let (pair_client, in_is_0, r_in, r_out) =
            Self::resolve_pair(&env, &pair, &token_in, &target_asset)?;

        let expected_out = Self::compute_amount_out(amount_in, r_in, r_out)?;
        if expected_out <= 0 || expected_out < min_swapped_out {
            return Err(ZapperError::SlippageExceeded);
        }

        let self_addr = env.current_contract_address();
        let token_in_client = token::Client::new(&env, &token_in);
        let target_token_client = token::Client::new(&env, &target_asset);

        // 1. Pull token_in from user directly into Soroswap pair
        token_in_client.transfer(&user, &pair, &amount_in);

        // 2. Execute swap and measure exact received target_asset
        let bal_before = target_token_client.balance(&self_addr);
        let (amt0_out, amt1_out) = if in_is_0 {
            (0i128, expected_out)
        } else {
            (expected_out, 0i128)
        };
        pair_client.swap(&amt0_out, &amt1_out, &self_addr);
        let bal_after = target_token_client.balance(&self_addr);
        let received = bal_after
            .checked_sub(bal_before)
            .ok_or(ZapperError::Overflow)?;
        if received <= 0 || received < min_swapped_out {
            return Err(ZapperError::SlippageExceeded);
        }

        // 3. Authorize nested transfer, deposit into target_vault, and deliver shares to user
        let shares = Self::deposit_and_deliver(
            &env,
            &user,
            &target_vault,
            &target_asset,
            received,
            min_shares_out,
        )?;

        ZapDeposited {
            user,
            target_vault,
            token_in,
            amount_in,
            amount_swapped: received,
            shares_out: shares,
        }
        .publish(&env);

        Ok(shares)
    }

    /// Quotes a 2-hop atomic Soroswap swap (token_in -> mid_token -> target_asset) + vault deposit.
    pub fn preview_zap_multi_hop(
        env: Env,
        token_in: Address,
        amount_in: i128,
        target_vault: Address,
        pair_a: Address,
        mid_token: Address,
        pair_b: Address,
    ) -> Result<ZapRouteQuote, ZapperError> {
        let vault_client = VaneVaultClient::new(&env, &target_vault);
        let target_asset = vault_client.get_vault_state().asset;
        if mid_token == token_in || mid_token == target_asset || pair_a == pair_b {
            return Err(ZapperError::PairMismatch);
        }

        let (_pa, _a_is_0, r1_in, r1_out) =
            Self::resolve_pair(&env, &pair_a, &token_in, &mid_token)?;
        let (_pb, _b_is_0, r2_in, r2_out) =
            Self::resolve_pair(&env, &pair_b, &mid_token, &target_asset)?;

        let mid_out = Self::compute_amount_out(amount_in, r1_in, r1_out)?;
        let amount_out = Self::compute_amount_out(mid_out, r2_in, r2_out)?;
        if amount_out <= 0 {
            return Err(ZapperError::InsufficientLiquidity);
        }

        let spot_out = Self::compute_spot_out_two_hop(amount_in, r1_in, r1_out, r2_in, r2_out)?;
        let price_impact_bps = Self::compute_price_impact_bps(spot_out, amount_out);
        let estimated_shares = vault_client.preview_deposit(&amount_out);

        Ok(ZapRouteQuote {
            amount_out,
            estimated_shares,
            price_impact_bps,
            target_asset,
        })
    }

    /// Atomically executes a 2-hop swap (`token_in -> mid_token -> target_asset`) and deposits into `target_vault`.
    pub fn zap_deposit_multi_hop(
        env: Env,
        user: Address,
        token_in: Address,
        amount_in: i128,
        target_vault: Address,
        pair_a: Address,
        mid_token: Address,
        pair_b: Address,
        min_swapped_out: i128,
        min_shares_out: i128,
    ) -> Result<i128, ZapperError> {
        user.require_auth();
        if amount_in <= 0 || min_swapped_out < 0 || min_shares_out < 0 {
            return Err(ZapperError::InvalidAmount);
        }

        let vault_client = VaneVaultClient::new(&env, &target_vault);
        let target_asset = vault_client.get_vault_state().asset;
        if mid_token == token_in || mid_token == target_asset || pair_a == pair_b {
            return Err(ZapperError::PairMismatch);
        }

        let (pa, a_is_0, r1_in, r1_out) = Self::resolve_pair(&env, &pair_a, &token_in, &mid_token)?;
        let (pb, b_is_0, r2_in, r2_out) =
            Self::resolve_pair(&env, &pair_b, &mid_token, &target_asset)?;

        let expected_mid = Self::compute_amount_out(amount_in, r1_in, r1_out)?;
        let expected_out = Self::compute_amount_out(expected_mid, r2_in, r2_out)?;
        if expected_out <= 0 || expected_out < min_swapped_out {
            return Err(ZapperError::SlippageExceeded);
        }

        let self_addr = env.current_contract_address();
        let token_in_client = token::Client::new(&env, &token_in);
        let target_token_client = token::Client::new(&env, &target_asset);

        // 1. Pull token_in from user into pair_a
        token_in_client.transfer(&user, &pair_a, &amount_in);

        // 2. Swap pair_a directly into pair_b, then swap pair_b into self_addr
        let bal_before = target_token_client.balance(&self_addr);
        Self::execute_swap_leg(&pa, a_is_0, expected_mid, &pair_b);
        Self::execute_swap_leg(&pb, b_is_0, expected_out, &self_addr);
        let bal_after = target_token_client.balance(&self_addr);

        let received = bal_after
            .checked_sub(bal_before)
            .ok_or(ZapperError::Overflow)?;
        if received <= 0 || received < min_swapped_out {
            return Err(ZapperError::SlippageExceeded);
        }

        let shares = Self::deposit_and_deliver(
            &env,
            &user,
            &target_vault,
            &target_asset,
            received,
            min_shares_out,
        )?;

        ZapDeposited {
            user,
            target_vault,
            token_in,
            amount_in,
            amount_swapped: received,
            shares_out: shares,
        }
        .publish(&env);

        Ok(shares)
    }

    /// Quotes an atomic split route combining Direct (`direct_bps`) + 2-Hop (`10_000 - direct_bps`).
    pub fn preview_zap_split(
        env: Env,
        token_in: Address,
        amount_in: i128,
        direct_bps: u32,
        target_vault: Address,
        direct_pair: Address,
        pair_a: Address,
        mid_token: Address,
        pair_b: Address,
    ) -> Result<ZapRouteQuote, ZapperError> {
        if amount_in <= 0 || direct_bps == 0 || direct_bps >= 10_000 {
            return Err(ZapperError::InvalidAmount);
        }
        let vault_client = VaneVaultClient::new(&env, &target_vault);
        let target_asset = vault_client.get_vault_state().asset;
        if mid_token == token_in
            || mid_token == target_asset
            || pair_a == pair_b
            || direct_pair == pair_a
            || direct_pair == pair_b
        {
            return Err(ZapperError::PairMismatch);
        }

        let (_pd, _d_is_0, rd_in, rd_out) =
            Self::resolve_pair(&env, &direct_pair, &token_in, &target_asset)?;
        let (_pa, _a_is_0, r1_in, r1_out) =
            Self::resolve_pair(&env, &pair_a, &token_in, &mid_token)?;
        let (_pb, _b_is_0, r2_in, r2_out) =
            Self::resolve_pair(&env, &pair_b, &mid_token, &target_asset)?;

        let direct_in = amount_in
            .checked_mul(direct_bps as i128)
            .ok_or(ZapperError::Overflow)?
            / 10_000;
        let hop_in = amount_in
            .checked_sub(direct_in)
            .ok_or(ZapperError::Overflow)?;
        if direct_in <= 0 || hop_in <= 0 {
            return Err(ZapperError::InvalidAmount);
        }

        let direct_out = Self::compute_amount_out(direct_in, rd_in, rd_out)?;
        let mid_out = Self::compute_amount_out(hop_in, r1_in, r1_out)?;
        let hop_out = Self::compute_amount_out(mid_out, r2_in, r2_out)?;
        let amount_out = direct_out
            .checked_add(hop_out)
            .ok_or(ZapperError::Overflow)?;
        if amount_out <= 0 {
            return Err(ZapperError::InsufficientLiquidity);
        }

        let spot_direct = Self::compute_spot_out_single(direct_in, rd_in, rd_out)?;
        let spot_hop = Self::compute_spot_out_two_hop(hop_in, r1_in, r1_out, r2_in, r2_out)?;
        let spot_total = spot_direct
            .checked_add(spot_hop)
            .ok_or(ZapperError::Overflow)?;
        let price_impact_bps = Self::compute_price_impact_bps(spot_total, amount_out);
        let estimated_shares = vault_client.preview_deposit(&amount_out);

        Ok(ZapRouteQuote {
            amount_out,
            estimated_shares,
            price_impact_bps,
            target_asset,
        })
    }

    /// Atomically executes a split swap (Direct leg + 2-Hop leg) and deposits into `target_vault` in 1 TX.
    pub fn zap_deposit_split(
        env: Env,
        user: Address,
        token_in: Address,
        amount_in: i128,
        direct_bps: u32,
        target_vault: Address,
        direct_pair: Address,
        pair_a: Address,
        mid_token: Address,
        pair_b: Address,
        min_swapped_out: i128,
        min_shares_out: i128,
    ) -> Result<i128, ZapperError> {
        user.require_auth();
        if amount_in <= 0
            || direct_bps == 0
            || direct_bps >= 10_000
            || min_swapped_out < 0
            || min_shares_out < 0
        {
            return Err(ZapperError::InvalidAmount);
        }

        let vault_client = VaneVaultClient::new(&env, &target_vault);
        let target_asset = vault_client.get_vault_state().asset;
        if mid_token == token_in
            || mid_token == target_asset
            || pair_a == pair_b
            || direct_pair == pair_a
            || direct_pair == pair_b
        {
            return Err(ZapperError::PairMismatch);
        }

        let (pd, d_is_0, rd_in, rd_out) =
            Self::resolve_pair(&env, &direct_pair, &token_in, &target_asset)?;
        let (pa, a_is_0, r1_in, r1_out) = Self::resolve_pair(&env, &pair_a, &token_in, &mid_token)?;
        let (pb, b_is_0, r2_in, r2_out) =
            Self::resolve_pair(&env, &pair_b, &mid_token, &target_asset)?;

        let direct_in = amount_in
            .checked_mul(direct_bps as i128)
            .ok_or(ZapperError::Overflow)?
            / 10_000;
        let hop_in = amount_in
            .checked_sub(direct_in)
            .ok_or(ZapperError::Overflow)?;
        if direct_in <= 0 || hop_in <= 0 {
            return Err(ZapperError::InvalidAmount);
        }

        let expected_direct = Self::compute_amount_out(direct_in, rd_in, rd_out)?;
        let expected_mid = Self::compute_amount_out(hop_in, r1_in, r1_out)?;
        let expected_hop = Self::compute_amount_out(expected_mid, r2_in, r2_out)?;
        let expected_total = expected_direct
            .checked_add(expected_hop)
            .ok_or(ZapperError::Overflow)?;
        if expected_total <= 0 || expected_total < min_swapped_out {
            return Err(ZapperError::SlippageExceeded);
        }

        let self_addr = env.current_contract_address();
        let token_in_client = token::Client::new(&env, &token_in);
        let target_token_client = token::Client::new(&env, &target_asset);
        let bal_before = target_token_client.balance(&self_addr);

        // Leg 1: Direct swap
        token_in_client.transfer(&user, &direct_pair, &direct_in);
        Self::execute_swap_leg(&pd, d_is_0, expected_direct, &self_addr);

        // Leg 2: 2-Hop swap
        token_in_client.transfer(&user, &pair_a, &hop_in);
        Self::execute_swap_leg(&pa, a_is_0, expected_mid, &pair_b);
        Self::execute_swap_leg(&pb, b_is_0, expected_hop, &self_addr);

        let bal_after = target_token_client.balance(&self_addr);
        let received = bal_after
            .checked_sub(bal_before)
            .ok_or(ZapperError::Overflow)?;
        if received <= 0 || received < min_swapped_out {
            return Err(ZapperError::SlippageExceeded);
        }

        let shares = Self::deposit_and_deliver(
            &env,
            &user,
            &target_vault,
            &target_asset,
            received,
            min_shares_out,
        )?;

        ZapDeposited {
            user,
            target_vault,
            token_in,
            amount_in,
            amount_swapped: received,
            shares_out: shares,
        }
        .publish(&env);

        Ok(shares)
    }

    fn estimate_shares_from_state(amount: i128, state: &VaultState) -> i128 {
        if amount <= 0 {
            return 0;
        }
        if state.share_price > 0 {
            amount.saturating_mul(10_000_000) / state.share_price
        } else {
            amount
        }
    }

    /// Evaluates Direct, Multi-Hop, and Split routes on live reserves in one read-only call.
    pub fn quote_best_route(
        env: Env,
        token_in: Address,
        amount_in: i128,
        target_vault: Address,
        direct_pair: Address,
        pair_a: Address,
        mid_token: Address,
        pair_b: Address,
    ) -> Result<BestRouteComparison, ZapperError> {
        if amount_in <= 0 {
            return Err(ZapperError::InvalidAmount);
        }
        let vault_client = VaneVaultClient::new(&env, &target_vault);
        let vault_state = vault_client.get_vault_state();
        let target_asset = vault_state.asset.clone();
        if mid_token == token_in
            || mid_token == target_asset
            || pair_a == pair_b
            || direct_pair == pair_a
            || direct_pair == pair_b
        {
            return Err(ZapperError::PairMismatch);
        }

        let (_pd, _d_is_0, rd_in, rd_out) =
            Self::resolve_pair(&env, &direct_pair, &token_in, &target_asset)?;
        let (_pa, _a_is_0, r1_in, r1_out) =
            Self::resolve_pair(&env, &pair_a, &token_in, &mid_token)?;
        let (_pb, _b_is_0, r2_in, r2_out) =
            Self::resolve_pair(&env, &pair_b, &mid_token, &target_asset)?;

        let direct_amount_out = Self::compute_amount_out(amount_in, rd_in, rd_out).unwrap_or(0);
        let direct_spot = Self::compute_spot_out_single(amount_in, rd_in, rd_out).unwrap_or(0);
        let direct_price_impact_bps =
            Self::compute_price_impact_bps(direct_spot, direct_amount_out);
        let direct_estimated_shares =
            Self::estimate_shares_from_state(direct_amount_out, &vault_state);

        let mid_out = Self::compute_amount_out(amount_in, r1_in, r1_out).unwrap_or(0);
        let multi_hop_amount_out = if mid_out > 0 {
            Self::compute_amount_out(mid_out, r2_in, r2_out).unwrap_or(0)
        } else {
            0
        };
        let hop_spot =
            Self::compute_spot_out_two_hop(amount_in, r1_in, r1_out, r2_in, r2_out).unwrap_or(0);
        let multi_hop_price_impact_bps =
            Self::compute_price_impact_bps(hop_spot, multi_hop_amount_out);
        let multi_hop_estimated_shares =
            Self::estimate_shares_from_state(multi_hop_amount_out, &vault_state);

        let mut split_amount_out: i128 = 0;
        let mut split_direct_bps: u32 = 0;
        let mut split_price_impact_bps: u32 = 0;

        for bps in [2_000u32, 3_500u32, 5_000u32, 6_500u32, 8_000u32] {
            let direct_in = amount_in
                .checked_mul(bps as i128)
                .ok_or(ZapperError::Overflow)?
                / 10_000;
            let hop_in = amount_in
                .checked_sub(direct_in)
                .ok_or(ZapperError::Overflow)?;
            if direct_in <= 0 || hop_in <= 0 {
                continue;
            }
            let d_out = Self::compute_amount_out(direct_in, rd_in, rd_out).unwrap_or(0);
            let m_out = Self::compute_amount_out(hop_in, r1_in, r1_out).unwrap_or(0);
            let h_out = if m_out > 0 {
                Self::compute_amount_out(m_out, r2_in, r2_out).unwrap_or(0)
            } else {
                0
            };
            let total = d_out.saturating_add(h_out);
            if total > split_amount_out {
                split_amount_out = total;
                split_direct_bps = bps;
                let s_dir = Self::compute_spot_out_single(direct_in, rd_in, rd_out).unwrap_or(0);
                let s_hop = Self::compute_spot_out_two_hop(hop_in, r1_in, r1_out, r2_in, r2_out)
                    .unwrap_or(0);
                split_price_impact_bps =
                    Self::compute_price_impact_bps(s_dir.saturating_add(s_hop), total);
            }
        }

        let split_estimated_shares =
            Self::estimate_shares_from_state(split_amount_out, &vault_state);

        let mut best_kind: u32 = 0;
        let mut best_direct_bps: u32 = 10_000;
        let mut best_amount_out = direct_amount_out;
        let mut best_estimated_shares = direct_estimated_shares;
        let mut best_price_impact_bps = direct_price_impact_bps;

        if multi_hop_amount_out > best_amount_out {
            best_kind = 1;
            best_direct_bps = 0;
            best_amount_out = multi_hop_amount_out;
            best_estimated_shares = multi_hop_estimated_shares;
            best_price_impact_bps = multi_hop_price_impact_bps;
        }
        if split_amount_out > best_amount_out {
            best_kind = 2;
            best_direct_bps = split_direct_bps;
            best_amount_out = split_amount_out;
            best_estimated_shares = split_estimated_shares;
            best_price_impact_bps = split_price_impact_bps;
        }

        if best_amount_out <= 0 {
            return Err(ZapperError::InsufficientLiquidity);
        }

        Ok(BestRouteComparison {
            best_kind,
            best_direct_bps,
            best_amount_out,
            best_estimated_shares,
            best_price_impact_bps,
            direct_amount_out,
            direct_estimated_shares,
            direct_price_impact_bps,
            multi_hop_amount_out,
            multi_hop_estimated_shares,
            multi_hop_price_impact_bps,
            split_amount_out,
            split_estimated_shares,
            split_direct_bps,
            split_price_impact_bps,
            target_asset,
        })
    }
}

#[cfg(test)]
mod test {
    extern crate std;
    use super::*;
    use soroban_sdk::{
        testutils::Address as _,
        token::{Client as TokenClient, StellarAssetClient},
        Env,
    };

    #[contract]
    pub struct MockPair;

    #[contractimpl]
    impl MockPair {
        pub fn init(env: Env, t0: Address, t1: Address, r0: i128, r1: i128) {
            env.storage().instance().set(&Symbol::new(&env, "t0"), &t0);
            env.storage().instance().set(&Symbol::new(&env, "t1"), &t1);
            env.storage().instance().set(&Symbol::new(&env, "r0"), &r0);
            env.storage().instance().set(&Symbol::new(&env, "r1"), &r1);
        }

        pub fn token_0(env: Env) -> Address {
            env.storage()
                .instance()
                .get(&Symbol::new(&env, "t0"))
                .unwrap()
        }

        pub fn token_1(env: Env) -> Address {
            env.storage()
                .instance()
                .get(&Symbol::new(&env, "t1"))
                .unwrap()
        }

        pub fn get_reserves(env: Env) -> (i128, i128) {
            let r0: i128 = env
                .storage()
                .instance()
                .get(&Symbol::new(&env, "r0"))
                .unwrap();
            let r1: i128 = env
                .storage()
                .instance()
                .get(&Symbol::new(&env, "r1"))
                .unwrap();
            (r0, r1)
        }

        pub fn swap(env: Env, amount_0_out: i128, amount_1_out: i128, to: Address) {
            let t0 = Self::token_0(env.clone());
            let t1 = Self::token_1(env.clone());
            if amount_0_out > 0 {
                TokenClient::new(&env, &t0).transfer(
                    &env.current_contract_address(),
                    &to,
                    &amount_0_out,
                );
            }
            if amount_1_out > 0 {
                TokenClient::new(&env, &t1).transfer(
                    &env.current_contract_address(),
                    &to,
                    &amount_1_out,
                );
            }
        }
    }

    #[contract]
    pub struct MockVault;

    #[contractimpl]
    impl MockVault {
        pub fn init(env: Env, asset: Address) {
            env.storage()
                .instance()
                .set(&Symbol::new(&env, "asset"), &asset);
        }

        pub fn get_vault_state(env: Env) -> VaultState {
            let asset: Address = env
                .storage()
                .instance()
                .get(&Symbol::new(&env, "asset"))
                .unwrap();
            VaultState {
                asset,
                paused: false,
                total_assets: 0,
                idle_assets: 0,
                total_shares: 0,
                share_price: 10_000_000,
                high_water_mark: 10_000_000,
                performance_fee_bps: 1_000,
                idle_buffer_bps: 1_000,
                adapter_count: 0,
                total_fees_minted: 0,
                last_rebalance_ts: 0,
            }
        }

        pub fn preview_deposit(_env: Env, assets: i128) -> i128 {
            assets
        }

        pub fn deposit(env: Env, user: Address, amount: i128) -> i128 {
            user.require_auth();
            let asset = Self::get_vault_state(env.clone()).asset;
            TokenClient::new(&env, &asset).transfer(
                &user,
                &env.current_contract_address(),
                &amount,
            );
            let prev: i128 = env.storage().instance().get(&user).unwrap_or(0);
            env.storage().instance().set(&user, &(prev + amount));
            amount
        }

        pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
            from.require_auth();
            let from_bal: i128 = env.storage().instance().get(&from).unwrap_or(0);
            assert!(from_bal >= amount, "insufficient shares");
            env.storage().instance().set(&from, &(from_bal - amount));
            let to_bal: i128 = env.storage().instance().get(&to).unwrap_or(0);
            env.storage().instance().set(&to, &(to_bal + amount));
        }

        pub fn balance_of(env: Env, user: Address) -> i128 {
            env.storage().instance().get(&user).unwrap_or(0)
        }
    }

    struct Harness<'a> {
        env: Env,
        t0: Address,
        t1: Address,
        t0_admin: StellarAssetClient<'a>,
        t1_admin: StellarAssetClient<'a>,
        pair_id: Address,
        vault_id: Address,
        vault: MockVaultClient<'a>,
        zapper_id: Address,
        zapper: VaneZapperClient<'a>,
    }

    fn setup_harness<'a>(vault_is_t1: bool) -> Harness<'a> {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let t0 = env
            .register_stellar_asset_contract_v2(admin.clone())
            .address();
        let t1 = env.register_stellar_asset_contract_v2(admin).address();
        let t0_admin = StellarAssetClient::new(&env, &t0);
        let t1_admin = StellarAssetClient::new(&env, &t1);

        let pair_id = env.register(MockPair, ());
        let pair = MockPairClient::new(&env, &pair_id);
        let r0 = 10_000_0000000i128;
        let r1 = 20_000_0000000i128;
        pair.init(&t0, &t1, &r0, &r1);
        t0_admin.mint(&pair_id, &r0);
        t1_admin.mint(&pair_id, &r1);

        let vault_id = env.register(MockVault, ());
        let vault = MockVaultClient::new(&env, &vault_id);
        vault.init(if vault_is_t1 { &t1 } else { &t0 });

        let zapper_id = env.register(VaneZapper, ());
        let zapper = VaneZapperClient::new(&env, &zapper_id);

        Harness {
            env,
            t0,
            t1,
            t0_admin,
            t1_admin,
            pair_id,
            vault_id,
            vault,
            zapper_id,
            zapper,
        }
    }

    #[test]
    fn test_zap_deposit_token0_to_token1_atomic_and_zero_dust() {
        let h = setup_harness(true);
        let user = Address::generate(&h.env);
        let amount_in = 100_0000000i128;
        h.t0_admin.mint(&user, &amount_in);

        let shares =
            h.zapper
                .zap_deposit(&user, &h.t0, &amount_in, &h.vault_id, &h.pair_id, &1, &1);
        assert!(shares > 190_0000000);
        assert_eq!(h.vault.balance_of(&user), shares);
        assert_eq!(h.vault.balance_of(&h.zapper_id), 0);
        assert_eq!(TokenClient::new(&h.env, &h.t0).balance(&h.zapper_id), 0);
        assert_eq!(TokenClient::new(&h.env, &h.t1).balance(&h.zapper_id), 0);
    }

    #[test]
    fn test_zap_deposit_token1_to_token0_reverse_direction() {
        let h = setup_harness(false);
        let user = Address::generate(&h.env);
        let amount_in = 200_0000000i128;
        h.t1_admin.mint(&user, &amount_in);

        let shares =
            h.zapper
                .zap_deposit(&user, &h.t1, &amount_in, &h.vault_id, &h.pair_id, &1, &1);
        assert!(shares > 95_0000000);
        assert_eq!(h.vault.balance_of(&user), shares);
        assert_eq!(h.vault.balance_of(&h.zapper_id), 0);
    }

    #[test]
    fn test_preview_zap_deposit_matches_execution() {
        let h = setup_harness(true);
        let user = Address::generate(&h.env);
        let amount_in = 50_0000000i128;
        h.t0_admin.mint(&user, &amount_in);

        let quote = h
            .zapper
            .preview_zap_deposit(&h.t0, &amount_in, &h.vault_id, &h.pair_id);
        assert_eq!(quote.target_asset, h.t1);
        let shares = h.zapper.zap_deposit(
            &user,
            &h.t0,
            &amount_in,
            &h.vault_id,
            &h.pair_id,
            &quote.amount_out,
            &quote.estimated_shares,
        );
        assert_eq!(shares, quote.estimated_shares);
    }

    #[test]
    fn test_zap_rejects_swap_slippage_exceeded() {
        let h = setup_harness(true);
        let user = Address::generate(&h.env);
        let amount_in = 50_0000000i128;
        h.t0_admin.mint(&user, &amount_in);

        let res = h.zapper.try_zap_deposit(
            &user,
            &h.t0,
            &amount_in,
            &h.vault_id,
            &h.pair_id,
            &500_0000000,
            &1,
        );
        assert_eq!(res, Err(Ok(ZapperError::SlippageExceeded)));
    }

    #[test]
    fn test_zap_rejects_min_shares_slippage_exceeded() {
        let h = setup_harness(true);
        let user = Address::generate(&h.env);
        let amount_in = 50_0000000i128;
        h.t0_admin.mint(&user, &amount_in);

        let res = h.zapper.try_zap_deposit(
            &user,
            &h.t0,
            &amount_in,
            &h.vault_id,
            &h.pair_id,
            &1,
            &500_0000000,
        );
        assert_eq!(res, Err(Ok(ZapperError::SlippageExceeded)));
    }

    #[test]
    fn test_zap_rejects_same_token_and_pair_mismatch() {
        let h = setup_harness(true);
        let other = Address::generate(&h.env);

        assert_eq!(
            h.zapper
                .try_preview_zap_deposit(&h.t1, &10_0000000, &h.vault_id, &h.pair_id),
            Err(Ok(ZapperError::SameToken))
        );
        assert_eq!(
            h.zapper
                .try_preview_zap_deposit(&other, &10_0000000, &h.vault_id, &h.pair_id),
            Err(Ok(ZapperError::PairMismatch))
        );
    }

    #[test]
    fn test_multi_hop_beats_thin_direct_pool() {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let xlm = env
            .register_stellar_asset_contract_v2(admin.clone())
            .address();
        let usdc = env
            .register_stellar_asset_contract_v2(admin.clone())
            .address();
        let eurc = env.register_stellar_asset_contract_v2(admin).address();

        let xlm_admin = StellarAssetClient::new(&env, &xlm);
        let usdc_admin = StellarAssetClient::new(&env, &usdc);
        let eurc_admin = StellarAssetClient::new(&env, &eurc);

        // Thin direct XLM/EURC pool (1000 XLM / 1 EURC)
        let direct_pair_id = env.register(MockPair, ());
        MockPairClient::new(&env, &direct_pair_id).init(&xlm, &eurc, &1_000_0000000, &1_0000000);
        xlm_admin.mint(&direct_pair_id, &1_000_0000000);
        eurc_admin.mint(&direct_pair_id, &1_0000000);

        // Deep XLM/USDC pool (100,000 XLM / 45,000 USDC)
        let pair_a_id = env.register(MockPair, ());
        MockPairClient::new(&env, &pair_a_id).init(&xlm, &usdc, &100_000_0000000, &45_000_0000000);
        xlm_admin.mint(&pair_a_id, &100_000_0000000);
        usdc_admin.mint(&pair_a_id, &45_000_0000000);

        // Deep USDC/EURC pool (45,000 USDC / 40,000 EURC)
        let pair_b_id = env.register(MockPair, ());
        MockPairClient::new(&env, &pair_b_id).init(&usdc, &eurc, &45_000_0000000, &40_000_0000000);
        usdc_admin.mint(&pair_b_id, &45_000_0000000);
        eurc_admin.mint(&pair_b_id, &40_000_0000000);

        let vault_id = env.register(MockVault, ());
        MockVaultClient::new(&env, &vault_id).init(&eurc);

        let zapper_id = env.register(VaneZapper, ());
        let zapper = VaneZapperClient::new(&env, &zapper_id);

        let amount_in = 500_0000000i128; // 500 XLM
        let cmp = zapper.quote_best_route(
            &xlm,
            &amount_in,
            &vault_id,
            &direct_pair_id,
            &pair_a_id,
            &usdc,
            &pair_b_id,
        );
        assert!(cmp.multi_hop_amount_out > cmp.direct_amount_out);
        assert!(cmp.best_kind == 1 || cmp.best_kind == 2);
        assert!(cmp.best_amount_out >= cmp.multi_hop_amount_out);

        let user = Address::generate(&env);
        xlm_admin.mint(&user, &amount_in);
        let shares = zapper.zap_deposit_multi_hop(
            &user,
            &xlm,
            &amount_in,
            &vault_id,
            &pair_a_id,
            &usdc,
            &pair_b_id,
            &cmp.multi_hop_amount_out,
            &cmp.multi_hop_estimated_shares,
        );
        assert_eq!(shares, cmp.multi_hop_estimated_shares);
        assert_eq!(
            MockVaultClient::new(&env, &vault_id).balance_of(&user),
            shares
        );
        assert_eq!(TokenClient::new(&env, &xlm).balance(&zapper_id), 0);
        assert_eq!(TokenClient::new(&env, &usdc).balance(&zapper_id), 0);
        assert_eq!(TokenClient::new(&env, &eurc).balance(&zapper_id), 0);
    }

    #[test]
    fn test_split_route_beats_both_single_routes() {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let t_in = env
            .register_stellar_asset_contract_v2(admin.clone())
            .address();
        let t_mid = env
            .register_stellar_asset_contract_v2(admin.clone())
            .address();
        let t_out = env.register_stellar_asset_contract_v2(admin).address();

        let in_admin = StellarAssetClient::new(&env, &t_in);
        let mid_admin = StellarAssetClient::new(&env, &t_mid);
        let out_admin = StellarAssetClient::new(&env, &t_out);

        // Two equally sized pools at identical 1:1 pricing -> splitting 50/50 halves slippage!
        let direct_pair_id = env.register(MockPair, ());
        MockPairClient::new(&env, &direct_pair_id).init(
            &t_in,
            &t_out,
            &1_000_0000000,
            &1_000_0000000,
        );
        in_admin.mint(&direct_pair_id, &1_000_0000000);
        out_admin.mint(&direct_pair_id, &1_000_0000000);

        let pair_a_id = env.register(MockPair, ());
        MockPairClient::new(&env, &pair_a_id).init(&t_in, &t_mid, &2_000_0000000, &2_000_0000000);
        in_admin.mint(&pair_a_id, &2_000_0000000);
        mid_admin.mint(&pair_a_id, &2_000_0000000);

        let pair_b_id = env.register(MockPair, ());
        MockPairClient::new(&env, &pair_b_id).init(&t_mid, &t_out, &2_000_0000000, &2_000_0000000);
        mid_admin.mint(&pair_b_id, &2_000_0000000);
        out_admin.mint(&pair_b_id, &2_000_0000000);

        let vault_id = env.register(MockVault, ());
        MockVaultClient::new(&env, &vault_id).init(&t_out);

        let zapper_id = env.register(VaneZapper, ());
        let zapper = VaneZapperClient::new(&env, &zapper_id);

        let amount_in = 500_0000000i128;
        let cmp = zapper.quote_best_route(
            &t_in,
            &amount_in,
            &vault_id,
            &direct_pair_id,
            &pair_a_id,
            &t_mid,
            &pair_b_id,
        );
        assert_eq!(cmp.best_kind, 2);
        assert!(cmp.split_amount_out > cmp.direct_amount_out);
        assert!(cmp.split_amount_out > cmp.multi_hop_amount_out);

        let user = Address::generate(&env);
        in_admin.mint(&user, &amount_in);
        let shares = zapper.zap_deposit_split(
            &user,
            &t_in,
            &amount_in,
            &cmp.best_direct_bps,
            &vault_id,
            &direct_pair_id,
            &pair_a_id,
            &t_mid,
            &pair_b_id,
            &cmp.split_amount_out,
            &cmp.split_estimated_shares,
        );
        assert_eq!(shares, cmp.split_estimated_shares);
        assert_eq!(
            MockVaultClient::new(&env, &vault_id).balance_of(&user),
            shares
        );
        assert_eq!(TokenClient::new(&env, &t_in).balance(&zapper_id), 0);
        assert_eq!(TokenClient::new(&env, &t_mid).balance(&zapper_id), 0);
        assert_eq!(TokenClient::new(&env, &t_out).balance(&zapper_id), 0);
    }

    #[test]
    fn test_price_impact_increases_with_trade_size() {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let t_in = env
            .register_stellar_asset_contract_v2(admin.clone())
            .address();
        let t_mid = env
            .register_stellar_asset_contract_v2(admin.clone())
            .address();
        let t_out = env.register_stellar_asset_contract_v2(admin).address();

        let direct_pair_id = env.register(MockPair, ());
        MockPairClient::new(&env, &direct_pair_id).init(
            &t_in,
            &t_out,
            &10_000_0000000,
            &10_000_0000000,
        );
        let pair_a_id = env.register(MockPair, ());
        MockPairClient::new(&env, &pair_a_id).init(&t_in, &t_mid, &10_000_0000000, &10_000_0000000);
        let pair_b_id = env.register(MockPair, ());
        MockPairClient::new(&env, &pair_b_id).init(
            &t_mid,
            &t_out,
            &10_000_0000000,
            &10_000_0000000,
        );

        let vault_id = env.register(MockVault, ());
        MockVaultClient::new(&env, &vault_id).init(&t_out);
        let zapper = VaneZapperClient::new(&env, &env.register(VaneZapper, ()));

        let small = zapper.preview_zap_multi_hop(
            &t_in,
            &10_0000000,
            &vault_id,
            &pair_a_id,
            &t_mid,
            &pair_b_id,
        );
        let large = zapper.preview_zap_multi_hop(
            &t_in,
            &2_000_0000000,
            &vault_id,
            &pair_a_id,
            &t_mid,
            &pair_b_id,
        );
        assert!(large.price_impact_bps > small.price_impact_bps);
        assert!(small.price_impact_bps < 100);
        assert!(large.price_impact_bps > 1_000);
    }

    #[test]
    fn test_split_and_multi_hop_slippage_guards() {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let t_in = env
            .register_stellar_asset_contract_v2(admin.clone())
            .address();
        let t_mid = env
            .register_stellar_asset_contract_v2(admin.clone())
            .address();
        let t_out = env.register_stellar_asset_contract_v2(admin).address();

        let in_admin = StellarAssetClient::new(&env, &t_in);
        let direct_pair_id = env.register(MockPair, ());
        MockPairClient::new(&env, &direct_pair_id).init(
            &t_in,
            &t_out,
            &1_000_0000000,
            &1_000_0000000,
        );
        let pair_a_id = env.register(MockPair, ());
        MockPairClient::new(&env, &pair_a_id).init(&t_in, &t_mid, &1_000_0000000, &1_000_0000000);
        let pair_b_id = env.register(MockPair, ());
        MockPairClient::new(&env, &pair_b_id).init(&t_mid, &t_out, &1_000_0000000, &1_000_0000000);

        let vault_id = env.register(MockVault, ());
        MockVaultClient::new(&env, &vault_id).init(&t_out);
        let zapper = VaneZapperClient::new(&env, &env.register(VaneZapper, ()));

        let user = Address::generate(&env);
        in_admin.mint(&user, &100_0000000);

        assert_eq!(
            zapper.try_zap_deposit_multi_hop(
                &user,
                &t_in,
                &50_0000000,
                &vault_id,
                &pair_a_id,
                &t_mid,
                &pair_b_id,
                &500_0000000,
                &1
            ),
            Err(Ok(ZapperError::SlippageExceeded))
        );
        assert_eq!(
            zapper.try_zap_deposit_split(
                &user,
                &t_in,
                &50_0000000,
                &5_000,
                &vault_id,
                &direct_pair_id,
                &pair_a_id,
                &t_mid,
                &pair_b_id,
                &500_0000000,
                &1
            ),
            Err(Ok(ZapperError::SlippageExceeded))
        );
    }

    #[test]
    fn test_compute_amount_out_satisfies_soroswap_ceil_fee_k_invariant() {
        let amount_in = 61_282i128;
        let reserve_in = 5_199_179i128;
        let reserve_out = 73_426_728_212i128;
        let out = VaneZapper::compute_amount_out(amount_in, reserve_in, reserve_out).unwrap();
        let ceil_fee = (amount_in * 3 + 999) / 1_000;
        let lhs = (reserve_in + amount_in - ceil_fee) * (reserve_out - out);
        let rhs = reserve_in * reserve_out;
        assert!(
            lhs >= rhs,
            "K invariant violated: lhs={} < rhs={}",
            lhs,
            rhs
        );
    }
}
