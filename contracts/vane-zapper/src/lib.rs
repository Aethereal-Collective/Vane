#![no_std]
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, token, vec,
    Address, Env, IntoVal, Symbol,
};

const FEE_NUM: i128 = 997;
const FEE_DENOM: i128 = 1_000;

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
        let amount_in_with_fee = amount_in
            .checked_mul(FEE_NUM)
            .ok_or(ZapperError::Overflow)?;
        let numerator = amount_in_with_fee
            .checked_mul(reserve_out)
            .ok_or(ZapperError::Overflow)?;
        let denominator = reserve_in
            .checked_mul(FEE_DENOM)
            .ok_or(ZapperError::Overflow)?
            .checked_add(amount_in_with_fee)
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

        // 3. Authorize nested transfer from this zapper into target_vault during vault.deposit
        env.authorize_as_current_contract(vec![
            &env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: target_asset.clone(),
                    fn_name: Symbol::new(&env, "transfer"),
                    args: vec![
                        &env,
                        self_addr.into_val(&env),
                        target_vault.into_val(&env),
                        received.into_val(&env),
                    ],
                },
                sub_invocations: vec![&env],
            }),
        ]);

        let shares = vault_client.deposit(&self_addr, &received);
        if shares <= 0 {
            return Err(ZapperError::ZeroShares);
        }
        if shares < min_shares_out {
            return Err(ZapperError::SlippageExceeded);
        }

        // 4. Deliver minted vault shares to user (zapper retains 0 balance)
        vault_client.transfer(&self_addr, &user, &shares);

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
                TokenClient::new(&env, &t0).transfer(&env.current_contract_address(), &to, &amount_0_out);
            }
            if amount_1_out > 0 {
                TokenClient::new(&env, &t1).transfer(&env.current_contract_address(), &to, &amount_1_out);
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
            TokenClient::new(&env, &asset).transfer(&user, &env.current_contract_address(), &amount);
            let prev: i128 = env
                .storage()
                .instance()
                .get(&user)
                .unwrap_or(0);
            env.storage().instance().set(&user, &(prev + amount));
            amount
        }

        pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
            from.require_auth();
            let from_bal: i128 = env.storage().instance().get(&from).unwrap_or(0);
            assert!(from_bal >= amount, "insufficient shares");
            env.storage()
                .instance()
                .set(&from, &(from_bal - amount));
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
        let t0 = env.register_stellar_asset_contract_v2(admin.clone()).address();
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

        let shares = h.zapper.zap_deposit(
            &user,
            &h.t0,
            &amount_in,
            &h.vault_id,
            &h.pair_id,
            &1,
            &1,
        );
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

        let shares = h.zapper.zap_deposit(
            &user,
            &h.t1,
            &amount_in,
            &h.vault_id,
            &h.pair_id,
            &1,
            &1,
        );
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
}
