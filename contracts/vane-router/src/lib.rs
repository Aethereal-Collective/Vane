#![no_std]
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    token, vec, xdr::{ScErrorType, ToXdr}, Address, Bytes, BytesN, Env, IntoVal, MuxedAddress, String, Symbol,
    Vec,
};

const INSTANCE_TTL_THRESHOLD: u32 = 17_280 * 30;
const INSTANCE_TTL_EXTEND: u32 = 17_280 * 150;
const PERSISTENT_TTL_THRESHOLD: u32 = 17_280 * 30;
const PERSISTENT_TTL_EXTEND: u32 = 17_280 * 180;

const SCALE: i128 = 10_000_000; // 1e7 Stellar standard precision
const VIRTUAL_OFFSET: i128 = 1_000_000; // Virtual share/asset offset (0.1 USDC scale, anti-inflation)
const BPS_DENOM: i128 = 10_000;
const MAX_PERFORMANCE_FEE_BPS: u32 = 2_000; // Hard-capped at 20%
const MAX_UTIL_HARD_CAP_BPS: u32 = 9_000; // Absolute 90% utilization ceiling (protects withdrawal liquidity)
const CURATOR_FEE_SPLIT_BPS: i128 = 7_000; // 70% Curator / 30% Protocol Treasury
const MAX_ADAPTERS: u32 = 12;
const MAX_AUTO_ROUTE_HOPS: u32 = 3;
/// A venue that fails its exit test is skipped by automatic routing for this long, so it cannot block the others.
const EXIT_RETRY_SECS: u64 = 3_600;
const MIN_ROUTE_AMOUNT: i128 = 1_000_000; // 0.1 token (7 decimals) minimum to avoid dust AMM swaps
const MAX_TIMELOCK_SECONDS: u64 = 604_800; // 7 days max
const MAX_PROFIT_UNLOCK_SECONDS: u64 = 604_800; // 7 days max
const MAX_MAX_RATE_BPS: u32 = 20_000; // 200% APR ceiling (Morpho Vault V2 MAX_MAX_RATE parity)
const SECONDS_PER_YEAR: i128 = 31_536_000;
/// Adapters end an exit rehearsal by failing with `salt << 14 | recovered_bps`, which rolls it back.
const REHEARSAL_BPS_BITS: u32 = 14;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AllowanceValue {
    pub amount: i128,
    pub expiration_ledger: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PendingCapChange {
    pub adapter: Address,
    pub max_allocation_bps: u32,
    pub max_absolute_cap: i128,
    pub status: AdapterStatus,
    pub executable_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PendingUpgrade {
    pub wasm_hash: BytesN<32>,
    pub executable_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VenueMetrics {
    pub name: String,
    pub protocol_tag: Symbol,
    pub risk_tier: u32,
    pub apy_bps: u32,
    pub utilization_bps: u32,
    pub backstop_bps: u32,
    pub real_assets: i128,
    pub principal: i128,
}

#[allow(dead_code)]
#[contractclient(name = "YieldAdapterClient")]
pub trait YieldAdapterInterface {
    fn deposit(env: Env, amount: i128) -> i128;
    fn withdraw(env: Env, amount: i128) -> i128;
    fn accrue_yield(env: Env) -> i128;
    fn emergency_unwind(env: Env) -> i128;
    fn real_assets(env: Env) -> i128;
    fn metrics(env: Env) -> VenueMetrics;
    fn rehearse_exit(env: Env, amount: i128, salt: u32) -> i128;
}

/// One venue's rehearsed exit: what the vault books there and what a full withdrawal returns right now.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ExitLeg {
    pub adapter: Address,
    pub claimed: i128,
    pub recoverable: i128,
    pub recoverable_bps: u32,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum AdapterStatus {
    Active = 0,
    WindDown = 1,
    Impaired = 2,
    Removed = 3,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Roles {
    pub owner: Address,
    pub curator: Address,
    pub allocator: Address,
    pub guardian: Address,
    pub fee_receiver: Address,
    pub protocol_treasury: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AdapterConfig {
    pub adapter: Address,
    pub status: AdapterStatus,
    pub max_allocation_bps: u32,
    pub max_absolute_cap: i128,
    pub risk_tier: u32,
    pub max_util_bps: u32,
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

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct UserPosition {
    pub shares: i128,
    pub pending_redeem_shares: i128,
    pub cost_basis_assets: i128,
    pub current_value_assets: i128,
    pub unrealized_pnl_assets: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum OracleAsset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct OracleGuardConfig {
    pub primary_oracle: Address,
    pub secondary_oracle: Option<Address>,
    pub asset_symbol: Symbol,
    pub min_price_1e7: i128,
    pub max_price_1e7: i128,
    pub max_staleness_secs: u64,
    pub max_twap_deviation_bps: u32,
    pub max_oracle_divergence_bps: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct OracleHealth {
    pub spot_price_1e7: i128,
    pub twap_price_1e7: i128,
    pub timestamp: u64,
    pub healthy: bool,
}

#[allow(dead_code)]
#[contractclient(name = "ReflectorClient")]
pub trait ReflectorInterface {
    fn decimals(env: Env) -> u32;
    fn lastprice(env: Env, asset: OracleAsset) -> Option<PriceData>;
    fn prices(env: Env, asset: OracleAsset, records: u32) -> Option<Vec<PriceData>>;
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Asset,
    Roles,
    Paused,
    TotalShares,
    HighWaterMark,
    PerformanceFeeBps,
    IdleBufferBps,
    TotalFeesMinted,
    LastRebalanceTs,
    Adapters,
    ShareBalance(Address),
    AnchorSharePrice,
    MaxPriceDeviationBps,
    PendingRedeem(Address),
    Allowance(Address, Address),
    TimelockSeconds,
    PendingCap(Address),
    ProfitUnlockPeriod,
    LockedProfit,
    LastProfitReportTs,
    TrackedIdleAssets,
    PendingOwner,
    PendingTimelockSeconds,
    PendingTimelockExecutableAt,
    MaxRebalanceSlippageBps,
    ReentrancyLock,
    PartnerVolume(u32),
    UserCostBasis(Address),
    ProfitUnlockEndTs,
    LastAccountedTotalAssets,
    PendingFeeBps,
    PendingFeeExecutableAt,
    MuxedVolume(u64),
    GuardianPqKey,
    GuardianPqNonce,
    WithdrawQueue,
    DepositLimit,
    AdapterGroup(Address),
    GroupCapBps(Symbol),
    PendingUpgrade,
    OracleGuard,
    MuxedOwner(u64),
    QuarantinedDeposit(u64),
    QuarantineTotal,
    PendingGuardian,
    PendingGuardianExecutableAt,
    SupplyQueue,
    ExitRefusedAt(Address),
    LostAssets,
    RebalanceCooldownSecs,
    VaultName,
    VaultSymbol,
    FirstTotalAssets,
    Abdicated(Symbol),
    MaxRateBps,
    LastRateAccrualTs,
    LastAnchorRollTs,
    MinExitBps,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum RouterError {
    NotInitialized = 1,
    Unauthorized = 2,
    Paused = 3,
    InvalidAmount = 4,
    InvalidConfig = 5,
    AdapterAlreadyExists = 6,
    AdapterNotFound = 7,
    MaxAdaptersReached = 8,
    AdapterNotActive = 9,
    CapExceeded = 10,
    UtilizationTooHigh = 11,
    InsufficientShares = 12,
    InsufficientLiquidity = 13,
    SameAdapter = 14,
    Overflow = 15,
    PriceDeviationExceeded = 16,
    NoPendingRedeem = 17,
    InsufficientAllowance = 18,
    TimelockRequired = 19,
    TimelockNotElapsed = 20,
    NoPendingCap = 21,
    Reentrancy = 22,
    SlippageExceeded = 23,
    NoPendingOwner = 24,
    NoPendingTimelock = 25,
    NoPendingFee = 26,
    PqKeyNotConfigured = 27,
    InvalidPqNonce = 28,
    SignatureExpired = 29,
    DepositLimitExceeded = 30,
    GroupCapExceeded = 31,
    DeallocateNotPermitted = 32,
    NoPendingUpgrade = 33,
    OracleDepeg = 34,
    OracleStale = 35,
    OracleDivergence = 36,
    NoSurplusAvailable = 37,
    QuarantineNotFound = 38,
    NoPendingGuardian = 39,
    CooldownActive = 40,
    SelectorAbdicated = 41,
    ExitNotProven = 42,
    VaultNotDegraded = 43,
}

#[contractevent]
pub struct VaultMetadataUpdated {
    pub name: String,
    pub symbol: String,
}

#[contractevent]
pub struct SelectorAbdicatedEvent {
    #[topic]
    pub selector: Symbol,
    pub by: Address,
}

#[contractevent]
pub struct MinExitUpdated {
    pub min_exit_bps: u32,
}

/// A deposit into `adapter` was refused because its rehearsed exit returned too little. Funds stay in cash.
#[contractevent]
pub struct ExitRefused {
    #[topic]
    pub adapter: Address,
    pub amount: i128,
    pub recovered_bps: u32,
    pub required_bps: u32,
}

#[contractevent]
pub struct MaxRateUpdated {
    pub max_rate_bps: u32,
}

#[contractevent]
pub struct Deposited {
    #[topic]
    pub user: Address,
    pub assets: i128,
    pub shares: i128,
    pub routed_adapter_count: u32,
}

#[contractevent]
pub struct Withdrawn {
    #[topic]
    pub user: Address,
    pub shares: i128,
    pub assets: i128,
}

#[contractevent]
pub struct Rebalanced {
    #[topic]
    pub allocator: Address,
    pub from_adapter: Address,
    pub to_adapter: Address,
    pub amount: i128,
    pub timestamp: u64,
}

#[contractevent]
pub struct Harvested {
    pub realized_yield: i128,
    pub new_share_price: i128,
    pub fee_shares_curator: i128,
    pub fee_shares_treasury: i128,
}

#[contractevent]
pub struct AdapterConfigured {
    #[topic]
    pub adapter: Address,
    pub max_allocation_bps: u32,
    pub max_absolute_cap: i128,
    pub status: u32,
}

#[contractevent]
pub struct AdapterImpaired {
    #[topic]
    pub guardian: Address,
    pub adapter: Address,
    pub recovered_assets: i128,
}

#[contractevent]
pub struct PausedToggled {
    #[topic]
    pub guardian: Address,
    pub paused: bool,
}

#[contractevent]
pub struct CircuitBreakerTripped {
    pub anchor_price: i128,
    pub observed_price: i128,
    pub max_deviation_bps: u32,
}

#[contractevent]
pub struct RedeemRequested {
    #[topic]
    pub user: Address,
    pub shares: i128,
}

#[contractevent]
pub struct RedeemFulfilled {
    #[topic]
    pub user: Address,
    pub shares: i128,
    pub assets: i128,
}

#[contractevent]
pub struct RedeemCancelled {
    #[topic]
    pub user: Address,
    pub shares: i128,
}

#[contractevent]
pub struct Transferred {
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub to_muxed_id: Option<u64>,
    pub amount: i128,
}

#[contractevent]
pub struct PartnerDeposit {
    #[topic]
    pub user: Address,
    #[topic]
    pub partner_id: u32,
    pub assets: i128,
    pub shares: i128,
}

#[contractevent]
pub struct PartnerWithdraw {
    #[topic]
    pub user: Address,
    #[topic]
    pub partner_id: u32,
    pub shares: i128,
    pub assets: i128,
}

#[contractevent]
pub struct OwnerProposed {
    #[topic]
    pub current_owner: Address,
    #[topic]
    pub pending_owner: Address,
}

#[contractevent]
pub struct OwnerTransferred {
    #[topic]
    pub previous_owner: Address,
    #[topic]
    pub new_owner: Address,
}

#[contractevent]
pub struct TimelockReductionSubmitted {
    pub new_seconds: u64,
    pub executable_at: u64,
}

#[contractevent]
pub struct TimelockReductionAccepted {
    pub new_seconds: u64,
}

#[contractevent]
pub struct TimelockReductionRevoked {}

#[contractevent]
pub struct ExcessTokensSwept {
    #[topic]
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Approved {
    #[topic]
    pub from: Address,
    #[topic]
    pub spender: Address,
    pub amount: i128,
    pub expiration_ledger: u32,
}

#[contractevent]
pub struct CapIncreaseSubmitted {
    #[topic]
    pub adapter: Address,
    pub max_allocation_bps: u32,
    pub max_absolute_cap: i128,
    pub executable_at: u64,
}

#[contractevent]
pub struct CapIncreaseAccepted {
    #[topic]
    pub adapter: Address,
    pub max_allocation_bps: u32,
    pub max_absolute_cap: i128,
}

#[contractevent]
pub struct CapIncreaseRevoked {
    #[topic]
    pub adapter: Address,
}

#[contractevent]
pub struct PriceAnchorReset {
    #[topic]
    pub guardian: Address,
    pub new_anchor_price: i128,
}

#[contractevent]
pub struct AdapterForceImpaired {
    #[topic]
    pub guardian: Address,
    pub adapter: Address,
}

#[contractevent]
pub struct OtherTokenSwept {
    #[topic]
    pub token: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
pub struct AdapterRemoved {
    #[topic]
    pub curator: Address,
    pub adapter: Address,
}

#[contractevent]
pub struct IdleBufferUpdated {
    #[topic]
    pub curator: Address,
    pub idle_buffer_bps: u32,
}

#[contractevent]
pub struct FeeChangeSubmitted {
    pub new_fee_bps: u32,
    pub executable_at: u64,
}

#[contractevent]
pub struct FeeChangeAccepted {
    pub new_fee_bps: u32,
}

#[contractevent]
pub struct FeeChangeRevoked {}

#[contractevent]
pub struct MuxedDeposited {
    #[topic]
    pub user: Address,
    #[topic]
    pub vault_contract: Address,
    pub muxed_id: u64,
    pub assets: i128,
    pub shares: i128,
}

#[contractevent]
pub struct GuardianPqKeyUpdated {
    #[topic]
    pub owner: Address,
    pub key_len: u32,
}

#[contractevent]
pub struct PqEmergencyExecuted {
    #[topic]
    pub action: Symbol,
    pub nonce: u64,
}

#[contractevent]
pub struct WithdrawQueueUpdated {
    #[topic]
    pub curator: Address,
    pub length: u32,
}

#[contractevent]
pub struct DepositLimitUpdated {
    #[topic]
    pub curator: Address,
    pub limit: i128,
}

#[contractevent]
pub struct GroupCapUpdated {
    #[topic]
    pub curator: Address,
    #[topic]
    pub group: Symbol,
    pub max_group_bps: u32,
}

#[contractevent]
pub struct ForceDeallocated {
    #[topic]
    pub caller: Address,
    #[topic]
    pub adapter: Address,
    pub amount: i128,
}

#[contractevent]
pub struct OracleGuardUpdated {
    #[topic]
    pub primary_oracle: Address,
    pub asset_symbol: Symbol,
    pub min_price_1e7: i128,
    pub max_price_1e7: i128,
}

#[contractevent]
pub struct MuxedOwnerRegistered {
    #[topic]
    pub muxed_id: u64,
    #[topic]
    pub beneficiary: Address,
}

#[contractevent]
pub struct MuxedSurplusReconciled {
    #[topic]
    pub muxed_id: u64,
    #[topic]
    pub beneficiary: Address,
    pub assets: i128,
    pub shares: i128,
}

#[contractevent]
pub struct DepositQuarantined {
    #[topic]
    pub muxed_id: u64,
    pub amount: i128,
}

#[contractevent]
pub struct QuarantineClaimed {
    #[topic]
    pub muxed_id: u64,
    #[topic]
    pub recipient: Address,
    pub amount: i128,
}

#[contractevent]
pub struct GuardianSubmitted {
    #[topic]
    pub new_guardian: Address,
    pub executable_at: u64,
}

#[contractevent]
pub struct GuardianAccepted {
    #[topic]
    pub previous_guardian: Address,
    #[topic]
    pub new_guardian: Address,
}

#[contractevent]
pub struct GuardianRevoked {
    #[topic]
    pub guardian: Address,
}

#[contractevent]
pub struct SupplyQueueUpdated {
    #[topic]
    pub curator: Address,
    pub length: u32,
}

#[contractevent]
pub struct UpgradeSubmitted {
    #[topic]
    pub owner: Address,
    pub wasm_hash: BytesN<32>,
    pub executable_at: u64,
}

#[contractevent]
pub struct UpgradeAccepted {
    #[topic]
    pub owner: Address,
    pub wasm_hash: BytesN<32>,
}

#[contractevent]
pub struct UpgradeRevoked {
    #[topic]
    pub guardian: Address,
}

#[contractevent]
pub struct Burned {
    #[topic]
    pub from: Address,
    pub amount: i128,
}

#[contract]
pub struct VaneRouter;

impl VaneRouter {
    fn bump_instance(env: &Env) {
        let max_ttl = env.storage().max_ttl();
        let ext = INSTANCE_TTL_EXTEND.min(max_ttl);
        let thr = INSTANCE_TTL_THRESHOLD.min(ext);
        env.storage().instance().extend_ttl(thr, ext);
    }

    fn bump_persistent(env: &Env, key: &DataKey) {
        let max_ttl = env.storage().max_ttl();
        let ext = PERSISTENT_TTL_EXTEND.min(max_ttl);
        let thr = PERSISTENT_TTL_THRESHOLD.min(ext);
        env.storage().persistent().extend_ttl(key, thr, ext);
    }

    fn roles(env: &Env) -> Result<Roles, RouterError> {
        env.storage()
            .instance()
            .get(&DataKey::Roles)
            .ok_or(RouterError::NotInitialized)
    }

    fn asset(env: &Env) -> Result<Address, RouterError> {
        env.storage()
            .instance()
            .get(&DataKey::Asset)
            .ok_or(RouterError::NotInitialized)
    }

    fn adapters(env: &Env) -> Vec<AdapterConfig> {
        env.storage()
            .instance()
            .get(&DataKey::Adapters)
            .unwrap_or(Vec::new(env))
    }

    fn set_adapters(env: &Env, list: &Vec<AdapterConfig>) {
        env.storage().instance().set(&DataKey::Adapters, list);
    }

    fn is_paused(env: &Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::Paused)
            .unwrap_or(false)
    }

    fn deposit_limit_val(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::DepositLimit)
            .unwrap_or(0)
    }

    fn adapter_group_opt(env: &Env, adapter: &Address) -> Option<Symbol> {
        env.storage()
            .instance()
            .get(&DataKey::AdapterGroup(adapter.clone()))
    }

    fn group_cap_bps_val(env: &Env, group: &Symbol) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::GroupCapBps(group.clone()))
            .unwrap_or(0)
    }

    fn ordered_withdraw_adapters(env: &Env) -> Vec<AdapterConfig> {
        let list = Self::adapters(env);
        let queue: Vec<Address> = env
            .storage()
            .instance()
            .get(&DataKey::WithdrawQueue)
            .unwrap_or(Vec::new(env));
        if queue.is_empty() {
            return list;
        }
        let mut out = Vec::new(env);
        for qi in 0..queue.len() {
            let target = queue.get(qi).unwrap();
            for li in 0..list.len() {
                let cfg = list.get(li).unwrap();
                if cfg.adapter == target {
                    out.push_back(cfg);
                    break;
                }
            }
        }
        for li in 0..list.len() {
            let cfg = list.get(li).unwrap();
            let mut seen = false;
            for oi in 0..out.len() {
                if out.get(oi).unwrap().adapter == cfg.adapter {
                    seen = true;
                    break;
                }
            }
            if !seen {
                out.push_back(cfg);
            }
        }
        out
    }

    fn group_remaining_capacity_from_cached(
        env: &Env,
        adapter: &Address,
        total_assets: i128,
        list: &Vec<AdapterConfig>,
        cached: &[(u32, i128, u32, u32); 12],
        cached_len: usize,
    ) -> Result<i128, RouterError> {
        let Some(group) = Self::adapter_group_opt(env, adapter) else {
            return Ok(i128::MAX);
        };
        let cap_bps = Self::group_cap_bps_val(env, &group);
        if cap_bps == 0 {
            return Ok(i128::MAX);
        }
        let group_cap = total_assets
            .checked_mul(cap_bps as i128)
            .ok_or(RouterError::Overflow)?
            / BPS_DENOM;
        let mut group_used: i128 = 0;
        for pos in 0..cached_len {
            let (idx, real_assets, _, _) = cached[pos];
            let cfg = list.get(idx).unwrap();
            if let Some(g) = Self::adapter_group_opt(env, &cfg.adapter) {
                if g == group {
                    group_used = group_used
                        .checked_add(real_assets)
                        .ok_or(RouterError::Overflow)?;
                }
            }
        }
        if group_cap <= group_used {
            Ok(0)
        } else {
            Ok(group_cap - group_used)
        }
    }

    fn group_remaining_capacity_live(
        env: &Env,
        adapter: &Address,
        total_assets: i128,
    ) -> Result<i128, RouterError> {
        let Some(group) = Self::adapter_group_opt(env, adapter) else {
            return Ok(i128::MAX);
        };
        let cap_bps = Self::group_cap_bps_val(env, &group);
        if cap_bps == 0 {
            return Ok(i128::MAX);
        }
        let group_cap = total_assets
            .checked_mul(cap_bps as i128)
            .ok_or(RouterError::Overflow)?
            / BPS_DENOM;
        let list = Self::adapters(env);
        let mut group_used: i128 = 0;
        for i in 0..list.len() {
            let cfg = list.get(i).unwrap();
            if cfg.status == AdapterStatus::Active || cfg.status == AdapterStatus::WindDown {
                if let Some(g) = Self::adapter_group_opt(env, &cfg.adapter) {
                    if g == group {
                        let client = YieldAdapterClient::new(env, &cfg.adapter);
                        let bal = client.real_assets();
                        group_used = group_used.checked_add(bal).ok_or(RouterError::Overflow)?;
                    }
                }
            }
        }
        if group_cap <= group_used {
            Ok(0)
        } else {
            Ok(group_cap - group_used)
        }
    }

    fn get_shares(env: &Env, user: &Address) -> i128 {
        let key = DataKey::ShareBalance(user.clone());
        let bal: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        if bal > 0 {
            Self::bump_persistent(env, &key);
        }
        bal
    }

    fn set_shares(env: &Env, user: &Address, amount: i128) {
        let key = DataKey::ShareBalance(user.clone());
        if amount <= 0 {
            env.storage().persistent().remove(&key);
        } else {
            env.storage().persistent().set(&key, &amount);
            Self::bump_persistent(env, &key);
        }
    }

    fn get_allowance_entry(env: &Env, from: &Address, spender: &Address) -> AllowanceValue {
        let key = DataKey::Allowance(from.clone(), spender.clone());
        let val: AllowanceValue = env.storage().temporary().get(&key).unwrap_or(AllowanceValue {
            amount: 0,
            expiration_ledger: 0,
        });
        if val.amount > 0 && val.expiration_ledger >= env.ledger().sequence() {
            val
        } else {
            AllowanceValue {
                amount: 0,
                expiration_ledger: 0,
            }
        }
    }

    fn set_allowance_entry(
        env: &Env,
        from: &Address,
        spender: &Address,
        amount: i128,
        expiration_ledger: u32,
    ) {
        let key = DataKey::Allowance(from.clone(), spender.clone());
        let current = env.ledger().sequence();
        if amount <= 0 || expiration_ledger < current {
            env.storage().temporary().remove(&key);
        } else {
            let max_ttl = env.storage().max_ttl();
            let live_for = expiration_ledger
                .saturating_sub(current)
                .saturating_add(1)
                .min(max_ttl);
            env.storage().temporary().set(
                &key,
                &AllowanceValue {
                    amount,
                    expiration_ledger,
                },
            );
            env.storage().temporary().extend_ttl(&key, live_for, live_for);
        }
    }

    fn current_locked_profit(env: &Env) -> i128 {
        let locked: i128 = env
            .storage()
            .instance()
            .get(&DataKey::LockedProfit)
            .unwrap_or(0);
        if locked <= 0 {
            return 0;
        }
        let last_ts: u64 = env
            .storage()
            .instance()
            .get(&DataKey::LastProfitReportTs)
            .unwrap_or(0);
        let end_ts: u64 = env
            .storage()
            .instance()
            .get(&DataKey::ProfitUnlockEndTs)
            .unwrap_or(0);
        let now = env.ledger().timestamp();
        if end_ts <= now || end_ts <= last_ts {
            return 0;
        }
        if now <= last_ts {
            return locked;
        }
        let remaining = (end_ts - now) as i128;
        let duration = (end_ts - last_ts) as i128;
        locked.checked_mul(remaining).unwrap_or(0) / duration
    }

    fn set_last_accounted(env: &Env, val: i128) {
        let clamped = if val < 0 { 0 } else { val };
        env.storage()
            .instance()
            .set(&DataKey::LastAccountedTotalAssets, &clamped);
    }

    fn adjust_last_accounted(env: &Env, delta: i128) -> Result<(), RouterError> {
        let prev: i128 = env
            .storage()
            .instance()
            .get(&DataKey::LastAccountedTotalAssets)
            .unwrap_or(0);
        let next = if delta >= 0 {
            prev.checked_add(delta).ok_or(RouterError::Overflow)?
        } else {
            let sub = delta.checked_neg().ok_or(RouterError::Overflow)?;
            if prev > sub {
                prev - sub
            } else {
                0
            }
        };
        Self::set_last_accounted(env, next);
        Ok(())
    }

    /// Lowers the accounted total to `total` and lets locked profit absorb the loss first. A higher `total` is left
    /// for the next harvest, which locks the gain so nobody can deposit just ahead of it.
    fn settle_loss(env: &Env, total: i128) -> i128 {
        let s = env.storage().instance();
        let loss = s
            .get(&DataKey::LastAccountedTotalAssets)
            .unwrap_or(0i128)
            .saturating_sub(total);
        if loss <= 0 {
            return 0;
        }
        let locked = Self::current_locked_profit(env);
        if locked > 0 {
            s.set(&DataKey::LockedProfit, &(locked - loss).max(0));
            s.set(&DataKey::LastProfitReportTs, &env.ledger().timestamp());
        }
        Self::set_last_accounted(env, total);
        loss
    }

    /// Cash plus every venue that answers. Isolating a venue must work while another one is down too.
    fn readable_total_assets(env: &Env) -> Result<i128, RouterError> {
        let mut total = Self::idle_balance(env)?;
        for cfg in Self::adapters(env).iter() {
            if cfg.status == AdapterStatus::Active || cfg.status == AdapterStatus::WindDown {
                if let Ok(Ok(bal)) = YieldAdapterClient::new(env, &cfg.adapter).try_real_assets() {
                    total = total.checked_add(bal).ok_or(RouterError::Overflow)?;
                }
            }
        }
        Ok(total)
    }

    /// Pulls cash from the venues until the vault holds `need`. The second pass asks for 5% extra to cover a
    /// venue that paid short; what is left over stays in the vault as cash.
    fn pull_from_venues(env: &Env, need: i128) -> Result<(), RouterError> {
        let mut shortfall = need - Self::idle_balance(env)?;
        if shortfall <= 0 {
            return Ok(());
        }
        let list = Self::ordered_withdraw_adapters(env);
        for pass in 0..2i128 {
            for cfg in list.iter() {
                if shortfall <= 0 {
                    return Ok(());
                }
                if cfg.status != AdapterStatus::Active && cfg.status != AdapterStatus::WindDown {
                    continue;
                }
                let client = YieldAdapterClient::new(env, &cfg.adapter);
                let Ok(Ok(adapter_bal)) = client.try_real_assets() else {
                    continue;
                };
                if adapter_bal <= 0 {
                    continue;
                }
                let bal_before = Self::raw_token_balance(env)?;
                let ask = shortfall + pass * (shortfall / 20 + 1);
                if client.try_withdraw(&adapter_bal.min(ask)).is_err() {
                    continue;
                }
                let got = Self::raw_token_balance(env)?
                    .checked_sub(bal_before)
                    .ok_or(RouterError::Overflow)?;
                Self::add_tracked_idle(env, got)?;
                shortfall -= got;
            }
        }
        if shortfall > 0 {
            return Err(RouterError::InsufficientLiquidity);
        }
        Ok(())
    }

    fn effective_total_assets(env: &Env) -> Result<i128, RouterError> {
        let raw = Self::compute_total_assets(env)?;
        let locked = Self::current_locked_profit(env);
        if locked >= raw {
            Ok(0)
        } else {
            Ok(raw - locked)
        }
    }

    fn move_shares(
        env: &Env,
        from: &Address,
        to: &Address,
        amount: i128,
    ) -> Result<(), RouterError> {
        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let from_bal = Self::get_shares(env, from);
        if amount > from_bal {
            return Err(RouterError::InsufficientShares);
        }
        if from == to {
            return Ok(());
        }
        let from_pending = Self::get_pending_redeem(env, from);
        let from_total = from_bal
            .checked_add(from_pending)
            .ok_or(RouterError::Overflow)?;
        let from_cb = Self::get_cost_basis(env, from);
        if from_cb > 0 && from_total > 0 {
            let cb_move = if amount >= from_total {
                from_cb
            } else {
                from_cb
                    .checked_mul(amount)
                    .ok_or(RouterError::Overflow)?
                    / from_total
            };
            if cb_move > 0 {
                let next_from_cb = if from_cb > cb_move { from_cb - cb_move } else { 0 };
                Self::set_cost_basis(env, from, next_from_cb);
                Self::add_cost_basis(env, to, cb_move)?;
            }
        }
        let next_from = from_bal.checked_sub(amount).ok_or(RouterError::Overflow)?;
        let to_bal = Self::get_shares(env, to);
        let next_to = to_bal.checked_add(amount).ok_or(RouterError::Overflow)?;
        Self::set_shares(env, from, next_from);
        Self::set_shares(env, to, next_to);
        Ok(())
    }

    fn get_pending_redeem(env: &Env, user: &Address) -> i128 {
        let key = DataKey::PendingRedeem(user.clone());
        let bal: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        if bal > 0 {
            Self::bump_persistent(env, &key);
        }
        bal
    }

    fn set_pending_redeem(env: &Env, user: &Address, amount: i128) {
        let key = DataKey::PendingRedeem(user.clone());
        if amount <= 0 {
            env.storage().persistent().remove(&key);
        } else {
            env.storage().persistent().set(&key, &amount);
            Self::bump_persistent(env, &key);
        }
    }

    fn get_cost_basis(env: &Env, user: &Address) -> i128 {
        let key = DataKey::UserCostBasis(user.clone());
        let bal: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        if bal > 0 {
            Self::bump_persistent(env, &key);
        }
        bal
    }

    fn set_cost_basis(env: &Env, user: &Address, amount: i128) {
        let key = DataKey::UserCostBasis(user.clone());
        if amount <= 0 {
            env.storage().persistent().remove(&key);
        } else {
            env.storage().persistent().set(&key, &amount);
            Self::bump_persistent(env, &key);
        }
    }

    fn add_cost_basis(env: &Env, user: &Address, delta: i128) -> Result<(), RouterError> {
        if delta <= 0 {
            return Ok(());
        }
        let prev = Self::get_cost_basis(env, user);
        let next = prev.checked_add(delta).ok_or(RouterError::Overflow)?;
        Self::set_cost_basis(env, user, next);
        Ok(())
    }

    fn reduce_cost_basis_proportional(
        env: &Env,
        user: &Address,
        burned_shares: i128,
        total_user_shares_before: i128,
    ) -> Result<(), RouterError> {
        let prev = Self::get_cost_basis(env, user);
        if prev <= 0 || burned_shares <= 0 || total_user_shares_before <= 0 {
            return Ok(());
        }
        if burned_shares >= total_user_shares_before {
            Self::set_cost_basis(env, user, 0);
            return Ok(());
        }
        let reduction = prev
            .checked_mul(burned_shares)
            .ok_or(RouterError::Overflow)?
            / total_user_shares_before;
        let next = if prev > reduction { prev - reduction } else { 0 };
        Self::set_cost_basis(env, user, next);
        Ok(())
    }

    fn idle_balance(env: &Env) -> Result<i128, RouterError> {
        let tracked: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TrackedIdleAssets)
            .unwrap_or(0);
        Ok(tracked)
    }

    fn raw_token_balance(env: &Env) -> Result<i128, RouterError> {
        let asset = Self::asset(env)?;
        let client = token::Client::new(env, &asset);
        Ok(client.balance(&env.current_contract_address()))
    }

    fn quarantine_total_val(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::QuarantineTotal)
            .unwrap_or(0)
    }

    fn scale_price_to_1e7(price: i128, decimals: u32) -> Result<i128, RouterError> {
        if price <= 0 {
            return Err(RouterError::OracleStale);
        }
        if decimals == 7 {
            return Ok(price);
        }
        if decimals > 7 {
            let exp = decimals - 7;
            if exp > 18 {
                return Err(RouterError::Overflow);
            }
            let div = 10i128.pow(exp);
            Ok(price / div)
        } else {
            let exp = 7 - decimals;
            if exp > 18 {
                return Err(RouterError::Overflow);
            }
            let mul = 10i128.pow(exp);
            price.checked_mul(mul).ok_or(RouterError::Overflow)
        }
    }

    fn eval_oracle_health(env: &Env, cfg: &OracleGuardConfig) -> Result<OracleHealth, RouterError> {
        let primary = ReflectorClient::new(env, &cfg.primary_oracle);
        let dec = primary.decimals();
        let asset = OracleAsset::Other(cfg.asset_symbol.clone());
        let spot = primary
            .lastprice(&asset)
            .ok_or(RouterError::OracleStale)?;
        let spot_1e7 = Self::scale_price_to_1e7(spot.price, dec)?;
        let now = env.ledger().timestamp();
        if now.saturating_sub(spot.timestamp) > cfg.max_staleness_secs {
            return Err(RouterError::OracleStale);
        }
        if spot_1e7 < cfg.min_price_1e7 || spot_1e7 > cfg.max_price_1e7 {
            return Err(RouterError::OracleDepeg);
        }

        let twap_1e7 = match primary.prices(&asset, &5u32) {
            Some(list) if !list.is_empty() => {
                let mut sum: i128 = 0;
                let mut cnt: i128 = 0;
                for i in 0..list.len() {
                    let item = list.get(i).unwrap();
                    if item.price > 0 {
                        sum = sum
                            .checked_add(Self::scale_price_to_1e7(item.price, dec)?)
                            .ok_or(RouterError::Overflow)?;
                        cnt += 1;
                    }
                }
                if cnt > 0 {
                    sum / cnt
                } else {
                    spot_1e7
                }
            }
            _ => spot_1e7,
        };

        if twap_1e7 <= 0 {
            return Err(RouterError::OracleStale);
        }
        let twap_diff = (spot_1e7 - twap_1e7).abs();
        let twap_dev_bps = twap_diff
            .checked_mul(BPS_DENOM)
            .ok_or(RouterError::Overflow)?
            / twap_1e7;
        if twap_dev_bps > cfg.max_twap_deviation_bps as i128 {
            return Err(RouterError::OracleDivergence);
        }

        if let Some(sec_addr) = cfg.secondary_oracle.clone() {
            let sec = ReflectorClient::new(env, &sec_addr);
            let sec_dec = sec.decimals();
            let sec_spot = sec
                .lastprice(&asset)
                .ok_or(RouterError::OracleStale)?;
            if now.saturating_sub(sec_spot.timestamp) > cfg.max_staleness_secs {
                return Err(RouterError::OracleStale);
            }
            let sec_1e7 = Self::scale_price_to_1e7(sec_spot.price, sec_dec)?;
            if sec_1e7 < cfg.min_price_1e7 || sec_1e7 > cfg.max_price_1e7 {
                return Err(RouterError::OracleDepeg);
            }
            let cross_diff = (spot_1e7 - sec_1e7).abs();
            let cross_bps = cross_diff
                .checked_mul(BPS_DENOM)
                .ok_or(RouterError::Overflow)?
                / spot_1e7;
            if cross_bps > cfg.max_oracle_divergence_bps as i128 {
                return Err(RouterError::OracleDivergence);
            }
        }

        Ok(OracleHealth {
            spot_price_1e7: spot_1e7,
            twap_price_1e7: twap_1e7,
            timestamp: spot.timestamp,
            healthy: true,
        })
    }

    fn assert_oracle_healthy(env: &Env) -> Result<(), RouterError> {
        let cfg: Option<OracleGuardConfig> = env.storage().instance().get(&DataKey::OracleGuard);
        if let Some(c) = cfg {
            let _ = Self::eval_oracle_health(env, &c)?;
        }
        Ok(())
    }

    fn add_tracked_idle(env: &Env, delta: i128) -> Result<(), RouterError> {
        if delta < 0 {
            return Err(RouterError::InvalidAmount);
        }
        if delta == 0 {
            return Ok(());
        }
        let prev: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TrackedIdleAssets)
            .unwrap_or(0);
        let next = prev.checked_add(delta).ok_or(RouterError::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::TrackedIdleAssets, &next);
        Ok(())
    }

    fn sub_tracked_idle(env: &Env, delta: i128) -> Result<(), RouterError> {
        if delta < 0 {
            return Err(RouterError::InvalidAmount);
        }
        if delta == 0 {
            return Ok(());
        }
        let prev: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TrackedIdleAssets)
            .unwrap_or(0);
        let next = prev
            .checked_sub(delta)
            .ok_or(RouterError::InsufficientLiquidity)?;
        env.storage()
            .instance()
            .set(&DataKey::TrackedIdleAssets, &next);
        Ok(())
    }

    fn require_not_reentrant(env: &Env) -> Result<(), RouterError> {
        let locked: bool = env
            .storage()
            .instance()
            .get(&DataKey::ReentrancyLock)
            .unwrap_or(false);
        if locked {
            return Err(RouterError::Reentrancy);
        }
        Ok(())
    }

    fn run_nonreentrant<T, F: FnOnce() -> Result<T, RouterError>>(
        env: &Env,
        f: F,
    ) -> Result<T, RouterError> {
        let locked: bool = env
            .storage()
            .instance()
            .get(&DataKey::ReentrancyLock)
            .unwrap_or(false);
        if locked {
            return Err(RouterError::Reentrancy);
        }
        env.storage().instance().set(&DataKey::ReentrancyLock, &true);
        let res = f();
        env.storage()
            .instance()
            .set(&DataKey::ReentrancyLock, &false);
        res
    }

    fn verify_price_within_anchor(
        env: &Env,
        total_assets: i128,
        total_shares: i128,
    ) -> Result<(), RouterError> {
        if total_shares == 0 {
            return Ok(());
        }
        let current_price = Self::compute_share_price(total_assets, total_shares)?;
        let anchor: i128 = env
            .storage()
            .instance()
            .get(&DataKey::AnchorSharePrice)
            .unwrap_or(SCALE);
        let max_dev_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::MaxPriceDeviationBps)
            .unwrap_or(500);
        if current_price <= 0 || anchor <= 0 {
            return Err(RouterError::PriceDeviationExceeded);
        }
        let diff = if current_price >= anchor {
            current_price - anchor
        } else {
            anchor - current_price
        };
        let dev_bps = diff
            .checked_mul(BPS_DENOM)
            .ok_or(RouterError::Overflow)?
            / anchor;
        if dev_bps > max_dev_bps as i128 {
            return Err(RouterError::PriceDeviationExceeded);
        }
        Ok(())
    }

    /// Computes live NAV across idle vault balance + non-impaired adapters.
    /// Impaired/Removed adapters are explicitly excluded from active NAV (safe offboarding).
    fn compute_total_assets(env: &Env) -> Result<i128, RouterError> {
        let mut total = Self::idle_balance(env)?;
        let list = Self::adapters(env);
        for i in 0..list.len() {
            let cfg = list.get(i).unwrap();
            if cfg.status == AdapterStatus::Active || cfg.status == AdapterStatus::WindDown {
                let client = YieldAdapterClient::new(env, &cfg.adapter);
                let adapter_assets = client.real_assets();
                total = total
                    .checked_add(adapter_assets)
                    .ok_or(RouterError::Overflow)?;
            }
        }
        Ok(total)
    }

    fn compute_share_price(total_assets: i128, total_shares: i128) -> Result<i128, RouterError> {
        let num = total_assets
            .checked_add(VIRTUAL_OFFSET)
            .and_then(|v| v.checked_mul(SCALE))
            .ok_or(RouterError::Overflow)?;
        let den = total_shares
            .checked_add(VIRTUAL_OFFSET)
            .ok_or(RouterError::Overflow)?;
        Ok(num / den)
    }

    fn shares_for(
        assets: i128,
        total_assets: i128,
        total_shares: i128,
    ) -> Result<i128, RouterError> {
        let num = assets
            .checked_mul(
                total_shares
                    .checked_add(VIRTUAL_OFFSET)
                    .ok_or(RouterError::Overflow)?,
            )
            .ok_or(RouterError::Overflow)?;
        let den = total_assets
            .checked_add(VIRTUAL_OFFSET)
            .ok_or(RouterError::Overflow)?;
        Ok(num / den)
    }

    fn assets_for(
        shares: i128,
        total_assets: i128,
        total_shares: i128,
    ) -> Result<i128, RouterError> {
        let num = shares
            .checked_mul(
                total_assets
                    .checked_add(VIRTUAL_OFFSET)
                    .ok_or(RouterError::Overflow)?,
            )
            .ok_or(RouterError::Overflow)?;
        let den = total_shares
            .checked_add(VIRTUAL_OFFSET)
            .ok_or(RouterError::Overflow)?;
        // Below a price of 1 the virtual offset would promise the last holder more than the vault has.
        Ok((num / den).min(total_assets))
    }

    fn div_ceil_pos(num: i128, den: i128) -> Result<i128, RouterError> {
        if num <= 0 || den <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let adjusted = num
            .checked_add(den - 1)
            .ok_or(RouterError::Overflow)?;
        Ok(adjusted / den)
    }

    fn convert_to_shares_ceil(
        assets: i128,
        total_assets: i128,
        total_shares: i128,
    ) -> Result<i128, RouterError> {
        let num = assets
            .checked_mul(
                total_shares
                    .checked_add(VIRTUAL_OFFSET)
                    .ok_or(RouterError::Overflow)?,
            )
            .ok_or(RouterError::Overflow)?;
        let den = total_assets
            .checked_add(VIRTUAL_OFFSET)
            .ok_or(RouterError::Overflow)?;
        Self::div_ceil_pos(num, den)
    }

    fn convert_to_assets_ceil(
        shares: i128,
        total_assets: i128,
        total_shares: i128,
    ) -> Result<i128, RouterError> {
        let num = shares
            .checked_mul(
                total_assets
                    .checked_add(VIRTUAL_OFFSET)
                    .ok_or(RouterError::Overflow)?,
            )
            .ok_or(RouterError::Overflow)?;
        let den = total_shares
            .checked_add(VIRTUAL_OFFSET)
            .ok_or(RouterError::Overflow)?;
        Self::div_ceil_pos(num, den)
    }

    /// Computes max deployable capacity for an adapter under both relative and absolute caps.
    fn dynamic_effective_cap(
        cfg: &AdapterConfig,
        util_bps: u32,
        total_assets: i128,
    ) -> Result<i128, RouterError> {
        if cfg.status != AdapterStatus::Active
            || cfg.max_allocation_bps == 0
            || cfg.max_absolute_cap <= 0
            || util_bps > cfg.max_util_bps
        {
            return Ok(0);
        }
        let rel_cap = total_assets
            .checked_mul(cfg.max_allocation_bps as i128)
            .ok_or(RouterError::Overflow)?
            / BPS_DENOM;
        let hard_cap = if rel_cap < cfg.max_absolute_cap {
            rel_cap
        } else {
            cfg.max_absolute_cap
        };
        let kink_bps = (cfg.max_util_bps as u64 * 75) / 100;
        let taper_bps: i128 = if (util_bps as u64) <= kink_bps {
            BPS_DENOM
        } else {
            let span = (cfg.max_util_bps as u64).saturating_sub(kink_bps).max(1);
            let headroom = (cfg.max_util_bps as u64).saturating_sub(util_bps as u64);
            2_000 + ((8_000 * headroom) / span) as i128
        };
        Ok(hard_cap
            .checked_mul(taper_bps)
            .ok_or(RouterError::Overflow)?
            / BPS_DENOM)
    }

    fn adapter_remaining_capacity(
        env: &Env,
        cfg: &AdapterConfig,
        total_assets: i128,
    ) -> Result<i128, RouterError> {
        let client = YieldAdapterClient::new(env, &cfg.adapter);
        let m = client.metrics();
        let effective_cap = Self::dynamic_effective_cap(cfg, m.utilization_bps, total_assets)?;
        if effective_cap <= m.real_assets {
            Ok(0)
        } else {
            Ok(effective_cap - m.real_assets)
        }
    }

    /// Risk-adjusted score: favors higher APY while penalizing elevated risk tiers.
    /// Tier 1 (Low): 100% APY weight; Tier 2 (Moderate): 85%; Tier 3 (Elevated): 70%.
    fn risk_adjusted_score(apy_bps: u32, risk_tier: u32) -> i128 {
        let weight = match risk_tier {
            1 => 100,
            2 => 85,
            _ => 70,
        };
        (apy_bps as i128) * weight
    }

    /// Deposits `amount` into the venue, withdraws the vault's whole position, measures what came back,
    /// then rolls everything back. Returns recovered / claimed in bps; any failure to exit counts as 0.
    fn rehearse_exit(env: &Env, adapter: &Address, amount: i128) -> Result<u32, RouterError> {
        if amount > 0 {
            Self::authorize_token_transfer(env, &Self::asset(env)?, adapter, amount);
        }
        // An error raised inside the venue can surface with its own code. The one-time salt tells the
        // adapter's measurement apart from a code the venue made up.
        let salt = env.prng().gen_range::<u64>(1..=0x1_FFFF) as u32;
        Ok(
            match YieldAdapterClient::new(env, adapter).try_rehearse_exit(&amount, &salt) {
                Err(Ok(e))
                    if e.is_type(ScErrorType::Contract)
                        && e.get_code() >> REHEARSAL_BPS_BITS == salt =>
                {
                    let bps = e.get_code() & ((1 << REHEARSAL_BPS_BITS) - 1);
                    if bps <= BPS_DENOM as u32 {
                        bps
                    } else {
                        0
                    }
                }
                _ => 0,
            },
        )
    }

    /// True when the venue may receive `amount`: the guard is off, or the rehearsed exit clears the floor.
    fn exit_is_proven(env: &Env, adapter: &Address, amount: i128) -> Result<bool, RouterError> {
        let required_bps = Self::min_exit_bps(env.clone());
        if required_bps == 0 {
            return Ok(true);
        }
        let recovered_bps = Self::rehearse_exit(env, adapter, amount)?;
        if recovered_bps >= required_bps {
            return Ok(true);
        }
        env.storage().temporary().set(
            &DataKey::ExitRefusedAt(adapter.clone()),
            &env.ledger().timestamp(),
        );
        ExitRefused {
            adapter: adapter.clone(),
            amount,
            recovered_bps,
            required_bps,
        }
        .publish(env);
        Ok(false)
    }

    fn exit_recently_refused(env: &Env, adapter: &Address) -> bool {
        let at: Option<u64> = env
            .storage()
            .temporary()
            .get(&DataKey::ExitRefusedAt(adapter.clone()));
        at.is_some_and(|t| env.ledger().timestamp() < t + EXIT_RETRY_SECS)
    }

    /// Values only the venues that still answer. Errors unless at least one venue is unreadable, so this
    /// path cannot be used to skip a normal harvest and its fee.
    fn degraded_total_assets(env: &Env) -> Result<i128, RouterError> {
        let mut total = Self::idle_balance(env)?;
        let mut degraded = false;
        for cfg in Self::adapters(env).iter() {
            if cfg.status != AdapterStatus::Active && cfg.status != AdapterStatus::WindDown {
                continue;
            }
            let client = YieldAdapterClient::new(env, &cfg.adapter);
            let accrued = matches!(client.try_accrue_yield(), Ok(Ok(_)));
            match client.try_metrics() {
                Ok(Ok(m)) if accrued => {
                    total = total
                        .checked_add(m.real_assets)
                        .ok_or(RouterError::Overflow)?;
                }
                _ => degraded = true,
            }
        }
        if !degraded {
            return Err(RouterError::VaultNotDegraded);
        }
        Ok(total)
    }

    fn authorize_token_transfer(env: &Env, asset: &Address, to: &Address, amount: i128) {
        let from = env.current_contract_address();
        env.authorize_as_current_contract(vec![
            env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: asset.clone(),
                    fn_name: Symbol::new(env, "transfer"),
                    args: (from, to.clone(), amount).into_val(env),
                },
                sub_invocations: vec![env],
            }),
        ]);
    }

    /// Routes idle liquidity above `idle_buffer_bps` into eligible active adapters ordered by risk-adjusted score.
    /// Uses pre-fetched metrics from `internal_harvest` and bounds hops to `max_hops` for Mainnet CPU budget safety.
    fn auto_route_idle(
        env: &Env,
        total_assets: i128,
        cached: &[(u32, i128, u32, u32); 12],
        cached_len: usize,
        max_hops: u32,
        only: Option<(Address, i128)>,
    ) -> Result<u32, RouterError> {
        // Rehearsing several venues does not fit one transaction. With the exit guard on, each call funds the
        // one venue that can take the most, so later deposits fill the others (score breaks ties).
        // A supply queue limits this to the venues in it: the curator leaves out any venue whose rehearsal
        // is too heavy to run inside a deposit. Those are funded through `route_to`.
        let pick_one = only.is_none() && Self::min_exit_bps(env.clone()) > 0;
        let mut best_room: i128 = 0;
        let idle = Self::idle_balance(env)?;
        let buffer_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::IdleBufferBps)
            .unwrap_or(1_000);
        let target_buffer = total_assets
            .checked_mul(buffer_bps as i128)
            .ok_or(RouterError::Overflow)?
            / BPS_DENOM;

        if idle <= target_buffer || max_hops == 0 {
            return Ok(0);
        }
        let anchored = Self::anchor_first_total_assets(env, total_assets);
        let cap_basis = if anchored > 0 && anchored < total_assets {
            anchored
        } else {
            total_assets
        };
        let mut to_deploy = idle - target_buffer;
        if let Some((_, max_amount)) = &only {
            to_deploy = to_deploy.min(*max_amount);
        }
        if to_deploy < MIN_ROUTE_AMOUNT {
            return Ok(0);
        }
        let list = Self::adapters(env);
        let mut routed_count: u32 = 0;

        // Compute remaining dynamic capacity and risk+headroom weight in-memory (0 extra metrics() calls)
        let mut cached_mut = *cached;
        // (list_idx, cached_pos, remaining_adapter_cap, score_or_weight)
        let mut candidates: [(u32, usize, i128, i128); 12] = [(0, 0, 0, -1); 12];
        let mut cand_len: usize = 0;
        let supply_queue: Vec<Address> = env
            .storage()
            .instance()
            .get(&DataKey::SupplyQueue)
            .unwrap_or_else(|| Vec::new(env));
        let sq_len = supply_queue.len();
        for pos in 0..cached_len {
            let (idx, real_assets, apy_bps, util_bps) = cached_mut[pos];
            let cfg = list.get(idx).unwrap();
            // WindDown venues are listed only so their balance counts towards the group cap.
            if cfg.status != AdapterStatus::Active
                || matches!(&only, Some((adapter, _)) if *adapter != cfg.adapter)
            {
                continue;
            }
            let effective_cap = Self::dynamic_effective_cap(&cfg, util_bps, cap_basis)?;
            if effective_cap <= real_assets {
                continue;
            }
            let adapter_cap = effective_cap - real_assets;
            let group_cap = Self::group_remaining_capacity_from_cached(
                env,
                &cfg.adapter,
                cap_basis,
                &list,
                &cached_mut,
                cached_len,
            )?;
            let cap = if adapter_cap < group_cap {
                adapter_cap
            } else {
                group_cap
            };
            if cap < MIN_ROUTE_AMOUNT {
                continue;
            }
            let base_score = Self::risk_adjusted_score(apy_bps, cfg.risk_tier);
            let headroom = (BPS_DENOM - util_bps as i128).max(1);
            let mut score = (base_score * headroom) / BPS_DENOM;
            if score <= 0 {
                score = 1;
            }
            if sq_len > 0 {
                if pick_one && !supply_queue.contains(&cfg.adapter) {
                    continue;
                }
                for r in 0..sq_len {
                    if supply_queue.get(r).unwrap() == cfg.adapter {
                        score = ((sq_len - r) as i128) * 1_000_000_000i128 + base_score;
                        break;
                    }
                }
            }
            if pick_one {
                let room = cap.min(to_deploy);
                if (room, score) <= (best_room, candidates[0].3)
                    || Self::exit_recently_refused(env, &cfg.adapter)
                {
                    continue;
                }
                best_room = room;
                cand_len = 0;
            }
            candidates[cand_len] = (idx, pos, adapter_cap, score);
            cand_len += 1;
        }

        let asset = Self::asset(env)?;
        let mut cur_bal = Self::raw_token_balance(env)?;
        if sq_len > 0 {
            let mut used: [bool; 12] = [false; 12];
            while to_deploy >= MIN_ROUTE_AMOUNT && routed_count < max_hops {
                let mut best_pos: Option<usize> = None;
                let mut best_score: i128 = -1;
                for pos in 0..cand_len {
                    if !used[pos] && candidates[pos].3 > best_score {
                        best_score = candidates[pos].3;
                        best_pos = Some(pos);
                    }
                }
                let Some(pos) = best_pos else {
                    break;
                };
                used[pos] = true;
                let (idx, c_pos, best_cap, _) = candidates[pos];
                let cfg = list.get(idx).unwrap();
                let group_cap = Self::group_remaining_capacity_from_cached(
                    env,
                    &cfg.adapter,
                    cap_basis,
                    &list,
                    &cached_mut,
                    cached_len,
                )?;
                let cap = best_cap.min(group_cap);
                let deploy_now = to_deploy.min(cap);
                if deploy_now >= MIN_ROUTE_AMOUNT {
                    if !Self::exit_is_proven(env, &cfg.adapter, deploy_now)? {
                        continue;
                    }
                    Self::authorize_token_transfer(env, &asset, &cfg.adapter, deploy_now);
                    let client = YieldAdapterClient::new(env, &cfg.adapter);
                    if !matches!(client.try_deposit(&deploy_now), Ok(Ok(_))) {
                        continue;
                    }
                    let bal_after = Self::raw_token_balance(env)?;
                    let spent = cur_bal
                        .checked_sub(bal_after)
                        .ok_or(RouterError::Overflow)?;
                    cur_bal = bal_after;
                    Self::sub_tracked_idle(env, spent)?;
                    cached_mut[c_pos].1 += deploy_now;
                    to_deploy -= deploy_now;
                    routed_count += 1;
                }
            }
        } else {
            // Dynamic proportional water-filling across all eligible active venues (in-memory plan -> 1 CPI/venue)
            // Sort candidates descending by weight so highest-conviction venues are prioritized within max_hops
            for i in 0..cand_len {
                for j in (i + 1)..cand_len {
                    if candidates[j].3 > candidates[i].3 {
                        candidates.swap(i, j);
                    }
                }
            }
            let active_len = cand_len.min(max_hops as usize);
            let mut planned: [i128; 12] = [0; 12];
            for _pass in 0..3 {
                if to_deploy <= 0 {
                    break;
                }
                let mut sum_weights: i128 = 0;
                for pos in 0..active_len {
                    if candidates[pos].2 > 0 {
                        sum_weights = sum_weights
                            .checked_add(candidates[pos].3)
                            .ok_or(RouterError::Overflow)?;
                    }
                }
                if sum_weights <= 0 {
                    break;
                }
                let pass_budget = to_deploy;
                let mut planned_this_pass: i128 = 0;
                for pos in 0..active_len {
                    if to_deploy <= 0 {
                        break;
                    }
                    let (idx, c_pos, rem_adapter_cap, weight) = candidates[pos];
                    if rem_adapter_cap <= 0 || weight <= 0 {
                        continue;
                    }
                    let cfg = list.get(idx).unwrap();
                    let group_cap = Self::group_remaining_capacity_from_cached(
                        env,
                        &cfg.adapter,
                        cap_basis,
                        &list,
                        &cached_mut,
                        cached_len,
                    )?;
                    let max_here = rem_adapter_cap.min(group_cap).min(to_deploy);
                    if max_here <= 0 {
                        candidates[pos].2 = 0;
                        continue;
                    }
                    let mut share = (pass_budget * weight) / sum_weights;
                    if share <= 0 {
                        share = max_here;
                    }
                    let add = share.min(max_here);
                    if add > 0 {
                        planned[pos] += add;
                        candidates[pos].2 = rem_adapter_cap - add;
                        cached_mut[c_pos].1 += add;
                        to_deploy -= add;
                        planned_this_pass += add;
                    }
                }
                if planned_this_pass == 0 {
                    break;
                }
            }
            for pos in 0..active_len {
                let deploy_now = planned[pos];
                if deploy_now >= MIN_ROUTE_AMOUNT {
                    let cfg = list.get(candidates[pos].0).unwrap();
                    if !Self::exit_is_proven(env, &cfg.adapter, deploy_now)? {
                        continue;
                    }
                    Self::authorize_token_transfer(env, &asset, &cfg.adapter, deploy_now);
                    let client = YieldAdapterClient::new(env, &cfg.adapter);
                    if !matches!(client.try_deposit(&deploy_now), Ok(Ok(_))) {
                        continue;
                    }
                    let bal_after = Self::raw_token_balance(env)?;
                    let spent = cur_bal
                        .checked_sub(bal_after)
                        .ok_or(RouterError::Overflow)?;
                    cur_bal = bal_after;
                    Self::sub_tracked_idle(env, spent)?;
                    routed_count += 1;
                }
            }
        }
        Ok(routed_count)
    }

    fn internal_harvest(
        env: &Env,
    ) -> Result<(i128, i128, i128, i128, [(u32, i128, u32, u32); 12], usize), RouterError> {
        let list = Self::adapters(env);
        let mut reported_yield: i128 = 0;
        let mut adapter_total: i128 = 0;
        let mut cached: [(u32, i128, u32, u32); 12] = [(0, 0, 0, 0); 12];
        let mut cached_len: usize = 0;

        for i in 0..list.len() {
            let cfg = list.get(i).unwrap();
            if cfg.status == AdapterStatus::Active || cfg.status == AdapterStatus::WindDown {
                let client = YieldAdapterClient::new(env, &cfg.adapter);
                let gain = client.accrue_yield();
                if gain > 0 {
                    reported_yield = reported_yield
                        .checked_add(gain)
                        .ok_or(RouterError::Overflow)?;
                }
                let m = client.metrics();
                let bal = m.real_assets;
                adapter_total = adapter_total
                    .checked_add(bal)
                    .ok_or(RouterError::Overflow)?;
                if cached_len < 12 {
                    cached[cached_len] = (i, bal, m.apy_bps, m.utilization_bps);
                    cached_len += 1;
                }
            }
        }

        let raw_total_assets = Self::idle_balance(env)?
            .checked_add(adapter_total)
            .ok_or(RouterError::Overflow)?;
        Self::anchor_first_total_assets(env, raw_total_assets);
        let last_accounted: i128 = env
            .storage()
            .instance()
            .get(&DataKey::LastAccountedTotalAssets)
            .unwrap_or(0);
        let nav_delta = if raw_total_assets > last_accounted {
            raw_total_assets - last_accounted
        } else {
            0
        };
        let _ = reported_yield;
        let realized_total = nav_delta;
        Self::settle_loss(env, raw_total_assets);
        Self::set_last_accounted(env, raw_total_assets);

        // Morpho Vault V2 maxRate: cap yield velocity per second when enabled
        let max_rate_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::MaxRateBps)
            .unwrap_or(0);
        let now_ts = env.ledger().timestamp();
        let mut rate_excess: i128 = 0;
        let mut rate_dur: u64 = 0;
        if max_rate_bps > 0 && last_accounted > 0 && realized_total > 0 {
            let last_ts: u64 = env
                .storage()
                .instance()
                .get(&DataKey::LastRateAccrualTs)
                .unwrap_or(now_ts);
            let elapsed = now_ts.saturating_sub(last_ts);
            let max_allowed_gain = last_accounted
                .checked_mul(max_rate_bps as i128)
                .ok_or(RouterError::Overflow)?
                .checked_mul(elapsed as i128)
                .ok_or(RouterError::Overflow)?
                / (BPS_DENOM * SECONDS_PER_YEAR);
            if realized_total > max_allowed_gain {
                rate_excess = realized_total - max_allowed_gain;
                let denom = last_accounted
                    .checked_mul(max_rate_bps as i128)
                    .ok_or(RouterError::Overflow)?;
                let needed_secs = if denom > 0 {
                    (rate_excess
                        .checked_mul(BPS_DENOM * SECONDS_PER_YEAR)
                        .ok_or(RouterError::Overflow)?
                        / denom) as u64
                } else {
                    3_600
                };
                rate_dur = needed_secs.clamp(3_600, 30 * 86_400);
            }
        }
        if realized_total > 0 || !env.storage().instance().has(&DataKey::LastRateAccrualTs) {
            env.storage()
                .instance()
                .set(&DataKey::LastRateAccrualTs, &now_ts);
        }

        let period: u64 = env
            .storage()
            .instance()
            .get(&DataKey::ProfitUnlockPeriod)
            .unwrap_or(0);
        if period > 0 {
            let remaining_locked = Self::current_locked_profit(env);
            if realized_total > 0 {
                let now = now_ts;
                let cur_end: u64 = env
                    .storage()
                    .instance()
                    .get(&DataKey::ProfitUnlockEndTs)
                    .unwrap_or(0);
                let rem_time = if remaining_locked > 0 && cur_end > now {
                    cur_end - now
                } else {
                    0
                };
                let next_locked = remaining_locked
                    .checked_add(realized_total)
                    .ok_or(RouterError::Overflow)?;
                let weighted_num = remaining_locked
                    .checked_mul(rem_time as i128)
                    .ok_or(RouterError::Overflow)?
                    .checked_add(
                        realized_total
                            .checked_mul(period as i128)
                            .ok_or(RouterError::Overflow)?,
                    )
                    .ok_or(RouterError::Overflow)?;
                let mut weighted_dur = (weighted_num / next_locked) as u64;
                if weighted_dur == 0 {
                    weighted_dur = 1;
                }
                if weighted_dur > period {
                    weighted_dur = period;
                }
                if rate_dur > weighted_dur {
                    weighted_dur = rate_dur;
                }
                env.storage()
                    .instance()
                    .set(&DataKey::LockedProfit, &next_locked);
                env.storage()
                    .instance()
                    .set(&DataKey::LastProfitReportTs, &now);
                env.storage()
                    .instance()
                    .set(&DataKey::ProfitUnlockEndTs, &now.saturating_add(weighted_dur));
            } else if remaining_locked == 0 {
                env.storage()
                    .instance()
                    .set(&DataKey::LockedProfit, &0i128);
                env.storage()
                    .instance()
                    .set(&DataKey::ProfitUnlockEndTs, &0u64);
            }
        } else if rate_excess > 0 {
            let remaining_locked = Self::current_locked_profit(env);
            let next_locked = remaining_locked
                .checked_add(rate_excess)
                .ok_or(RouterError::Overflow)?;
            env.storage()
                .instance()
                .set(&DataKey::LockedProfit, &next_locked);
            env.storage()
                .instance()
                .set(&DataKey::LastProfitReportTs, &now_ts);
            let cur_end: u64 = env
                .storage()
                .instance()
                .get(&DataKey::ProfitUnlockEndTs)
                .unwrap_or(0);
            let target_end = cur_end.max(now_ts.saturating_add(rate_dur));
            env.storage()
                .instance()
                .set(&DataKey::ProfitUnlockEndTs, &target_end);
        }

        let mut total_shares: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalShares)
            .unwrap_or(0);
        if total_shares == 0 && raw_total_assets > VIRTUAL_OFFSET {
            // Money that turns up after everyone left, such as a recovered venue, belongs to the treasury to
            // return to them. Without this the next depositor would own it.
            let treasury = Self::roles(env)?.protocol_treasury;
            Self::set_shares(env, &treasury, raw_total_assets);
            total_shares = raw_total_assets;
            let s = env.storage().instance();
            s.set(&DataKey::TotalShares, &total_shares);
            s.set(&DataKey::LockedProfit, &0i128);
            s.set(&DataKey::ProfitUnlockEndTs, &0u64);
            s.set(&DataKey::HighWaterMark, &SCALE);
            s.set(&DataKey::AnchorSharePrice, &SCALE);
        }
        let locked_now = Self::current_locked_profit(env);
        let total_assets = if locked_now >= raw_total_assets {
            0
        } else {
            raw_total_assets - locked_now
        };
        let current_price = Self::compute_share_price(total_assets, total_shares)?;
        let hwm: i128 = env
            .storage()
            .instance()
            .get(&DataKey::HighWaterMark)
            .unwrap_or(SCALE);
        let fee_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::PerformanceFeeBps)
            .unwrap_or(1_000);

        let mut fee_curator: i128 = 0;
        let mut fee_treasury: i128 = 0;

        if total_shares == 0 && current_price > hwm {
            // Assets left in an empty vault are not a gain of the next depositor, who must not pay a fee on them.
            env.storage()
                .instance()
                .set(&DataKey::HighWaterMark, &current_price);
        }
        if current_price > hwm && total_shares > 0 && fee_bps == 0 {
            // Gains earned at a zero fee stay fee-free if a fee is introduced later.
            env.storage()
                .instance()
                .set(&DataKey::HighWaterMark, &current_price);
        }
        if current_price > hwm && total_shares > 0 && fee_bps > 0 {
            let gain_per_share = current_price - hwm;
            let total_gain_assets = gain_per_share
                .checked_mul(total_shares)
                .ok_or(RouterError::Overflow)?
                / SCALE;
            let fee_assets = total_gain_assets
                .checked_mul(fee_bps as i128)
                .ok_or(RouterError::Overflow)?
                / BPS_DENOM;

            if fee_assets > 0 && total_assets > fee_assets {
                let fee_shares = Self::shares_for(
                    fee_assets,
                    total_assets - fee_assets,
                    total_shares,
                )?;
                if fee_shares > 0 {
                    fee_curator = fee_shares
                        .checked_mul(CURATOR_FEE_SPLIT_BPS)
                        .ok_or(RouterError::Overflow)?
                        / BPS_DENOM;
                    fee_treasury = fee_shares - fee_curator;

                    let roles = Self::roles(env)?;
                    if fee_curator > 0 {
                        let cur_bal = Self::get_shares(env, &roles.fee_receiver);
                        Self::set_shares(env, &roles.fee_receiver, cur_bal + fee_curator);
                    }
                    if fee_treasury > 0 {
                        let tre_bal = Self::get_shares(env, &roles.protocol_treasury);
                        Self::set_shares(env, &roles.protocol_treasury, tre_bal + fee_treasury);
                    }
                    let new_total_shares = total_shares
                        .checked_add(fee_shares)
                        .ok_or(RouterError::Overflow)?;
                    env.storage()
                        .instance()
                        .set(&DataKey::TotalShares, &new_total_shares);

                    let prev_minted: i128 = env
                        .storage()
                        .instance()
                        .get(&DataKey::TotalFeesMinted)
                        .unwrap_or(0);
                    env.storage()
                        .instance()
                        .set(&DataKey::TotalFeesMinted, &(prev_minted + fee_shares));

                    let post_fee_price = Self::compute_share_price(total_assets, new_total_shares)?;
                    if post_fee_price > hwm {
                        env.storage()
                            .instance()
                            .set(&DataKey::HighWaterMark, &post_fee_price);
                    }
                }
            }
        }

        let final_shares: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalShares)
            .unwrap_or(0);
        let final_price = Self::compute_share_price(total_assets, final_shares)?;
        Harvested {
            realized_yield: realized_total,
            new_share_price: final_price,
            fee_shares_curator: fee_curator,
            fee_shares_treasury: fee_treasury,
        }
        .publish(env);

        Ok((
            realized_total,
            fee_curator,
            fee_treasury,
            raw_total_assets,
            cached,
            cached_len,
        ))
    }
}

#[contractimpl]
impl VaneRouter {
    pub fn __constructor(
        env: Env,
        asset: Address,
        roles: Roles,
        performance_fee_bps: u32,
        idle_buffer_bps: u32,
    ) {
        if performance_fee_bps > MAX_PERFORMANCE_FEE_BPS || idle_buffer_bps > 5_000 {
            panic!("invalid vault fee or buffer config");
        }
        env.storage().instance().set(&DataKey::Asset, &asset);
        env.storage().instance().set(&DataKey::Roles, &roles);
        env.storage().instance().set(&DataKey::Paused, &false);
        env.storage().instance().set(&DataKey::TotalShares, &0i128);
        env.storage().instance().set(&DataKey::HighWaterMark, &SCALE);
        env.storage()
            .instance()
            .set(&DataKey::PerformanceFeeBps, &performance_fee_bps);
        env.storage()
            .instance()
            .set(&DataKey::IdleBufferBps, &idle_buffer_bps);
        env.storage()
            .instance()
            .set(&DataKey::TotalFeesMinted, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::LastRebalanceTs, &env.ledger().timestamp());
        env.storage()
            .instance()
            .set(&DataKey::Adapters, &Vec::<AdapterConfig>::new(&env));
        env.storage().instance().set(&DataKey::AnchorSharePrice, &SCALE);
        env.storage()
            .instance()
            .set(&DataKey::MaxPriceDeviationBps, &500u32);
        env.storage().instance().set(&DataKey::TimelockSeconds, &0u64);
        env.storage()
            .instance()
            .set(&DataKey::ProfitUnlockPeriod, &0u64);
        env.storage().instance().set(&DataKey::LockedProfit, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::LastProfitReportTs, &env.ledger().timestamp());
        env.storage()
            .instance()
            .set(&DataKey::ProfitUnlockEndTs, &0u64);
        env.storage()
            .instance()
            .set(&DataKey::LastAccountedTotalAssets, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::TrackedIdleAssets, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::MaxRebalanceSlippageBps, &50u32);
        env.storage()
            .instance()
            .set(&DataKey::ReentrancyLock, &false);
        env.storage()
            .instance()
            .set(&DataKey::MaxRateBps, &0u32);
        env.storage()
            .instance()
            .set(&DataKey::LastRateAccrualTs, &env.ledger().timestamp());
        Self::bump_instance(&env);
    }

    /// Owner updates non-owner/non-guardian role assignments (owner uses propose_owner/accept_owner; guardian uses timelocked submit_guardian/accept_guardian).
    pub fn set_roles(env: Env, new_roles: Roles) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        Self::assert_not_abdicated(&env, Symbol::new(&env, "roles"))?;
        if new_roles.owner != roles.owner || new_roles.guardian != roles.guardian {
            return Err(RouterError::InvalidConfig);
        }
        env.storage().instance().set(&DataKey::Roles, &new_roles);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn submit_guardian(env: Env, new_guardian: Address) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        let tl = Self::timelock_seconds(env.clone());
        let exec_at = env
            .ledger()
            .timestamp()
            .checked_add(tl)
            .ok_or(RouterError::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::PendingGuardian, &new_guardian);
        env.storage()
            .instance()
            .set(&DataKey::PendingGuardianExecutableAt, &exec_at);
        Self::bump_instance(&env);
        GuardianSubmitted {
            new_guardian,
            executable_at: exec_at,
        }
        .publish(&env);
        Ok(())
    }

    pub fn accept_guardian(env: Env) -> Result<(), RouterError> {
        let roles_cur = Self::roles(&env)?;
        roles_cur.owner.require_auth();
        let pending: Address = env
            .storage()
            .instance()
            .get(&DataKey::PendingGuardian)
            .ok_or(RouterError::NoPendingGuardian)?;
        let exec_at: u64 = env
            .storage()
            .instance()
            .get(&DataKey::PendingGuardianExecutableAt)
            .ok_or(RouterError::NoPendingGuardian)?;
        if env.ledger().timestamp() < exec_at {
            return Err(RouterError::TimelockNotElapsed);
        }
        let mut roles = roles_cur;
        let prev = roles.guardian.clone();
        roles.guardian = pending.clone();
        env.storage().instance().set(&DataKey::Roles, &roles);
        env.storage().instance().remove(&DataKey::GuardianPqKey);
        env.storage().instance().remove(&DataKey::PendingGuardian);
        env.storage()
            .instance()
            .remove(&DataKey::PendingGuardianExecutableAt);
        Self::bump_instance(&env);
        GuardianAccepted {
            previous_guardian: prev,
            new_guardian: pending,
        }
        .publish(&env);
        Ok(())
    }

    pub fn revoke_pending_guardian(env: Env) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        if !env.storage().instance().has(&DataKey::PendingGuardian) {
            return Err(RouterError::NoPendingGuardian);
        }
        env.storage().instance().remove(&DataKey::PendingGuardian);
        env.storage()
            .instance()
            .remove(&DataKey::PendingGuardianExecutableAt);
        Self::bump_instance(&env);
        GuardianRevoked {
            guardian: roles.guardian,
        }
        .publish(&env);
        Ok(())
    }

    pub fn pending_guardian(env: Env) -> Option<(Address, u64)> {
        let g: Option<Address> = env.storage().instance().get(&DataKey::PendingGuardian);
        let at: Option<u64> = env
            .storage()
            .instance()
            .get(&DataKey::PendingGuardianExecutableAt);
        match (g, at) {
            (Some(addr), Some(ts)) => Some((addr, ts)),
            _ => None,
        }
    }

    /// Step 1 of 2-step ownership transfer: current owner proposes a new owner.
    pub fn propose_owner(env: Env, new_owner: Address) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::PendingOwner, &new_owner);
        Self::bump_instance(&env);
        OwnerProposed {
            current_owner: roles.owner,
            pending_owner: new_owner,
        }
        .publish(&env);
        Ok(())
    }

    /// Step 2 of 2-step ownership transfer: proposed owner accepts ownership.
    pub fn accept_owner(env: Env) -> Result<(), RouterError> {
        let pending: Address = env
            .storage()
            .instance()
            .get(&DataKey::PendingOwner)
            .ok_or(RouterError::NoPendingOwner)?;
        pending.require_auth();
        let mut roles = Self::roles(&env)?;
        let prev_owner = roles.owner.clone();
        roles.owner = pending.clone();
        env.storage().instance().set(&DataKey::Roles, &roles);
        env.storage().instance().remove(&DataKey::PendingOwner);
        Self::bump_instance(&env);
        OwnerTransferred {
            previous_owner: prev_owner,
            new_owner: pending,
        }
        .publish(&env);
        Ok(())
    }

    pub fn pending_owner(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::PendingOwner)
    }

    /// Owner sweeps unsolicited direct token donations without affecting tracked vault or quarantined balances.
    pub fn sweep_excess_tokens(env: Env, to: Address) -> Result<i128, RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        let raw = Self::raw_token_balance(&env)?;
        let reserved = Self::idle_balance(&env)?
            .checked_add(Self::quarantine_total_val(&env))
            .ok_or(RouterError::Overflow)?;
        if raw <= reserved {
            return Ok(0);
        }
        let excess = raw - reserved;
        let asset = Self::asset(&env)?;
        let token_client = token::Client::new(&env, &asset);
        token_client.transfer(&env.current_contract_address(), &to, &excess);
        Self::bump_instance(&env);
        ExcessTokensSwept { to, amount: excess }.publish(&env);
        Ok(excess)
    }

    /// Owner sweeps unrelated third-party reward/airdrop tokens without touching vault accounting.
    pub fn sweep_other_token(
        env: Env,
        token_addr: Address,
        to: Address,
    ) -> Result<i128, RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        let asset = Self::asset(&env)?;
        if token_addr == asset {
            return Err(RouterError::InvalidConfig);
        }
        let client = token::Client::new(&env, &token_addr);
        let bal = client.balance(&env.current_contract_address());
        if bal <= 0 {
            return Ok(0);
        }
        client.transfer(&env.current_contract_address(), &to, &bal);
        Self::bump_instance(&env);
        OtherTokenSwept {
            token: token_addr,
            to,
            amount: bal,
        }
        .publish(&env);
        Ok(bal)
    }

    /// Curator configures the maximum allowed NAV loss (bps) during a rebalance (0..=500 bps).
    pub fn set_max_rebalance_slippage_bps(
        env: Env,
        max_slippage_bps: u32,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if max_slippage_bps > 500 {
            return Err(RouterError::InvalidConfig);
        }
        env.storage()
            .instance()
            .set(&DataKey::MaxRebalanceSlippageBps, &max_slippage_bps);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn max_rebalance_slippage_bps(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::MaxRebalanceSlippageBps)
            .unwrap_or(50)
    }

    /// Curator whitelists a new yield adapter with safe default caps (0 allocation, 0 absolute cap).
    pub fn add_adapter(
        env: Env,
        adapter: Address,
        risk_tier: u32,
        max_util_bps: u32,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();

        if !(1..=3).contains(&risk_tier) || max_util_bps == 0 || max_util_bps > MAX_UTIL_HARD_CAP_BPS {
            return Err(RouterError::InvalidConfig);
        }

        let mut list = Self::adapters(&env);
        if list.len() >= MAX_ADAPTERS {
            return Err(RouterError::MaxAdaptersReached);
        }
        for i in 0..list.len() {
            if list.get(i).unwrap().adapter == adapter {
                return Err(RouterError::AdapterAlreadyExists);
            }
        }

        // The vault trusts a venue's own balance report. Under a timelock a new venue therefore counts for nothing
        // until its first cap has waited out the delay, or a false report could be cashed in at once.
        let status = if Self::timelock_seconds(env.clone()) > 0 {
            AdapterStatus::Removed
        } else {
            AdapterStatus::Active
        };
        list.push_back(AdapterConfig {
            adapter: adapter.clone(),
            status,
            max_allocation_bps: 0,
            max_absolute_cap: 0,
            risk_tier,
            max_util_bps,
        });
        Self::set_adapters(&env, &list);
        Self::bump_instance(&env);

        AdapterConfigured {
            adapter,
            max_allocation_bps: 0,
            max_absolute_cap: 0,
            status: status as u32,
        }
        .publish(&env);
        Ok(())
    }

    /// Curator configures allocation caps and lifecycle status for a whitelisted adapter.
    pub fn set_adapter_caps(
        env: Env,
        adapter: Address,
        max_allocation_bps: u32,
        max_absolute_cap: i128,
        status: AdapterStatus,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();

        if max_allocation_bps > 10_000 || max_absolute_cap < 0 {
            return Err(RouterError::InvalidConfig);
        }

        let timelock: u64 = env
            .storage()
            .instance()
            .get(&DataKey::TimelockSeconds)
            .unwrap_or(0);

        let mut list = Self::adapters(&env);
        let mut found = false;
        let mut status_changed = false;
        for i in 0..list.len() {
            let mut cfg = list.get(i).unwrap();
            if cfg.adapter == adapter {
                let is_increase = max_allocation_bps > cfg.max_allocation_bps
                    || max_absolute_cap > cfg.max_absolute_cap;
                if is_increase {
                    Self::assert_not_abdicated(&env, Symbol::new(&env, "cap_inc"))?;
                }
                let leaving_isolated = (cfg.status == AdapterStatus::Impaired
                    || cfg.status == AdapterStatus::Removed)
                    && status != cfg.status
                    && status != AdapterStatus::Removed;
                if status == AdapterStatus::Removed
                    && (cfg.status == AdapterStatus::Active || cfg.status == AdapterStatus::WindDown)
                {
                    // Dropping a venue that still holds money would cut the share price at once.
                    let left = YieldAdapterClient::new(&env, &adapter).try_real_assets();
                    if !matches!(left, Ok(Ok(bal)) if bal < MIN_ROUTE_AMOUNT) {
                        return Err(RouterError::InvalidConfig);
                    }
                }
                if timelock > 0 && (is_increase || leaving_isolated) {
                    return Err(RouterError::TimelockRequired);
                }
                status_changed = cfg.status != status;
                cfg.max_allocation_bps = max_allocation_bps;
                cfg.max_absolute_cap = max_absolute_cap;
                cfg.status = status;
                list.set(i, cfg);
                found = true;
                break;
            }
        }
        if !found {
            return Err(RouterError::AdapterNotFound);
        }
        Self::set_adapters(&env, &list);
        // A direct change replaces any queued one, or anyone could accept the old one later and undo it.
        env.storage()
            .instance()
            .remove(&DataKey::PendingCap(adapter.clone()));
        if status_changed {
            Self::settle_loss(&env, Self::readable_total_assets(&env)?);
        }
        Self::bump_instance(&env);

        AdapterConfigured {
            adapter,
            max_allocation_bps,
            max_absolute_cap,
            status: status as u32,
        }
        .publish(&env);
        Ok(())
    }

    /// Curator permanently removes an empty, Removed-status adapter to free its slot in MAX_ADAPTERS.
    pub fn remove_adapter(env: Env, adapter: Address) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();

        let list = Self::adapters(&env);
        let mut new_list = Vec::<AdapterConfig>::new(&env);
        let mut removed = false;
        for i in 0..list.len() {
            let cfg = list.get(i).unwrap();
            if cfg.adapter == adapter {
                if cfg.status != AdapterStatus::Removed
                    || cfg.max_allocation_bps != 0
                    || cfg.max_absolute_cap != 0
                {
                    return Err(RouterError::InvalidConfig);
                }
                let client = YieldAdapterClient::new(&env, &adapter);
                if let Ok(Ok(bal)) = client.try_real_assets() {
                    if bal > 0 {
                        return Err(RouterError::InvalidConfig);
                    }
                }
                removed = true;
            } else {
                new_list.push_back(cfg);
            }
        }
        if !removed {
            return Err(RouterError::AdapterNotFound);
        }
        Self::set_adapters(&env, &new_list);
        env.storage()
            .instance()
            .remove(&DataKey::PendingCap(adapter.clone()));
        Self::bump_instance(&env);
        AdapterRemoved {
            curator: roles.curator,
            adapter,
        }
        .publish(&env);
        Ok(())
    }

    /// Curator updates the target idle liquidity buffer (0..=5000 bps).
    pub fn set_idle_buffer_bps(env: Env, idle_buffer_bps: u32) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if idle_buffer_bps > 5_000 {
            return Err(RouterError::InvalidConfig);
        }
        env.storage()
            .instance()
            .set(&DataKey::IdleBufferBps, &idle_buffer_bps);
        Self::bump_instance(&env);
        IdleBufferUpdated {
            curator: roles.curator,
            idle_buffer_bps,
        }
        .publish(&env);
        Ok(())
    }

    /// Owner lowers performance fee immediately (hikes require timelock via submit_fee_increase).
    pub fn set_performance_fee_bps(env: Env, fee_bps: u32) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        Self::assert_not_abdicated(&env, Symbol::new(&env, "set_fee"))?;
        if fee_bps > MAX_PERFORMANCE_FEE_BPS {
            return Err(RouterError::InvalidConfig);
        }
        let current: u32 = env
            .storage()
            .instance()
            .get(&DataKey::PerformanceFeeBps)
            .unwrap_or(1_000);
        let timelock = Self::timelock_seconds(env.clone());
        if fee_bps > current {
            Self::assert_not_abdicated(&env, Symbol::new(&env, "fee_inc"))?;
            if timelock > 0 {
                return Err(RouterError::TimelockRequired);
            }
        }
        // Settle past gains at the old rate before the new one applies.
        Self::run_nonreentrant(&env, || Self::internal_harvest(&env).map(|_| ()))?;
        env.storage()
            .instance()
            .set(&DataKey::PerformanceFeeBps, &fee_bps);
        env.storage().instance().remove(&DataKey::PendingFeeBps);
        env.storage()
            .instance()
            .remove(&DataKey::PendingFeeExecutableAt);
        Self::bump_instance(&env);
        FeeChangeAccepted {
            new_fee_bps: fee_bps,
        }
        .publish(&env);
        Ok(())
    }

    /// Owner submits a timelocked performance fee increase (capped at MAX_PERFORMANCE_FEE_BPS).
    pub fn submit_fee_increase(env: Env, fee_bps: u32) -> Result<u64, RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        Self::assert_not_abdicated(&env, Symbol::new(&env, "fee_inc"))?;
        if fee_bps > MAX_PERFORMANCE_FEE_BPS {
            return Err(RouterError::InvalidConfig);
        }
        let timelock = Self::timelock_seconds(env.clone());
        let executable_at = env.ledger().timestamp().saturating_add(timelock);
        env.storage()
            .instance()
            .set(&DataKey::PendingFeeBps, &fee_bps);
        env.storage()
            .instance()
            .set(&DataKey::PendingFeeExecutableAt, &executable_at);
        Self::bump_instance(&env);
        FeeChangeSubmitted {
            new_fee_bps: fee_bps,
            executable_at,
        }
        .publish(&env);
        Ok(executable_at)
    }

    /// Permissionless execution of a timelocked fee increase after delay elapses.
    pub fn accept_fee_increase(env: Env) -> Result<(), RouterError> {
        Self::assert_not_abdicated(&env, Symbol::new(&env, "fee_inc"))?;
        Self::assert_not_abdicated(&env, Symbol::new(&env, "set_fee"))?;
        let fee_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::PendingFeeBps)
            .ok_or(RouterError::NoPendingFee)?;
        let executable_at: u64 = env
            .storage()
            .instance()
            .get(&DataKey::PendingFeeExecutableAt)
            .ok_or(RouterError::NoPendingFee)?;
        if env.ledger().timestamp() < executable_at {
            return Err(RouterError::TimelockNotElapsed);
        }
        // Settle past gains at the old rate before the new one applies.
        Self::run_nonreentrant(&env, || Self::internal_harvest(&env).map(|_| ()))?;
        env.storage()
            .instance()
            .set(&DataKey::PerformanceFeeBps, &fee_bps);
        env.storage().instance().remove(&DataKey::PendingFeeBps);
        env.storage()
            .instance()
            .remove(&DataKey::PendingFeeExecutableAt);
        Self::bump_instance(&env);
        FeeChangeAccepted {
            new_fee_bps: fee_bps,
        }
        .publish(&env);
        Ok(())
    }

    /// Guardian vetoes a pending performance fee increase.
    pub fn revoke_pending_fee(env: Env) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        if !env.storage().instance().has(&DataKey::PendingFeeBps) {
            return Err(RouterError::NoPendingFee);
        }
        env.storage().instance().remove(&DataKey::PendingFeeBps);
        env.storage()
            .instance()
            .remove(&DataKey::PendingFeeExecutableAt);
        Self::bump_instance(&env);
        FeeChangeRevoked {}.publish(&env);
        Ok(())
    }

    /// Depositor supplies underlying SEP-41 asset, receives proportional shares, and triggers risk-capped auto-routing.
    pub fn deposit(env: Env, user: Address, amount: i128) -> Result<i128, RouterError> {
        Self::deposit_core(&env, user, amount, 1)
    }

    /// Partner Gateway deposit with explicit slippage guard (`min_shares_out`) and on-chain `partner_id` volume attribution.
    pub fn deposit_with_partner(
        env: Env,
        user: Address,
        amount: i128,
        min_shares_out: i128,
        partner_id: u32,
    ) -> Result<i128, RouterError> {
        if min_shares_out < 0 {
            return Err(RouterError::InvalidAmount);
        }
        let shares = Self::deposit_core(&env, user.clone(), amount, min_shares_out)?;
        if partner_id > 0 {
            let key = DataKey::PartnerVolume(partner_id);
            let prev: i128 = env.storage().persistent().get(&key).unwrap_or(0);
            let next = prev.checked_add(amount).ok_or(RouterError::Overflow)?;
            env.storage().persistent().set(&key, &next);
            Self::bump_persistent(&env, &key);
        }
        PartnerDeposit {
            user,
            partner_id,
            assets: amount,
            shares,
        }
        .publish(&env);
        Ok(shares)
    }

    /// Protocol 30 CAP-84: Deposit attributed to a Muxed Contract Sub-Account (`W...`) with zero extra contract deployment.
    pub fn deposit_muxed(
        env: Env,
        user: Address,
        vault_subaccount: MuxedAddress,
        amount: i128,
        min_shares_out: i128,
    ) -> Result<i128, RouterError> {
        if min_shares_out < 0 {
            return Err(RouterError::InvalidAmount);
        }
        let vault_contract = vault_subaccount.address();
        if vault_contract != env.current_contract_address() {
            return Err(RouterError::InvalidConfig);
        }
        let muxed_id = vault_subaccount.id().ok_or(RouterError::InvalidConfig)?;
        let shares = Self::deposit_core(&env, user.clone(), amount, min_shares_out)?;

        let key = DataKey::MuxedVolume(muxed_id);
        let prev: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        let next = prev.checked_add(amount).ok_or(RouterError::Overflow)?;
        env.storage().persistent().set(&key, &next);
        Self::bump_persistent(&env, &key);

        MuxedDeposited {
            user,
            vault_contract,
            muxed_id,
            assets: amount,
            shares,
        }
        .publish(&env);
        Ok(shares)
    }

    fn deposit_core(
        env: &Env,
        user: Address,
        amount: i128,
        min_shares_out: i128,
    ) -> Result<i128, RouterError> {
        if Self::is_paused(env) {
            return Err(RouterError::Paused);
        }
        user.require_auth();
        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }

        Self::run_nonreentrant(env, || {
            Self::assert_oracle_healthy(env)?;
            // Accrue pending yield and HWM fees before minting new shares.
            let (_, _, _, raw_total_before, cached, cached_len) = Self::internal_harvest(env)?;
            let locked_now = Self::current_locked_profit(env);
            let total_assets_before = if locked_now >= raw_total_before {
                0
            } else {
                raw_total_before - locked_now
            };
            let total_shares_before: i128 = env
                .storage()
                .instance()
                .get(&DataKey::TotalShares)
                .unwrap_or(0);
            Self::verify_price_within_anchor(env, total_assets_before, total_shares_before)?;

            // Pull assets from user into vault and measure actual balance delta
            let asset = Self::asset(env)?;
            let bal_before = Self::raw_token_balance(env)?;
            let token_client = token::Client::new(env, &asset);
            token_client.transfer(&user, &env.current_contract_address(), &amount);
            let bal_after = Self::raw_token_balance(env)?;
            let received = bal_after
                .checked_sub(bal_before)
                .ok_or(RouterError::Overflow)?;
            if received <= 0 {
                return Err(RouterError::InvalidAmount);
            }
            let dep_limit = Self::deposit_limit_val(env);
            if dep_limit > 0 {
                let projected = raw_total_before
                    .checked_add(received)
                    .ok_or(RouterError::Overflow)?;
                if projected > dep_limit {
                    return Err(RouterError::DepositLimitExceeded);
                }
            }

            let shares =
                Self::shares_for(received, total_assets_before, total_shares_before)?;
            if shares <= 0 {
                return Err(RouterError::InvalidAmount);
            }
            if shares < min_shares_out {
                return Err(RouterError::SlippageExceeded);
            }

            // Update share & asset accounting
            let new_total_shares = total_shares_before
                .checked_add(shares)
                .ok_or(RouterError::Overflow)?;
            env.storage()
                .instance()
                .set(&DataKey::TotalShares, &new_total_shares);
            let prev_user_shares = Self::get_shares(env, &user);
            let next_user_shares = prev_user_shares
                .checked_add(shares)
                .ok_or(RouterError::Overflow)?;
            Self::set_shares(env, &user, next_user_shares);

            Self::add_tracked_idle(env, received)?;
            Self::adjust_last_accounted(env, received)?;
            Self::add_cost_basis(env, &user, received)?;

            // Auto-route excess over idle buffer to highest risk-adjusted eligible venues
            let post_deposit_raw = raw_total_before
                .checked_add(received)
                .ok_or(RouterError::Overflow)?;
            let routed_count = Self::auto_route_idle(
                env,
                post_deposit_raw,
                &cached,
                cached_len,
                MAX_AUTO_ROUTE_HOPS,
                None,
            )?;
            Self::bump_instance(env);

            Deposited {
                user,
                assets: received,
                shares,
                routed_adapter_count: routed_count,
            }
            .publish(env);
            Ok(shares)
        })
    }

    /// Burns shares and withdraws underlying assets (served from idle buffer first, then adapters).
    pub fn withdraw(env: Env, user: Address, shares: i128) -> Result<i128, RouterError> {
        Self::withdraw_core(&env, user, shares, 1, false)
    }

    /// Exit while a venue is broken. Unreadable venues are valued at zero, so the caller gives up their claim
    /// on them and must state the least they accept. Remaining depositors keep any later recovery.
    pub fn withdraw_degraded(
        env: Env,
        user: Address,
        shares: i128,
        min_assets_out: i128,
    ) -> Result<i128, RouterError> {
        if min_assets_out <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        Self::withdraw_core(&env, user, shares, min_assets_out, true)
    }

    /// Partner Gateway withdraw with explicit minimum assets slippage guard (`min_assets_out`).
    pub fn withdraw_min(
        env: Env,
        user: Address,
        shares: i128,
        min_assets_out: i128,
        partner_id: u32,
    ) -> Result<i128, RouterError> {
        if min_assets_out < 0 {
            return Err(RouterError::InvalidAmount);
        }
        let assets_out = Self::withdraw_core(&env, user.clone(), shares, min_assets_out, false)?;
        PartnerWithdraw {
            user,
            partner_id,
            shares,
            assets: assets_out,
        }
        .publish(&env);
        Ok(assets_out)
    }

    fn compute_full_exit_fee_split(
        env: &Env,
        raw_total_assets: i128,
        total_shares: i128,
    ) -> Result<(i128, i128, i128), RouterError> {
        if raw_total_assets <= 0 || total_shares <= 0 {
            return Ok((raw_total_assets, 0, 0));
        }
        let raw_price = Self::compute_share_price(raw_total_assets, total_shares)?;
        let hwm: i128 = env
            .storage()
            .instance()
            .get(&DataKey::HighWaterMark)
            .unwrap_or(SCALE);
        let fee_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::PerformanceFeeBps)
            .unwrap_or(1_000);
        if fee_bps == 0 || raw_price <= hwm {
            return Ok((raw_total_assets, 0, 0));
        }
        let gain_per_share = raw_price - hwm;
        let total_gain_assets = gain_per_share
            .checked_mul(total_shares)
            .ok_or(RouterError::Overflow)?
            / SCALE;
        let raw_fee = total_gain_assets
            .checked_mul(fee_bps as i128)
            .ok_or(RouterError::Overflow)?
            / BPS_DENOM;
        let max_fee = raw_total_assets.saturating_sub(1);
        let fee_assets = if raw_fee > max_fee { max_fee } else { raw_fee };
        if fee_assets <= 0 {
            return Ok((raw_total_assets, 0, 0));
        }
        let curator_fee = fee_assets
            .checked_mul(CURATOR_FEE_SPLIT_BPS)
            .ok_or(RouterError::Overflow)?
            / BPS_DENOM;
        let protocol_fee = fee_assets - curator_fee;
        let user_assets = raw_total_assets
            .checked_sub(fee_assets)
            .ok_or(RouterError::Overflow)?;
        Ok((user_assets, curator_fee, protocol_fee))
    }

    fn withdraw_core(
        env: &Env,
        user: Address,
        shares: i128,
        min_assets_out: i128,
        degraded: bool,
    ) -> Result<i128, RouterError> {
        user.require_auth();
        if shares <= 0 {
            return Err(RouterError::InvalidAmount);
        }

        Self::run_nonreentrant(env, || {
            let raw_total_assets = if degraded {
                Self::degraded_total_assets(env)?
            } else {
                Self::internal_harvest(env)?.3
            };

            let user_shares = Self::get_shares(env, &user);
            if shares > user_shares {
                return Err(RouterError::InsufficientShares);
            }

            let total_shares: i128 = env
                .storage()
                .instance()
                .get(&DataKey::TotalShares)
                .unwrap_or(0);
            let is_full_vault_exit = !degraded && shares == total_shares && total_shares > 0;
            let (assets_out, curator_fee, protocol_fee) = if is_full_vault_exit {
                Self::compute_full_exit_fee_split(env, raw_total_assets, total_shares)?
            } else {
                let locked_now = Self::current_locked_profit(env);
                let total_assets = if locked_now >= raw_total_assets {
                    0
                } else {
                    raw_total_assets - locked_now
                };
                (Self::assets_for(shares, total_assets, total_shares)?, 0, 0)
            };
            let total_payout = assets_out
                .checked_add(curator_fee)
                .ok_or(RouterError::Overflow)?
                .checked_add(protocol_fee)
                .ok_or(RouterError::Overflow)?;
            if assets_out <= 0 {
                return Err(RouterError::InvalidAmount);
            }
            if assets_out < min_assets_out {
                return Err(RouterError::SlippageExceeded);
            }

            // Effects first (CEI)
            let pending_shares = Self::get_pending_redeem(env, &user);
            let total_user_shares_before = user_shares
                .checked_add(pending_shares)
                .ok_or(RouterError::Overflow)?;
            Self::reduce_cost_basis_proportional(env, &user, shares, total_user_shares_before)?;

            let next_user_shares = user_shares
                .checked_sub(shares)
                .ok_or(RouterError::Overflow)?;
            let next_total_shares = total_shares
                .checked_sub(shares)
                .ok_or(RouterError::Overflow)?;
            Self::set_shares(env, &user, next_user_shares);
            env.storage()
                .instance()
                .set(&DataKey::TotalShares, &next_total_shares);

            if next_total_shares == 0 {
                env.storage()
                    .instance()
                    .set(&DataKey::LockedProfit, &0i128);
                env.storage()
                    .instance()
                    .set(&DataKey::ProfitUnlockEndTs, &0u64);
                env.storage()
                    .instance()
                    .set(&DataKey::HighWaterMark, &SCALE);
                env.storage()
                    .instance()
                    .set(&DataKey::AnchorSharePrice, &SCALE);
            }

            // Serve from idle buffer first, then pull shortfall from active/wind-down adapters
            Self::pull_from_venues(env, total_payout)?;

            Self::sub_tracked_idle(env, total_payout)?;
            Self::adjust_last_accounted(env, -total_payout)?;
            let asset = Self::asset(env)?;
            let token_client = token::Client::new(env, &asset);
            token_client.transfer(&env.current_contract_address(), &user, &assets_out);
            if curator_fee > 0 || protocol_fee > 0 {
                let roles = Self::roles(env)?;
                if curator_fee > 0 {
                    token_client.transfer(&env.current_contract_address(), &roles.fee_receiver, &curator_fee);
                }
                if protocol_fee > 0 {
                    token_client.transfer(&env.current_contract_address(), &roles.protocol_treasury, &protocol_fee);
                }
            }
            Self::bump_instance(env);

            Withdrawn {
                user,
                shares,
                assets: assets_out,
            }
            .publish(env);
            Ok(assets_out)
        })
    }

    /// Allocator rebalances capital from one adapter to another strictly within Curator caps, utilization, and NAV slippage guards.
    pub fn rebalance(
        env: Env,
        from_adapter: Address,
        to_adapter: Address,
        amount: i128,
    ) -> Result<(), RouterError> {
        if Self::is_paused(&env) {
            return Err(RouterError::Paused);
        }
        let roles = Self::roles(&env)?;
        roles.allocator.require_auth();

        if from_adapter == to_adapter {
            return Err(RouterError::SameAdapter);
        }
        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }

        Self::run_nonreentrant(&env, || {
            Self::start_rebalance_cooldown(&env)?;
            Self::assert_oracle_healthy(&env)?;
            let (_, _, _, total_assets_before, _, _) = Self::internal_harvest(&env)?;

            let total_shares_before: i128 = env
                .storage()
                .instance()
                .get(&DataKey::TotalShares)
                .unwrap_or(0);
            let locked = Self::current_locked_profit(&env);
            let eff_before = if locked >= total_assets_before {
                0
            } else {
                total_assets_before - locked
            };
            Self::verify_price_within_anchor(&env, eff_before, total_shares_before)?;

            let list = Self::adapters(&env);
            let mut from_cfg: Option<AdapterConfig> = None;
            let mut to_cfg: Option<AdapterConfig> = None;
            for i in 0..list.len() {
                let cfg = list.get(i).unwrap();
                if cfg.adapter == from_adapter {
                    from_cfg = Some(cfg.clone());
                }
                if cfg.adapter == to_adapter {
                    to_cfg = Some(cfg.clone());
                }
            }

            let from = from_cfg.ok_or(RouterError::AdapterNotFound)?;
            let to = to_cfg.ok_or(RouterError::AdapterNotFound)?;

            if from.status == AdapterStatus::Impaired || from.status == AdapterStatus::Removed {
                return Err(RouterError::AdapterNotActive);
            }
            if to.status != AdapterStatus::Active {
                return Err(RouterError::AdapterNotActive);
            }

            let to_client = YieldAdapterClient::new(&env, &to_adapter);
            let to_metrics = to_client.metrics();
            if to_metrics.utilization_bps > to.max_util_bps {
                return Err(RouterError::UtilizationTooHigh);
            }

            let anchored = Self::anchor_first_total_assets(&env, total_assets_before);
            let cap_basis = if anchored > 0 && anchored < total_assets_before {
                anchored
            } else {
                total_assets_before
            };

            let remaining_cap = Self::adapter_remaining_capacity(&env, &to, cap_basis)?;
            if amount > remaining_cap {
                return Err(RouterError::CapExceeded);
            }
            let same_group = matches!(
                (
                    Self::adapter_group_opt(&env, &from_adapter),
                    Self::adapter_group_opt(&env, &to_adapter)
                ),
                (Some(fg), Some(tg)) if fg == tg
            );
            if !same_group {
                let group_rem = Self::group_remaining_capacity_live(
                    &env,
                    &to_adapter,
                    cap_basis,
                )?;
                if amount > group_rem {
                    return Err(RouterError::GroupCapExceeded);
                }
            }

            let bal_before = Self::raw_token_balance(&env)?;
            let from_client = YieldAdapterClient::new(&env, &from_adapter);
            from_client.withdraw(&amount);
            let bal_mid = Self::raw_token_balance(&env)?;
            let pulled = bal_mid
                .checked_sub(bal_before)
                .ok_or(RouterError::Overflow)?;
            Self::add_tracked_idle(&env, pulled)?;

            let deploy_amt = if pulled < amount { pulled } else { amount };
            if deploy_amt <= 0 {
                return Err(RouterError::SlippageExceeded);
            }

            let asset = Self::asset(&env)?;
            if !Self::exit_is_proven(&env, &to_adapter, deploy_amt)? {
                return Err(RouterError::ExitNotProven);
            }
            Self::authorize_token_transfer(&env, &asset, &to_adapter, deploy_amt);
            to_client.deposit(&deploy_amt);
            let bal_after = Self::raw_token_balance(&env)?;
            let spent = bal_mid
                .checked_sub(bal_after)
                .ok_or(RouterError::Overflow)?;
            Self::sub_tracked_idle(&env, spent)?;

            // Enforce NAV-loss / slippage guard across rebalance
            let total_assets_after = Self::compute_total_assets(&env)?;
            let max_slip_bps = Self::max_rebalance_slippage_bps(env.clone()) as i128;
            let min_allowed = total_assets_before
                .checked_mul(BPS_DENOM - max_slip_bps)
                .ok_or(RouterError::Overflow)?
                / BPS_DENOM;
            if total_assets_after < min_allowed {
                return Err(RouterError::SlippageExceeded);
            }
            Self::settle_loss(&env, total_assets_after);

            let ts = env.ledger().timestamp();
            Self::bump_instance(&env);

            Rebalanced {
                allocator: roles.allocator,
                from_adapter,
                to_adapter,
                amount: deploy_amt,
                timestamp: ts,
            }
            .publish(&env);
            Ok(())
        })
    }

    /// Allocator routes any excess idle liquidity across up to `max_hops` adapters.
    pub fn route_idle(env: Env, max_hops: u32) -> Result<u32, RouterError> {
        if Self::is_paused(&env) {
            return Err(RouterError::Paused);
        }
        let roles = Self::roles(&env)?;
        roles.allocator.require_auth();
        if max_hops == 0 {
            return Err(RouterError::InvalidAmount);
        }
        Self::run_nonreentrant(&env, || {
            Self::assert_oracle_healthy(&env)?;
            let (_, _, _, raw_total, cached, cached_len) = Self::internal_harvest(&env)?;
            let routed = Self::auto_route_idle(
                &env,
                raw_total,
                &cached,
                cached_len,
                max_hops.min(MAX_ADAPTERS),
                None,
            )?;
            Self::bump_instance(&env);
            Ok(routed)
        })
    }

    /// Allocator sends up to `max_amount` of excess cash to one venue, within its caps. With the exit guard on,
    /// the venue must first pass a rehearsed exit. Returns the amount sent; 0 with an `ExitRefused` event
    /// means the venue failed and the cash stayed put.
    pub fn route_to(env: Env, adapter: Address, max_amount: i128) -> Result<i128, RouterError> {
        if Self::is_paused(&env) {
            return Err(RouterError::Paused);
        }
        Self::roles(&env)?.allocator.require_auth();
        if max_amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        Self::run_nonreentrant(&env, || {
            Self::assert_oracle_healthy(&env)?;
            let (_, _, _, raw_total, cached, cached_len) = Self::internal_harvest(&env)?;
            let before = Self::idle_balance(&env)?;
            Self::auto_route_idle(
                &env,
                raw_total,
                &cached,
                cached_len,
                1,
                Some((adapter, max_amount)),
            )?;
            Self::bump_instance(&env);
            Ok(before - Self::idle_balance(&env)?)
        })
    }

    /// Public permissionless harvest that realizes accrued yield and mints High-Water Mark fees if share price hits a new high.
    pub fn harvest_and_accrue(env: Env) -> Result<i128, RouterError> {
        let (realized, _, _, _, _, _) =
            Self::run_nonreentrant(&env, || Self::internal_harvest(&env))?;
        Self::bump_instance(&env);
        Ok(realized)
    }

    /// Guardian emergency pause toggle (halts deposits and rebalances; withdrawals remain open).
    pub fn emergency_pause(env: Env, paused: bool) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        env.storage().instance().set(&DataKey::Paused, &paused);
        Self::bump_instance(&env);

        PausedToggled {
            guardian: roles.guardian,
            paused,
        }
        .publish(&env);
        Ok(())
    }

    /// Guardian marks an impaired adapter and immediately unwinds all liquid assets back to vault idle balance.
    pub fn mark_impaired_and_unwind(env: Env, adapter: Address) -> Result<i128, RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();

        Self::run_nonreentrant(&env, || {
            let mut list = Self::adapters(&env);
            let mut found = false;
            let mut already_lost = false;
            for i in 0..list.len() {
                let mut cfg = list.get(i).unwrap();
                if cfg.adapter == adapter {
                    already_lost = cfg.status == AdapterStatus::Impaired;
                    cfg.status = AdapterStatus::Impaired;
                    cfg.max_allocation_bps = 0;
                    cfg.max_absolute_cap = 0;
                    list.set(i, cfg);
                    found = true;
                    break;
                }
            }
            if !found {
                return Err(RouterError::AdapterNotFound);
            }
            Self::set_adapters(&env, &list);
            env.storage()
                .instance()
                .remove(&DataKey::PendingCap(adapter.clone()));

            let bal_before = Self::raw_token_balance(&env)?;
            let client = YieldAdapterClient::new(&env, &adapter);
            let pre_principal = client.metrics().principal;
            let _recovered = client.emergency_unwind();
            let bal_after = Self::raw_token_balance(&env)?;
            let actual_received = bal_after
                .checked_sub(bal_before)
                .ok_or(RouterError::Overflow)?;
            // A venue impaired earlier was already counted as lost, so what it returns now reduces that figure.
            let lost_delta = if already_lost {
                -actual_received
            } else {
                (pre_principal - actual_received).max(0)
            };
            let lost = (Self::lost_assets(env.clone()) + lost_delta).max(0);
            env.storage().instance().set(&DataKey::LostAssets, &lost);
            Self::add_tracked_idle(&env, actual_received)?;
            Self::settle_loss(&env, Self::readable_total_assets(&env)?);
            Self::bump_instance(&env);

            AdapterImpaired {
                guardian: roles.guardian,
                adapter,
                recovered_assets: actual_received,
            }
            .publish(&env);
            Ok(actual_received)
        })
    }

    fn apply_force_mark_impaired(
        env: &Env,
        guardian: Address,
        adapter: Address,
    ) -> Result<(), RouterError> {
        let mut list = Self::adapters(env);
        let mut found = false;
        for i in 0..list.len() {
            let mut cfg = list.get(i).unwrap();
            if cfg.adapter == adapter {
                cfg.status = AdapterStatus::Impaired;
                cfg.max_allocation_bps = 0;
                cfg.max_absolute_cap = 0;
                list.set(i, cfg);
                found = true;
                break;
            }
        }
        if !found {
            return Err(RouterError::AdapterNotFound);
        }
        Self::set_adapters(env, &list);
        env.storage()
            .instance()
            .remove(&DataKey::PendingCap(adapter.clone()));
        let shortfall = Self::settle_loss(env, Self::readable_total_assets(env)?);
        let lost = Self::lost_assets(env.clone())
            .checked_add(shortfall)
            .ok_or(RouterError::Overflow)?;
        env.storage().instance().set(&DataKey::LostAssets, &lost);
        Self::bump_instance(env);

        AdapterForceImpaired { guardian, adapter }.publish(env);
        Ok(())
    }

    fn build_pq_pause_message(env: &Env, paused: bool, nonce: u64, deadline: u64) -> Bytes {
        let mut msg = Bytes::from_slice(env, b"pause:");
        msg.push_back(if paused { 1u8 } else { 0u8 });
        msg.extend_from_slice(&nonce.to_be_bytes());
        msg.extend_from_slice(&deadline.to_be_bytes());
        msg.append(&env.current_contract_address().to_xdr(env));
        let net_id: Bytes = env.ledger().network_id().into();
        msg.append(&net_id);
        msg
    }

    fn build_pq_impair_message(
        env: &Env,
        adapter: &Address,
        nonce: u64,
        deadline: u64,
    ) -> Bytes {
        let mut msg = Bytes::from_slice(env, b"impair:");
        msg.append(&adapter.to_xdr(env));
        msg.extend_from_slice(&nonce.to_be_bytes());
        msg.extend_from_slice(&deadline.to_be_bytes());
        msg.append(&env.current_contract_address().to_xdr(env));
        let net_id: Bytes = env.ledger().network_id().into();
        msg.append(&net_id);
        msg
    }

    fn verify_and_consume_pq_sig(
        env: &Env,
        msg: &Bytes,
        nonce: u64,
        deadline: u64,
        signature: &BytesN<3309>,
    ) -> Result<(), RouterError> {
        let pk: BytesN<1952> = env
            .storage()
            .instance()
            .get(&DataKey::GuardianPqKey)
            .ok_or(RouterError::PqKeyNotConfigured)?;
        let current_nonce: u64 = env
            .storage()
            .instance()
            .get(&DataKey::GuardianPqNonce)
            .unwrap_or(0);
        if nonce != current_nonce {
            return Err(RouterError::InvalidPqNonce);
        }
        if env.ledger().timestamp() > deadline {
            return Err(RouterError::SignatureExpired);
        }
        let ctx = Bytes::from_slice(env, b"VANE_PQ_GUARDIAN_V1");
        env.crypto().ml_dsa_65_verify(&pk, msg, signature, &ctx);
        let next_nonce = current_nonce
            .checked_add(1)
            .ok_or(RouterError::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::GuardianPqNonce, &next_nonce);
        Ok(())
    }

    /// Guardian emergency isolation without any external adapter calls (un-brickable if adapter panics/reverts).
    pub fn force_mark_impaired(env: Env, adapter: Address) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        Self::apply_force_mark_impaired(&env, roles.guardian, adapter)
    }

    /// Protocol 30 CAP-87: Guardian configures a NIST FIPS-204 ML-DSA-65 post-quantum public key for the Guardian kill-switch.
    pub fn set_guardian_pq_key(
        env: Env,
        pq_public_key: BytesN<1952>,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::GuardianPqKey, &pq_public_key);
        Self::bump_instance(&env);
        GuardianPqKeyUpdated {
            owner: roles.guardian,
            key_len: 1952,
        }
        .publish(&env);
        Ok(())
    }

    pub fn clear_guardian_pq_key(env: Env) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        env.storage().instance().remove(&DataKey::GuardianPqKey);
        Self::bump_instance(&env);
        Ok(())
    }

    /// Protocol 30 CAP-87: Post-Quantum ML-DSA-65 emergency pause toggle (permissionless relay with valid PQ signature).
    pub fn pq_emergency_pause(
        env: Env,
        paused: bool,
        nonce: u64,
        deadline: u64,
        signature: BytesN<3309>,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        let msg = Self::build_pq_pause_message(&env, paused, nonce, deadline);
        Self::verify_and_consume_pq_sig(&env, &msg, nonce, deadline, &signature)?;
        env.storage().instance().set(&DataKey::Paused, &paused);
        Self::bump_instance(&env);

        PausedToggled {
            guardian: roles.guardian,
            paused,
        }
        .publish(&env);
        PqEmergencyExecuted {
            action: Symbol::new(&env, "pause"),
            nonce,
        }
        .publish(&env);
        Ok(())
    }

    /// Protocol 30 CAP-87: Post-Quantum ML-DSA-65 emergency adapter impairment isolation.
    pub fn pq_force_mark_impaired(
        env: Env,
        adapter: Address,
        nonce: u64,
        deadline: u64,
        signature: BytesN<3309>,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        let msg = Self::build_pq_impair_message(&env, &adapter, nonce, deadline);
        Self::verify_and_consume_pq_sig(&env, &msg, nonce, deadline, &signature)?;
        Self::apply_force_mark_impaired(&env, roles.guardian, adapter)?;
        PqEmergencyExecuted {
            action: Symbol::new(&env, "impair"),
            nonce,
        }
        .publish(&env);
        Ok(())
    }

    /// Curator configures the Reflector SEP-40 on-chain depeg/staleness guard (blocks deposits/rebalances on depeg, never exits).
    pub fn set_oracle_guard(env: Env, config: OracleGuardConfig) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if config.min_price_1e7 <= 0
            || config.max_price_1e7 < config.min_price_1e7
            || config.max_staleness_secs == 0
            || config.max_twap_deviation_bps > 2_000
            || config.max_oracle_divergence_bps > 2_000
        {
            return Err(RouterError::InvalidConfig);
        }
        env.storage().instance().set(&DataKey::OracleGuard, &config);
        Self::bump_instance(&env);
        OracleGuardUpdated {
            primary_oracle: config.primary_oracle,
            asset_symbol: config.asset_symbol,
            min_price_1e7: config.min_price_1e7,
            max_price_1e7: config.max_price_1e7,
        }
        .publish(&env);
        Ok(())
    }

    pub fn clear_oracle_guard(env: Env) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        env.storage().instance().remove(&DataKey::OracleGuard);
        Self::bump_instance(&env);
        Ok(())
    }

    /// Allocator registers a beneficiary Address for a CAP-0084 muxed sub-account ID (`W...`).
    pub fn register_muxed_subaccount(
        env: Env,
        muxed_id: u64,
        beneficiary: Address,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.allocator.require_auth();
        let key = DataKey::MuxedOwner(muxed_id);
        env.storage().persistent().set(&key, &beneficiary);
        Self::bump_persistent(&env, &key);
        Self::bump_instance(&env);
        MuxedOwnerRegistered {
            muxed_id,
            beneficiary,
        }
        .publish(&env);
        Ok(())
    }

    /// Reconciles passive CAP-0084 SAC transfers sent directly to `W...` without calling `deposit_muxed`.
    /// Registered `muxed_id` mints shares to its beneficiary; unregistered `muxed_id` is isolated in quarantine.
    pub fn reconcile_muxed_surplus(
        env: Env,
        vault_subaccount: MuxedAddress,
        amount: i128,
        min_shares_out: i128,
    ) -> Result<i128, RouterError> {
        if amount <= 0 || min_shares_out < 0 {
            return Err(RouterError::InvalidAmount);
        }
        let roles = Self::roles(&env)?;
        roles.allocator.require_auth();
        let vault_contract = vault_subaccount.address();
        if vault_contract != env.current_contract_address() {
            return Err(RouterError::InvalidConfig);
        }
        let muxed_id = vault_subaccount.id().ok_or(RouterError::InvalidConfig)?;

        Self::run_nonreentrant(&env, || {
            let raw = Self::raw_token_balance(&env)?;
            let reserved = Self::idle_balance(&env)?
                .checked_add(Self::quarantine_total_val(&env))
                .ok_or(RouterError::Overflow)?;
            let surplus = raw.saturating_sub(reserved);
            if amount > surplus {
                return Err(RouterError::NoSurplusAvailable);
            }

            let owner_key = DataKey::MuxedOwner(muxed_id);
            let owner_opt: Option<Address> = env.storage().persistent().get(&owner_key);
            let beneficiary = match owner_opt {
                Some(addr) => {
                    Self::bump_persistent(&env, &owner_key);
                    addr
                }
                None => {
                    let q_key = DataKey::QuarantinedDeposit(muxed_id);
                    let prev_q: i128 = env.storage().persistent().get(&q_key).unwrap_or(0);
                    let next_q = prev_q.checked_add(amount).ok_or(RouterError::Overflow)?;
                    env.storage().persistent().set(&q_key, &next_q);
                    Self::bump_persistent(&env, &q_key);

                    let next_tot = Self::quarantine_total_val(&env)
                        .checked_add(amount)
                        .ok_or(RouterError::Overflow)?;
                    env.storage()
                        .instance()
                        .set(&DataKey::QuarantineTotal, &next_tot);
                    Self::bump_instance(&env);
                    DepositQuarantined { muxed_id, amount }.publish(&env);
                    return Ok(0);
                }
            };

            if Self::is_paused(&env) {
                return Err(RouterError::Paused);
            }
            Self::assert_oracle_healthy(&env)?;
            let (_, _, _, raw_total_before, cached, cached_len) = Self::internal_harvest(&env)?;
            let locked_now = Self::current_locked_profit(&env);
            let total_assets_before = if locked_now >= raw_total_before {
                0
            } else {
                raw_total_before - locked_now
            };
            let total_shares_before: i128 = env
                .storage()
                .instance()
                .get(&DataKey::TotalShares)
                .unwrap_or(0);
            Self::verify_price_within_anchor(&env, total_assets_before, total_shares_before)?;

            let dep_limit = Self::deposit_limit_val(&env);
            if dep_limit > 0 {
                let projected = raw_total_before
                    .checked_add(amount)
                    .ok_or(RouterError::Overflow)?;
                if projected > dep_limit {
                    return Err(RouterError::DepositLimitExceeded);
                }
            }

            let shares =
                Self::shares_for(amount, total_assets_before, total_shares_before)?;
            if shares <= 0 {
                return Err(RouterError::InvalidAmount);
            }
            if shares < min_shares_out {
                return Err(RouterError::SlippageExceeded);
            }

            let new_total_shares = total_shares_before
                .checked_add(shares)
                .ok_or(RouterError::Overflow)?;
            env.storage()
                .instance()
                .set(&DataKey::TotalShares, &new_total_shares);
            let prev_shares = Self::get_shares(&env, &beneficiary);
            let next_shares = prev_shares
                .checked_add(shares)
                .ok_or(RouterError::Overflow)?;
            Self::set_shares(&env, &beneficiary, next_shares);

            Self::add_tracked_idle(&env, amount)?;
            Self::adjust_last_accounted(&env, amount)?;
            Self::add_cost_basis(&env, &beneficiary, amount)?;

            let vol_key = DataKey::MuxedVolume(muxed_id);
            let prev_vol: i128 = env.storage().persistent().get(&vol_key).unwrap_or(0);
            let next_vol = prev_vol.checked_add(amount).ok_or(RouterError::Overflow)?;
            env.storage().persistent().set(&vol_key, &next_vol);
            Self::bump_persistent(&env, &vol_key);

            let post_raw = raw_total_before
                .checked_add(amount)
                .ok_or(RouterError::Overflow)?;
            let _ = Self::auto_route_idle(&env, post_raw, &cached, cached_len, MAX_ADAPTERS, None)?;
            Self::bump_instance(&env);

            MuxedSurplusReconciled {
                muxed_id,
                beneficiary,
                assets: amount,
                shares,
            }
            .publish(&env);
            Ok(shares)
        })
    }

    /// Guardian refunds an isolated quarantined deposit from an unregistered `W...` sub-account.
    pub fn claim_quarantined_deposit(
        env: Env,
        muxed_id: u64,
        recipient: Address,
    ) -> Result<i128, RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        let q_key = DataKey::QuarantinedDeposit(muxed_id);
        let q_amt: i128 = env.storage().persistent().get(&q_key).unwrap_or(0);
        if q_amt <= 0 {
            return Err(RouterError::QuarantineNotFound);
        }
        env.storage().persistent().remove(&q_key);
        let next_tot = Self::quarantine_total_val(&env).saturating_sub(q_amt);
        env.storage()
            .instance()
            .set(&DataKey::QuarantineTotal, &next_tot);

        let asset = Self::asset(&env)?;
        token::Client::new(&env, &asset).transfer(&env.current_contract_address(), &recipient, &q_amt);
        Self::bump_instance(&env);
        QuarantineClaimed {
            muxed_id,
            recipient,
            amount: q_amt,
        }
        .publish(&env);
        Ok(q_amt)
    }

    // --- Read-only getters ---

    pub fn oracle_guard(env: Env) -> Option<OracleGuardConfig> {
        env.storage().instance().get(&DataKey::OracleGuard)
    }

    pub fn check_oracle_health(env: Env) -> Result<OracleHealth, RouterError> {
        let cfg: OracleGuardConfig = env
            .storage()
            .instance()
            .get(&DataKey::OracleGuard)
            .ok_or(RouterError::NotInitialized)?;
        Self::eval_oracle_health(&env, &cfg)
    }

    pub fn muxed_owner(env: Env, muxed_id: u64) -> Option<Address> {
        let key = DataKey::MuxedOwner(muxed_id);
        env.storage().persistent().get(&key)
    }

    pub fn quarantined_balance(env: Env, muxed_id: u64) -> i128 {
        let key = DataKey::QuarantinedDeposit(muxed_id);
        env.storage().persistent().get(&key).unwrap_or(0)
    }

    pub fn quarantine_total(env: Env) -> i128 {
        Self::quarantine_total_val(&env)
    }

    pub fn total_assets(env: Env) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        Self::compute_total_assets(&env)
    }

    pub fn total_shares(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::TotalShares)
            .unwrap_or(0)
    }

    pub fn share_price(env: Env) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        let ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env);
        Self::compute_share_price(ta, ts)
    }

    pub fn high_water_mark(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::HighWaterMark)
            .unwrap_or(SCALE)
    }

    pub fn balance_of(env: Env, user: Address) -> i128 {
        Self::get_shares(&env, &user)
    }

    pub fn partner_volume(env: Env, partner_id: u32) -> i128 {
        let key = DataKey::PartnerVolume(partner_id);
        let vol: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        if vol > 0 {
            Self::bump_persistent(&env, &key);
        }
        vol
    }

    pub fn muxed_volume(env: Env, muxed_id: u64) -> i128 {
        let key = DataKey::MuxedVolume(muxed_id);
        let vol: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        if vol > 0 {
            Self::bump_persistent(&env, &key);
        }
        vol
    }

    pub fn guardian_pq_key(env: Env) -> Option<BytesN<1952>> {
        env.storage().instance().get(&DataKey::GuardianPqKey)
    }

    pub fn guardian_pq_nonce(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::GuardianPqNonce)
            .unwrap_or(0)
    }

    pub fn get_user_position(env: Env, user: Address) -> Result<UserPosition, RouterError> {
        Self::require_not_reentrant(&env)?;
        let shares = Self::get_shares(&env, &user);
        let pending_redeem_shares = Self::get_pending_redeem(&env, &user);
        let cost_basis_assets = Self::get_cost_basis(&env, &user);
        let total_user_shares = shares
            .checked_add(pending_redeem_shares)
            .ok_or(RouterError::Overflow)?;
        let current_value_assets = if total_user_shares > 0 {
            let ta = Self::effective_total_assets(&env)?;
            let ts = Self::total_shares(env.clone());
            Self::assets_for(total_user_shares, ta, ts)?
        } else {
            0
        };
        let unrealized_pnl_assets = current_value_assets
            .checked_sub(cost_basis_assets)
            .ok_or(RouterError::Overflow)?;
        Ok(UserPosition {
            shares,
            pending_redeem_shares,
            cost_basis_assets,
            current_value_assets,
            unrealized_pnl_assets,
        })
    }

    /// Curator configures the maximum allowed share-price deviation (bps) before auto-pausing.
    pub fn set_max_price_deviation_bps(
        env: Env,
        max_deviation_bps: u32,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if !(10..=5_000).contains(&max_deviation_bps) {
            return Err(RouterError::InvalidConfig);
        }
        env.storage()
            .instance()
            .set(&DataKey::MaxPriceDeviationBps, &max_deviation_bps);
        Self::bump_instance(&env);
        Ok(())
    }

    /// Rolling Price Anchor guard: auto-pauses vault if share price deviates beyond threshold or drops <= 0.
    pub fn check_price_anchor(env: Env) -> Result<bool, RouterError> {
        let total_assets = Self::effective_total_assets(&env)?;
        let total_shares = Self::total_shares(env.clone());
        let current_price = Self::compute_share_price(total_assets, total_shares)?;
        let anchor: i128 = env
            .storage()
            .instance()
            .get(&DataKey::AnchorSharePrice)
            .unwrap_or(SCALE);
        let max_dev_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::MaxPriceDeviationBps)
            .unwrap_or(500);

        if current_price <= 0 || anchor <= 0 {
            env.storage().instance().set(&DataKey::Paused, &true);
            CircuitBreakerTripped {
                anchor_price: anchor,
                observed_price: current_price,
                max_deviation_bps: max_dev_bps,
            }
            .publish(&env);
            Self::bump_instance(&env);
            return Ok(false);
        }

        let diff = if current_price >= anchor {
            current_price - anchor
        } else {
            anchor - current_price
        };
        let dev_bps = diff
            .checked_mul(BPS_DENOM)
            .ok_or(RouterError::Overflow)?
            / anchor;

        if dev_bps > max_dev_bps as i128 {
            env.storage().instance().set(&DataKey::Paused, &true);
            CircuitBreakerTripped {
                anchor_price: anchor,
                observed_price: current_price,
                max_deviation_bps: max_dev_bps,
            }
            .publish(&env);
            Self::bump_instance(&env);
            return Ok(false);
        }

        let now_ts = env.ledger().timestamp();
        let last_roll_ts: u64 = env
            .storage()
            .instance()
            .get(&DataKey::LastAnchorRollTs)
            .unwrap_or(0);
        if now_ts >= last_roll_ts.saturating_add(3_600) {
            env.storage()
                .instance()
                .set(&DataKey::AnchorSharePrice, &current_price);
            env.storage()
                .instance()
                .set(&DataKey::LastAnchorRollTs, &now_ts);
        }
        Self::bump_instance(&env);
        Ok(true)
    }

    /// Guardian resets the price anchor while paused after a verified loss/impairment recovery.
    pub fn reset_price_anchor(env: Env) -> Result<i128, RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        if !Self::is_paused(&env) {
            return Err(RouterError::InvalidConfig);
        }
        let ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env.clone());
        let price = Self::compute_share_price(ta, ts)?;
        if price <= 0 {
            return Err(RouterError::InvalidConfig);
        }
        env.storage()
            .instance()
            .set(&DataKey::AnchorSharePrice, &price);
        env.storage()
            .instance()
            .set(&DataKey::LastAnchorRollTs, &env.ledger().timestamp());
        Self::bump_instance(&env);
        PriceAnchorReset {
            guardian: roles.guardian,
            new_anchor_price: price,
        }
        .publish(&env);
        Ok(price)
    }

    /// Queues shares into the asynchronous redemption queue (remains open even when paused).
    pub fn request_redeem(env: Env, user: Address, shares: i128) -> Result<i128, RouterError> {
        user.require_auth();
        if shares <= 0 {
            return Err(RouterError::InvalidAmount);
        }

        let user_shares = Self::get_shares(&env, &user);
        if shares > user_shares {
            return Err(RouterError::InsufficientShares);
        }

        let prev_pending = Self::get_pending_redeem(&env, &user);
        let next_pending = prev_pending
            .checked_add(shares)
            .ok_or(RouterError::Overflow)?;

        Self::set_shares(&env, &user, user_shares - shares);
        Self::set_pending_redeem(&env, &user, next_pending);
        Self::bump_instance(&env);

        RedeemRequested { user, shares }.publish(&env);
        Ok(next_pending)
    }

    /// Allocator fulfills queued asynchronous redemption after unwinding underlying adapters.
    pub fn fulfill_redeem(env: Env, user: Address) -> Result<i128, RouterError> {
        Self::fulfill_redeem_core(&env, user, 1)
    }

    /// Allocator fulfills queued asynchronous redemption with explicit `min_assets_out` slippage guard.
    pub fn fulfill_redeem_min(
        env: Env,
        user: Address,
        min_assets_out: i128,
    ) -> Result<i128, RouterError> {
        if min_assets_out < 0 {
            return Err(RouterError::InvalidAmount);
        }
        Self::fulfill_redeem_core(&env, user, min_assets_out)
    }

    fn fulfill_redeem_core(
        env: &Env,
        user: Address,
        min_assets_out: i128,
    ) -> Result<i128, RouterError> {
        let roles = Self::roles(env)?;
        roles.allocator.require_auth();

        Self::run_nonreentrant(env, || {
            let pending_shares = Self::get_pending_redeem(env, &user);
            if pending_shares <= 0 {
                return Err(RouterError::NoPendingRedeem);
            }

            let (_, _, _, raw_total_assets, _, _) = Self::internal_harvest(env)?;

            let total_shares: i128 = env
                .storage()
                .instance()
                .get(&DataKey::TotalShares)
                .unwrap_or(0);
            let is_full_vault_exit = pending_shares == total_shares && total_shares > 0;
            let (assets_out, curator_fee, protocol_fee) = if is_full_vault_exit {
                Self::compute_full_exit_fee_split(env, raw_total_assets, total_shares)?
            } else {
                let locked_now = Self::current_locked_profit(env);
                let total_assets = if locked_now >= raw_total_assets {
                    0
                } else {
                    raw_total_assets - locked_now
                };
                (Self::assets_for(pending_shares, total_assets, total_shares)?, 0, 0)
            };
            let total_payout = assets_out
                .checked_add(curator_fee)
                .ok_or(RouterError::Overflow)?
                .checked_add(protocol_fee)
                .ok_or(RouterError::Overflow)?;
            if assets_out <= 0 {
                return Err(RouterError::InvalidAmount);
            }
            if assets_out < min_assets_out {
                return Err(RouterError::SlippageExceeded);
            }

            let next_total_shares = total_shares
                .checked_sub(pending_shares)
                .ok_or(RouterError::Overflow)?;
            let total_user_shares_before = Self::get_shares(env, &user)
                .checked_add(pending_shares)
                .ok_or(RouterError::Overflow)?;
            Self::reduce_cost_basis_proportional(
                env,
                &user,
                pending_shares,
                total_user_shares_before,
            )?;
            Self::set_pending_redeem(env, &user, 0);
            env.storage()
                .instance()
                .set(&DataKey::TotalShares, &next_total_shares);

            if next_total_shares == 0 {
                env.storage()
                    .instance()
                    .set(&DataKey::LockedProfit, &0i128);
                env.storage()
                    .instance()
                    .set(&DataKey::ProfitUnlockEndTs, &0u64);
                env.storage()
                    .instance()
                    .set(&DataKey::HighWaterMark, &SCALE);
                env.storage()
                    .instance()
                    .set(&DataKey::AnchorSharePrice, &SCALE);
            }

            Self::pull_from_venues(env, total_payout)?;

            Self::sub_tracked_idle(env, total_payout)?;
            Self::adjust_last_accounted(env, -total_payout)?;
            let asset = Self::asset(env)?;
            let token_client = token::Client::new(env, &asset);
            token_client.transfer(&env.current_contract_address(), &user, &assets_out);
            if curator_fee > 0 || protocol_fee > 0 {
                if curator_fee > 0 {
                    token_client.transfer(&env.current_contract_address(), &roles.fee_receiver, &curator_fee);
                }
                if protocol_fee > 0 {
                    token_client.transfer(&env.current_contract_address(), &roles.protocol_treasury, &protocol_fee);
                }
            }
            Self::bump_instance(env);

            RedeemFulfilled {
                user,
                shares: pending_shares,
                assets: assets_out,
            }
            .publish(env);
            Ok(assets_out)
        })
    }

    pub fn pending_redeem_of(env: Env, user: Address) -> i128 {
        Self::get_pending_redeem(&env, &user)
    }

    pub fn get_adapters(env: Env) -> Vec<AdapterConfig> {
        Self::adapters(&env)
    }

    pub fn get_roles(env: Env) -> Result<Roles, RouterError> {
        Self::roles(&env)
    }

    pub fn get_vault_state(env: Env) -> Result<VaultState, RouterError> {
        Self::require_not_reentrant(&env)?;
        let total_assets = Self::compute_total_assets(&env)?;
        let effective_assets = Self::effective_total_assets(&env)?;
        let idle_assets = Self::idle_balance(&env)?;
        let total_shares = Self::total_shares(env.clone());
        let share_price = Self::compute_share_price(effective_assets, total_shares)?;
        Ok(VaultState {
            asset: Self::asset(&env)?,
            paused: Self::is_paused(&env),
            total_assets,
            idle_assets,
            total_shares,
            share_price,
            high_water_mark: Self::high_water_mark(env.clone()),
            performance_fee_bps: env
                .storage()
                .instance()
                .get(&DataKey::PerformanceFeeBps)
                .unwrap_or(1_000),
            idle_buffer_bps: env
                .storage()
                .instance()
                .get(&DataKey::IdleBufferBps)
                .unwrap_or(1_000),
            adapter_count: Self::adapters(&env).len(),
            total_fees_minted: env
                .storage()
                .instance()
                .get(&DataKey::TotalFeesMinted)
                .unwrap_or(0),
            last_rebalance_ts: env
                .storage()
                .instance()
                .get(&DataKey::LastRebalanceTs)
                .unwrap_or(0),
        })
    }

    // --- Asymmetric Cap Timelock (Instant cuts, Timelocked hikes) ---

    pub fn set_timelock(env: Env, seconds: u64) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        if seconds > MAX_TIMELOCK_SECONDS {
            return Err(RouterError::InvalidConfig);
        }
        let current = Self::timelock_seconds(env.clone());
        if seconds < current {
            return Err(RouterError::TimelockRequired);
        }
        env.storage()
            .instance()
            .set(&DataKey::TimelockSeconds, &seconds);
        env.storage()
            .instance()
            .remove(&DataKey::PendingTimelockSeconds);
        env.storage()
            .instance()
            .remove(&DataKey::PendingTimelockExecutableAt);
        if seconds > current {
            // Changes queued under the shorter delay would skip the new one. They must be submitted again.
            let s = env.storage().instance();
            s.remove(&DataKey::PendingFeeBps);
            s.remove(&DataKey::PendingFeeExecutableAt);
            s.remove(&DataKey::PendingUpgrade);
            s.remove(&DataKey::PendingGuardian);
            s.remove(&DataKey::PendingGuardianExecutableAt);
            for cfg in Self::adapters(&env).iter() {
                s.remove(&DataKey::PendingCap(cfg.adapter));
            }
        }
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn submit_timelock_reduction(env: Env, new_seconds: u64) -> Result<u64, RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        Self::assert_not_abdicated(&env, Symbol::new(&env, "tl_red"))?;
        if new_seconds > MAX_TIMELOCK_SECONDS {
            return Err(RouterError::InvalidConfig);
        }
        let current = Self::timelock_seconds(env.clone());
        if new_seconds >= current {
            return Err(RouterError::InvalidConfig);
        }
        let executable_at = env.ledger().timestamp().saturating_add(current);
        env.storage()
            .instance()
            .set(&DataKey::PendingTimelockSeconds, &new_seconds);
        env.storage()
            .instance()
            .set(&DataKey::PendingTimelockExecutableAt, &executable_at);
        Self::bump_instance(&env);
        TimelockReductionSubmitted {
            new_seconds,
            executable_at,
        }
        .publish(&env);
        Ok(executable_at)
    }

    pub fn accept_timelock_reduction(env: Env) -> Result<(), RouterError> {
        Self::assert_not_abdicated(&env, Symbol::new(&env, "tl_red"))?;
        let new_seconds: u64 = env
            .storage()
            .instance()
            .get(&DataKey::PendingTimelockSeconds)
            .ok_or(RouterError::NoPendingTimelock)?;
        let executable_at: u64 = env
            .storage()
            .instance()
            .get(&DataKey::PendingTimelockExecutableAt)
            .ok_or(RouterError::NoPendingTimelock)?;
        if env.ledger().timestamp() < executable_at {
            return Err(RouterError::TimelockNotElapsed);
        }
        env.storage()
            .instance()
            .set(&DataKey::TimelockSeconds, &new_seconds);
        env.storage()
            .instance()
            .remove(&DataKey::PendingTimelockSeconds);
        env.storage()
            .instance()
            .remove(&DataKey::PendingTimelockExecutableAt);
        Self::bump_instance(&env);
        TimelockReductionAccepted { new_seconds }.publish(&env);
        Ok(())
    }

    pub fn revoke_pending_timelock(env: Env) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        if !env
            .storage()
            .instance()
            .has(&DataKey::PendingTimelockSeconds)
        {
            return Err(RouterError::NoPendingTimelock);
        }
        env.storage()
            .instance()
            .remove(&DataKey::PendingTimelockSeconds);
        env.storage()
            .instance()
            .remove(&DataKey::PendingTimelockExecutableAt);
        Self::bump_instance(&env);
        TimelockReductionRevoked {}.publish(&env);
        Ok(())
    }

    pub fn timelock_seconds(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::TimelockSeconds)
            .unwrap_or(0)
    }

    pub fn get_pending_cap(env: Env, adapter: Address) -> Option<PendingCapChange> {
        env.storage().instance().get(&DataKey::PendingCap(adapter))
    }

    pub fn submit_cap_increase(
        env: Env,
        adapter: Address,
        max_allocation_bps: u32,
        max_absolute_cap: i128,
        status: AdapterStatus,
    ) -> Result<u64, RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        Self::assert_not_abdicated(&env, Symbol::new(&env, "cap_inc"))?;
        if max_allocation_bps > 10_000 || max_absolute_cap < 0 {
            return Err(RouterError::InvalidConfig);
        }

        let list = Self::adapters(&env);
        let mut exists = false;
        for i in 0..list.len() {
            if list.get(i).unwrap().adapter == adapter {
                exists = true;
                break;
            }
        }
        if !exists {
            return Err(RouterError::AdapterNotFound);
        }

        let timelock = Self::timelock_seconds(env.clone());
        let executable_at = env.ledger().timestamp().saturating_add(timelock);
        let pending = PendingCapChange {
            adapter: adapter.clone(),
            max_allocation_bps,
            max_absolute_cap,
            status,
            executable_at,
        };
        env.storage()
            .instance()
            .set(&DataKey::PendingCap(adapter.clone()), &pending);
        Self::bump_instance(&env);

        CapIncreaseSubmitted {
            adapter,
            max_allocation_bps,
            max_absolute_cap,
            executable_at,
        }
        .publish(&env);
        Ok(executable_at)
    }

    pub fn accept_cap_increase(env: Env, adapter: Address) -> Result<(), RouterError> {
        Self::assert_not_abdicated(&env, Symbol::new(&env, "cap_inc"))?;
        let key = DataKey::PendingCap(adapter.clone());
        let pending: PendingCapChange = env
            .storage()
            .instance()
            .get(&key)
            .ok_or(RouterError::NoPendingCap)?;
        if env.ledger().timestamp() < pending.executable_at {
            return Err(RouterError::TimelockNotElapsed);
        }

        let mut list = Self::adapters(&env);
        let mut found = false;
        for i in 0..list.len() {
            let mut cfg = list.get(i).unwrap();
            if cfg.adapter == adapter {
                cfg.max_allocation_bps = pending.max_allocation_bps;
                cfg.max_absolute_cap = pending.max_absolute_cap;
                cfg.status = pending.status;
                list.set(i, cfg);
                found = true;
                break;
            }
        }
        if !found {
            return Err(RouterError::AdapterNotFound);
        }
        Self::set_adapters(&env, &list);
        env.storage().instance().remove(&key);
        Self::settle_loss(&env, Self::readable_total_assets(&env)?);
        Self::bump_instance(&env);

        CapIncreaseAccepted {
            adapter,
            max_allocation_bps: pending.max_allocation_bps,
            max_absolute_cap: pending.max_absolute_cap,
        }
        .publish(&env);
        Ok(())
    }

    pub fn revoke_pending_cap(env: Env, adapter: Address) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        let key = DataKey::PendingCap(adapter.clone());
        if !env.storage().instance().has(&key) {
            return Err(RouterError::NoPendingCap);
        }
        env.storage().instance().remove(&key);
        Self::bump_instance(&env);
        CapIncreaseRevoked { adapter }.publish(&env);
        Ok(())
    }

    // --- Linear Profit Unlocking (Anti-Sandwich) ---

    pub fn set_profit_unlock_period(env: Env, seconds: u64) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if seconds > MAX_PROFIT_UNLOCK_SECONDS {
            return Err(RouterError::InvalidConfig);
        }
        let remaining = Self::current_locked_profit(&env);
        if seconds == 0 && remaining > 0 {
            return Err(RouterError::InvalidConfig);
        }
        if remaining > 0 {
            let now = env.ledger().timestamp();
            let cur_end: u64 = env
                .storage()
                .instance()
                .get(&DataKey::ProfitUnlockEndTs)
                .unwrap_or(0);
            let rem_time = cur_end.saturating_sub(now);
            let next_rem_time = rem_time.min(seconds);
            env.storage()
                .instance()
                .set(&DataKey::LockedProfit, &remaining);
            env.storage()
                .instance()
                .set(&DataKey::LastProfitReportTs, &now);
            env.storage()
                .instance()
                .set(&DataKey::ProfitUnlockEndTs, &now.saturating_add(next_rem_time));
        }
        env.storage()
            .instance()
            .set(&DataKey::ProfitUnlockPeriod, &seconds);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn profit_unlock_period(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::ProfitUnlockPeriod)
            .unwrap_or(0)
    }

    pub fn locked_profit(env: Env) -> i128 {
        Self::current_locked_profit(&env)
    }

    // --- Cancel Async Redeem ---

    pub fn cancel_redeem(env: Env, user: Address) -> Result<i128, RouterError> {
        user.require_auth();
        let pending = Self::get_pending_redeem(&env, &user);
        if pending <= 0 {
            return Err(RouterError::NoPendingRedeem);
        }
        let prev_shares = Self::get_shares(&env, &user);
        let next_shares = prev_shares
            .checked_add(pending)
            .ok_or(RouterError::Overflow)?;
        Self::set_pending_redeem(&env, &user, 0);
        Self::set_shares(&env, &user, next_shares);
        Self::bump_instance(&env);

        RedeemCancelled {
            user,
            shares: pending,
        }
        .publish(&env);
        Ok(pending)
    }

    // --- SEP-41 Composable Yield-Bearing Token (1 Asset : 1 Vault) & Previews ---

    pub fn name(env: Env) -> String {
        env.storage()
            .instance()
            .get(&DataKey::VaultName)
            .unwrap_or_else(|| String::from_str(&env, "Vane Yield USDC"))
    }

    pub fn symbol(env: Env) -> String {
        env.storage()
            .instance()
            .get(&DataKey::VaultSymbol)
            .unwrap_or_else(|| String::from_str(&env, "vUSDC"))
    }

    pub fn set_vault_metadata(
        env: Env,
        name: String,
        symbol: String,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        Self::assert_not_abdicated(&env, Symbol::new(&env, "set_meta"))?;
        if name.len() == 0 || symbol.len() == 0 {
            return Err(RouterError::InvalidConfig);
        }
        env.storage().instance().set(&DataKey::VaultName, &name);
        env.storage().instance().set(&DataKey::VaultSymbol, &symbol);
        Self::bump_instance(&env);
        VaultMetadataUpdated { name, symbol }.publish(&env);
        Ok(())
    }

    pub fn decimals(_env: Env) -> u32 {
        7
    }

    pub fn balance(env: Env, id: Address) -> i128 {
        Self::get_shares(&env, &id)
    }

    pub fn allowance(env: Env, from: Address, spender: Address) -> i128 {
        Self::get_allowance_entry(&env, &from, &spender).amount
    }

    pub fn approve(
        env: Env,
        from: Address,
        spender: Address,
        amount: i128,
        expiration_ledger: u32,
    ) -> Result<(), RouterError> {
        from.require_auth();
        if amount < 0 {
            return Err(RouterError::InvalidAmount);
        }
        if amount > 0 && expiration_ledger < env.ledger().sequence() {
            return Err(RouterError::InvalidConfig);
        }
        Self::set_allowance_entry(&env, &from, &spender, amount, expiration_ledger);
        Self::bump_instance(&env);
        Approved {
            from,
            spender,
            amount,
            expiration_ledger,
        }
        .publish(&env);
        Ok(())
    }

    pub fn transfer(
        env: Env,
        from: Address,
        to: MuxedAddress,
        amount: i128,
    ) -> Result<(), RouterError> {
        from.require_auth();
        let to_addr = to.address();
        let to_muxed_id = to.id();
        Self::move_shares(&env, &from, &to_addr, amount)?;
        Self::bump_instance(&env);
        Transferred {
            from,
            to: to_addr,
            to_muxed_id,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    pub fn transfer_from(
        env: Env,
        spender: Address,
        from: Address,
        to: Address,
        amount: i128,
    ) -> Result<(), RouterError> {
        spender.require_auth();
        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let entry = Self::get_allowance_entry(&env, &from, &spender);
        if amount > entry.amount {
            return Err(RouterError::InsufficientAllowance);
        }
        let next_allowance = entry.amount - amount;
        Self::set_allowance_entry(&env, &from, &spender, next_allowance, entry.expiration_ledger);
        Self::move_shares(&env, &from, &to, amount)?;
        Self::bump_instance(&env);
        Transferred {
            from,
            to,
            to_muxed_id: None,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    // --- SEP-56 read-only views ---

    pub fn query_asset(env: Env) -> Result<Address, RouterError> {
        Self::asset(&env)
    }

    pub fn total_supply(env: Env) -> i128 {
        Self::total_shares(env)
    }

    /// Rounds down. Zero converts to zero.
    pub fn convert_to_shares(env: Env, assets: i128) -> Result<i128, RouterError> {
        if assets == 0 {
            return Ok(0);
        }
        Self::preview_deposit(env, assets)
    }

    /// Rounds down. Zero converts to zero.
    pub fn convert_to_assets(env: Env, shares: i128) -> Result<i128, RouterError> {
        if shares == 0 {
            return Ok(0);
        }
        Self::preview_redeem(env, shares)
    }

    pub fn preview_deposit(env: Env, assets: i128) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        if assets <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env);
        Self::shares_for(assets, ta, ts)
    }

    pub fn preview_redeem(env: Env, shares: i128) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        if shares <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env);
        Self::assets_for(shares, ta, ts)
    }

    pub fn preview_mint(env: Env, shares: i128) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        if shares <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env);
        Self::convert_to_assets_ceil(shares, ta, ts)
    }

    pub fn preview_withdraw(env: Env, assets: i128) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        if assets <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env);
        Self::convert_to_shares_ceil(assets, ta, ts)
    }

    /// ERC-4626 exact-shares mint with `max_assets_in` slippage guard.
    pub fn mint(
        env: Env,
        user: Address,
        shares: i128,
        max_assets_in: i128,
    ) -> Result<i128, RouterError> {
        if Self::is_paused(&env) {
            return Err(RouterError::Paused);
        }
        Self::assert_oracle_healthy(&env)?;
        user.require_auth();
        if shares <= 0 || max_assets_in < 0 {
            return Err(RouterError::InvalidAmount);
        }

        Self::run_nonreentrant(&env, || {
            let (_, _, _, raw_total_before, cached, cached_len) = Self::internal_harvest(&env)?;
            let locked_now = Self::current_locked_profit(&env);
            let total_assets_before = if locked_now >= raw_total_before {
                0
            } else {
                raw_total_before - locked_now
            };
            let total_shares_before: i128 = env
                .storage()
                .instance()
                .get(&DataKey::TotalShares)
                .unwrap_or(0);
            Self::verify_price_within_anchor(&env, total_assets_before, total_shares_before)?;

            let assets_needed =
                Self::convert_to_assets_ceil(shares, total_assets_before, total_shares_before)?;
            if assets_needed <= 0 {
                return Err(RouterError::InvalidAmount);
            }
            if assets_needed > max_assets_in {
                return Err(RouterError::SlippageExceeded);
            }
            let dep_limit = Self::deposit_limit_val(&env);
            if dep_limit > 0 {
                let projected = raw_total_before
                    .checked_add(assets_needed)
                    .ok_or(RouterError::Overflow)?;
                if projected > dep_limit {
                    return Err(RouterError::DepositLimitExceeded);
                }
            }

            let asset = Self::asset(&env)?;
            let bal_before = Self::raw_token_balance(&env)?;
            let token_client = token::Client::new(&env, &asset);
            token_client.transfer(&user, &env.current_contract_address(), &assets_needed);
            let bal_after = Self::raw_token_balance(&env)?;
            let received = bal_after
                .checked_sub(bal_before)
                .ok_or(RouterError::Overflow)?;
            if received < assets_needed {
                return Err(RouterError::SlippageExceeded);
            }

            let new_total_shares = total_shares_before
                .checked_add(shares)
                .ok_or(RouterError::Overflow)?;
            env.storage()
                .instance()
                .set(&DataKey::TotalShares, &new_total_shares);
            let prev_user_shares = Self::get_shares(&env, &user);
            let next_user_shares = prev_user_shares
                .checked_add(shares)
                .ok_or(RouterError::Overflow)?;
            Self::set_shares(&env, &user, next_user_shares);

            Self::add_tracked_idle(&env, received)?;
            Self::adjust_last_accounted(&env, received)?;
            Self::add_cost_basis(&env, &user, received)?;

            let post_deposit_raw = raw_total_before
                .checked_add(received)
                .ok_or(RouterError::Overflow)?;
            let routed_count = Self::auto_route_idle(
                &env,
                post_deposit_raw,
                &cached,
                cached_len,
                MAX_AUTO_ROUTE_HOPS,
                None,
            )?;
            Self::bump_instance(&env);

            Deposited {
                user,
                assets: received,
                shares,
                routed_adapter_count: routed_count,
            }
            .publish(&env);
            Ok(received)
        })
    }

    /// ERC-4626 exact-assets withdrawal with `max_shares_in` slippage guard.
    pub fn withdraw_assets(
        env: Env,
        user: Address,
        assets: i128,
        max_shares_in: i128,
    ) -> Result<i128, RouterError> {
        user.require_auth();
        if assets <= 0 || max_shares_in <= 0 {
            return Err(RouterError::InvalidAmount);
        }

        Self::run_nonreentrant(&env, || {
            let (_, _, _, raw_total_assets, _, _) = Self::internal_harvest(&env)?;
            let locked_now = Self::current_locked_profit(&env);
            let total_assets = if locked_now >= raw_total_assets {
                0
            } else {
                raw_total_assets - locked_now
            };
            let total_shares: i128 = env
                .storage()
                .instance()
                .get(&DataKey::TotalShares)
                .unwrap_or(0);
            let shares_needed = Self::convert_to_shares_ceil(assets, total_assets, total_shares)?;
            if shares_needed <= 0 {
                return Err(RouterError::InvalidAmount);
            }
            if shares_needed > max_shares_in {
                return Err(RouterError::SlippageExceeded);
            }

            let user_shares = Self::get_shares(&env, &user);
            if shares_needed > user_shares {
                return Err(RouterError::InsufficientShares);
            }

            // The last holder also takes what is still locked, as in `withdraw`: nobody else is left to earn it.
            let (assets, curator_fee, protocol_fee) = if shares_needed == total_shares {
                Self::compute_full_exit_fee_split(&env, raw_total_assets, total_shares)?
            } else {
                (assets, 0, 0)
            };
            let total_payout = assets
                .checked_add(curator_fee)
                .and_then(|v| v.checked_add(protocol_fee))
                .ok_or(RouterError::Overflow)?;

            let pending_shares = Self::get_pending_redeem(&env, &user);
            let total_user_shares_before = user_shares
                .checked_add(pending_shares)
                .ok_or(RouterError::Overflow)?;
            Self::reduce_cost_basis_proportional(
                &env,
                &user,
                shares_needed,
                total_user_shares_before,
            )?;

            let next_user_shares = user_shares
                .checked_sub(shares_needed)
                .ok_or(RouterError::Overflow)?;
            let next_total_shares = total_shares
                .checked_sub(shares_needed)
                .ok_or(RouterError::Overflow)?;
            Self::set_shares(&env, &user, next_user_shares);
            env.storage()
                .instance()
                .set(&DataKey::TotalShares, &next_total_shares);

            if next_total_shares == 0 {
                env.storage()
                    .instance()
                    .set(&DataKey::LockedProfit, &0i128);
                env.storage()
                    .instance()
                    .set(&DataKey::ProfitUnlockEndTs, &0u64);
                env.storage()
                    .instance()
                    .set(&DataKey::HighWaterMark, &SCALE);
                env.storage()
                    .instance()
                    .set(&DataKey::AnchorSharePrice, &SCALE);
            }

            Self::pull_from_venues(&env, total_payout)?;

            Self::sub_tracked_idle(&env, total_payout)?;
            Self::adjust_last_accounted(&env, -total_payout)?;
            let asset = Self::asset(&env)?;
            let token_client = token::Client::new(&env, &asset);
            token_client.transfer(&env.current_contract_address(), &user, &assets);
            if curator_fee > 0 || protocol_fee > 0 {
                let roles = Self::roles(&env)?;
                if curator_fee > 0 {
                    token_client.transfer(&env.current_contract_address(), &roles.fee_receiver, &curator_fee);
                }
                if protocol_fee > 0 {
                    token_client.transfer(&env.current_contract_address(), &roles.protocol_treasury, &protocol_fee);
                }
            }
            Self::bump_instance(&env);

            Withdrawn {
                user,
                shares: shares_needed,
                assets,
            }
            .publish(&env);
            Ok(shares_needed)
        })
    }

    fn burn_shares_core(env: &Env, from: &Address, amount: i128) -> Result<(), RouterError> {
        if Self::is_paused(env) {
            return Err(RouterError::Paused);
        }
        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        // Charge the fee on past gains first: the burn raises the high-water mark below.
        Self::run_nonreentrant(env, || Self::internal_harvest(env).map(|_| ()))?;
        let user_shares = Self::get_shares(env, from);
        if amount > user_shares {
            return Err(RouterError::InsufficientShares);
        }
        let total_shares: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalShares)
            .unwrap_or(0);
        let raw_total_assets = Self::compute_total_assets(env)?;
        let locked_now = Self::current_locked_profit(env);
        let effective_total_assets = raw_total_assets.saturating_sub(locked_now);
        let next_total_shares = total_shares
            .checked_sub(amount)
            .ok_or(RouterError::Overflow)?;
        if next_total_shares == 0 && raw_total_assets > 0 {
            return Err(RouterError::InvalidAmount);
        }
        if next_total_shares > 0 {
            Self::verify_price_within_anchor(env, effective_total_assets, next_total_shares)?;
            let new_price = Self::compute_share_price(effective_total_assets, next_total_shares)?;
            let hwm: i128 = env
                .storage()
                .instance()
                .get(&DataKey::HighWaterMark)
                .unwrap_or(SCALE);
            if new_price > hwm {
                env.storage().instance().set(&DataKey::HighWaterMark, &new_price);
            }
        }
        let pending_shares = Self::get_pending_redeem(env, from);
        let total_user_shares_before = user_shares
            .checked_add(pending_shares)
            .ok_or(RouterError::Overflow)?;
        Self::reduce_cost_basis_proportional(env, from, amount, total_user_shares_before)?;

        let next_user_shares = user_shares
            .checked_sub(amount)
            .ok_or(RouterError::Overflow)?;
        Self::set_shares(env, from, next_user_shares);
        env.storage()
            .instance()
            .set(&DataKey::TotalShares, &next_total_shares);

        if next_total_shares == 0 {
            env.storage()
                .instance()
                .set(&DataKey::LockedProfit, &0i128);
            env.storage()
                .instance()
                .set(&DataKey::ProfitUnlockEndTs, &0u64);
            env.storage()
                .instance()
                .set(&DataKey::HighWaterMark, &SCALE);
            env.storage()
                .instance()
                .set(&DataKey::AnchorSharePrice, &SCALE);
        }
        Self::bump_instance(env);
        Burned {
            from: from.clone(),
            amount,
        }
        .publish(env);
        Ok(())
    }

    pub fn burn(env: Env, from: Address, amount: i128) -> Result<(), RouterError> {
        from.require_auth();
        Self::burn_shares_core(&env, &from, amount)
    }

    pub fn burn_from(
        env: Env,
        spender: Address,
        from: Address,
        amount: i128,
    ) -> Result<(), RouterError> {
        spender.require_auth();
        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let entry = Self::get_allowance_entry(&env, &from, &spender);
        if amount > entry.amount {
            return Err(RouterError::InsufficientAllowance);
        }
        let next_allowance = entry.amount - amount;
        Self::set_allowance_entry(&env, &from, &spender, next_allowance, entry.expiration_ledger);
        Self::burn_shares_core(&env, &from, amount)
    }

    // --- Morpho V2 / Yearn V3 Vault Controls: Withdraw Queue, Deposit Limit, Group Caps, Force Deallocate ---

    pub fn set_withdraw_queue(env: Env, queue: Vec<Address>) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        let adapters = Self::adapters(&env);
        for i in 0..queue.len() {
            let addr = queue.get(i).unwrap();
            let mut exists = false;
            for j in 0..adapters.len() {
                if adapters.get(j).unwrap().adapter == addr {
                    exists = true;
                    break;
                }
            }
            if !exists {
                return Err(RouterError::AdapterNotFound);
            }
            for k in (i + 1)..queue.len() {
                if queue.get(k).unwrap() == addr {
                    return Err(RouterError::InvalidConfig);
                }
            }
        }
        let len = queue.len();
        env.storage().instance().set(&DataKey::WithdrawQueue, &queue);
        Self::bump_instance(&env);
        WithdrawQueueUpdated {
            curator: roles.curator,
            length: len,
        }
        .publish(&env);
        Ok(())
    }

    pub fn get_withdraw_queue(env: Env) -> Vec<Address> {
        env.storage()
            .instance()
            .get(&DataKey::WithdrawQueue)
            .unwrap_or(Vec::new(&env))
    }

    pub fn set_deposit_limit(env: Env, limit: i128) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if limit < 0 {
            return Err(RouterError::InvalidConfig);
        }
        env.storage().instance().set(&DataKey::DepositLimit, &limit);
        Self::bump_instance(&env);
        DepositLimitUpdated {
            curator: roles.curator,
            limit,
        }
        .publish(&env);
        Ok(())
    }

    pub fn get_deposit_limit(env: Env) -> i128 {
        Self::deposit_limit_val(&env)
    }

    pub fn max_deposit(env: Env) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        if Self::is_paused(&env) {
            return Ok(0);
        }
        let lim = Self::deposit_limit_val(&env);
        if lim == 0 {
            return Ok(i128::MAX);
        }
        let ta = Self::compute_total_assets(&env)?;
        if lim <= ta {
            Ok(0)
        } else {
            Ok(lim - ta)
        }
    }

    pub fn max_withdraw(env: Env, user: Address) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        let shares = Self::get_shares(&env, &user);
        if shares <= 0 {
            return Ok(0);
        }
        let ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env.clone());
        let user_assets = Self::assets_for(shares, ta, ts)?;
        let liquid = Self::compute_total_assets(&env)?;
        Ok(if user_assets < liquid {
            user_assets
        } else {
            liquid
        })
    }

    pub fn max_mint(env: Env) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        if Self::is_paused(&env) {
            return Ok(0);
        }
        let lim = Self::deposit_limit_val(&env);
        if lim == 0 {
            return Ok(i128::MAX);
        }
        let ta = Self::compute_total_assets(&env)?;
        if lim <= ta {
            return Ok(0);
        }
        let eff_ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env);
        Self::shares_for(lim - ta, eff_ta, ts)
    }

    pub fn max_redeem(env: Env, user: Address) -> Result<i128, RouterError> {
        Self::require_not_reentrant(&env)?;
        let shares = Self::get_shares(&env, &user);
        if shares <= 0 {
            return Ok(0);
        }
        let eff_ta = Self::effective_total_assets(&env)?;
        let ts = Self::total_shares(env.clone());
        let liquid = Self::compute_total_assets(&env)?;
        let liquid_shares = Self::shares_for(liquid, eff_ta, ts)?;
        Ok(if shares < liquid_shares {
            shares
        } else {
            liquid_shares
        })
    }

    pub fn set_supply_queue(env: Env, queue: Vec<Address>) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        let list = Self::adapters(&env);
        for i in 0..queue.len() {
            let addr = queue.get(i).unwrap();
            let mut found = false;
            for j in 0..list.len() {
                if list.get(j).unwrap().adapter == addr {
                    found = true;
                    break;
                }
            }
            if !found {
                return Err(RouterError::AdapterNotFound);
            }
            for k in (i + 1)..queue.len() {
                if queue.get(k).unwrap() == addr {
                    return Err(RouterError::InvalidConfig);
                }
            }
        }
        let length = queue.len();
        env.storage().instance().set(&DataKey::SupplyQueue, &queue);
        Self::bump_instance(&env);
        SupplyQueueUpdated {
            curator: roles.curator,
            length,
        }
        .publish(&env);
        Ok(())
    }

    pub fn get_supply_queue(env: Env) -> Vec<Address> {
        env.storage()
            .instance()
            .get(&DataKey::SupplyQueue)
            .unwrap_or_else(|| Vec::new(&env))
    }

    pub fn lost_assets(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::LostAssets)
            .unwrap_or(0)
    }

    pub fn set_rebalance_cooldown(env: Env, cooldown_secs: u64) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if cooldown_secs > 86_400 {
            return Err(RouterError::InvalidConfig);
        }
        env.storage()
            .instance()
            .set(&DataKey::RebalanceCooldownSecs, &cooldown_secs);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn rebalance_cooldown(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::RebalanceCooldownSecs)
            .unwrap_or(0)
    }

    /// Returns the live utilization-tapered effective cap in stroops for `adapter`.
    pub fn get_dynamic_cap(env: Env, adapter: Address) -> Result<i128, RouterError> {
        let list = Self::adapters(&env);
        let ta = Self::compute_total_assets(&env)?;
        for i in 0..list.len() {
            let cfg = list.get(i).unwrap();
            if cfg.adapter == adapter {
                let m = YieldAdapterClient::new(&env, &adapter).metrics();
                return Self::dynamic_effective_cap(&cfg, m.utilization_bps, ta);
            }
        }
        Err(RouterError::AdapterNotFound)
    }

    /// Returns live dynamic target allocations in stroops across all active adapters based on APY, risk tier, utilization headroom, and dynamic caps.
    pub fn get_dynamic_targets(env: Env) -> Result<Vec<(Address, i128)>, RouterError> {
        let list = Self::adapters(&env);
        let ta = Self::compute_total_assets(&env)?;
        let buffer_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::IdleBufferBps)
            .unwrap_or(1_000);
        let deployable = ta.saturating_sub(
            ta.checked_mul(buffer_bps as i128)
                .ok_or(RouterError::Overflow)?
                / BPS_DENOM,
        );
        let mut caps: [i128; 12] = [0; 12];
        let mut weights: [i128; 12] = [0; 12];
        let mut sum_w: i128 = 0;
        let len = (list.len() as usize).min(12);
        for i in 0..len {
            let cfg = list.get(i as u32).unwrap();
            let m = YieldAdapterClient::new(&env, &cfg.adapter).metrics();
            let dcap = Self::dynamic_effective_cap(&cfg, m.utilization_bps, ta)?;
            caps[i] = dcap;
            if dcap > 0 {
                let w = ((Self::risk_adjusted_score(m.apy_bps, cfg.risk_tier)
                    * (BPS_DENOM - m.utilization_bps as i128).max(1))
                    / BPS_DENOM)
                    .max(1);
                weights[i] = w;
                sum_w = sum_w.checked_add(w).ok_or(RouterError::Overflow)?;
            }
        }
        let mut out = Vec::new(&env);
        for i in 0..len {
            let cfg = list.get(i as u32).unwrap();
            let target = if sum_w > 0 && weights[i] > 0 {
                (deployable * weights[i] / sum_w).min(caps[i])
            } else {
                0
            };
            out.push_back((cfg.adapter, target));
        }
        Ok(out)
    }

    pub fn set_group_cap(
        env: Env,
        group: Symbol,
        max_group_bps: u32,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        if max_group_bps > 10_000 {
            return Err(RouterError::InvalidConfig);
        }
        // 0 means no limit. Under a timelock a group limit can only be added or tightened.
        let current = Self::group_cap_bps_val(&env, &group);
        if Self::timelock_seconds(env.clone()) > 0
            && current > 0
            && (max_group_bps == 0 || max_group_bps > current)
        {
            return Err(RouterError::TimelockRequired);
        }
        env.storage()
            .instance()
            .set(&DataKey::GroupCapBps(group.clone()), &max_group_bps);
        Self::bump_instance(&env);
        GroupCapUpdated {
            curator: roles.curator,
            group,
            max_group_bps,
        }
        .publish(&env);
        Ok(())
    }

    pub fn set_adapter_group(
        env: Env,
        adapter: Address,
        group: Symbol,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        let adapters = Self::adapters(&env);
        let mut found = false;
        for i in 0..adapters.len() {
            if adapters.get(i).unwrap().adapter == adapter {
                found = true;
                break;
            }
        }
        if !found {
            return Err(RouterError::AdapterNotFound);
        }
        // Moving a venue out of its group would lift that group's limit from it.
        if Self::timelock_seconds(env.clone()) > 0
            && Self::adapter_group_opt(&env, &adapter).is_some_and(|g| g != group)
        {
            return Err(RouterError::TimelockRequired);
        }
        env.storage()
            .instance()
            .set(&DataKey::AdapterGroup(adapter), &group);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn get_group_cap(env: Env, group: Symbol) -> u32 {
        Self::group_cap_bps_val(&env, &group)
    }

    fn start_rebalance_cooldown(env: &Env) -> Result<(), RouterError> {
        let cooldown: u64 = env
            .storage()
            .instance()
            .get(&DataKey::RebalanceCooldownSecs)
            .unwrap_or(0);
        let last: u64 = env
            .storage()
            .instance()
            .get(&DataKey::LastRebalanceTs)
            .unwrap_or(0);
        let now = env.ledger().timestamp();
        if cooldown > 0 && last > 0 && now < last.saturating_add(cooldown) {
            return Err(RouterError::CooldownActive);
        }
        env.storage().instance().set(&DataKey::LastRebalanceTs, &now);
        Ok(())
    }

    /// The allocator may move any amount back to cash.
    /// Morpho-V2-style permissionless deallocation from WindDown, over-utilized, or buffer-starved adapters back into vault idle.
    pub fn force_deallocate(
        env: Env,
        caller: Address,
        adapter: Address,
        amount: i128,
    ) -> Result<i128, RouterError> {
        caller.require_auth();
        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        Self::run_nonreentrant(&env, || {
            let list = Self::adapters(&env);
            let mut target_cfg: Option<AdapterConfig> = None;
            for i in 0..list.len() {
                let cfg = list.get(i).unwrap();
                if cfg.adapter == adapter {
                    target_cfg = Some(cfg);
                    break;
                }
            }
            let cfg = target_cfg.ok_or(RouterError::AdapterNotFound)?;
            if cfg.status != AdapterStatus::Active && cfg.status != AdapterStatus::WindDown {
                return Err(RouterError::AdapterNotActive);
            }

            let client = YieldAdapterClient::new(&env, &adapter);
            let metrics = client.metrics();
            let idle = Self::idle_balance(&env)?;
            let ta = Self::compute_total_assets(&env)?;
            let buffer_bps: u32 = env
                .storage()
                .instance()
                .get(&DataKey::IdleBufferBps)
                .unwrap_or(1_000);
            let target_buffer = ta
                .checked_mul(buffer_bps as i128)
                .ok_or(RouterError::Overflow)?
                / BPS_DENOM;

            // Leaving an AMM venue is a swap. If anyone could trigger it, they could first move the pool against us.
            let is_allocator = caller == Self::roles(&env)?.allocator;
            if cfg.risk_tier >= 3 && !is_allocator {
                return Err(RouterError::DeallocateNotPermitted);
            }

            let is_winddown_or_overutil = cfg.status == AdapterStatus::WindDown
                || metrics.utilization_bps > cfg.max_util_bps;
            let deficit = target_buffer.saturating_sub(idle);
            // Beyond refilling cash, this is the first half of a rebalance: `rebalance` itself does not fit in one
            // transaction on a vault with many venues. It gets the same cooldown and loss limit.
            let is_move = !is_winddown_or_overutil && amount > deficit && is_allocator;
            if !is_winddown_or_overutil && deficit <= 0 && !is_move {
                return Err(RouterError::DeallocateNotPermitted);
            }
            if is_move {
                Self::start_rebalance_cooldown(&env)?;
            }

            let mut pull = if metrics.real_assets < amount {
                metrics.real_assets
            } else {
                amount
            };
            if !is_winddown_or_overutil && !is_move {
                pull = pull.min(deficit);
            }
            if pull <= 0 {
                return Err(RouterError::InsufficientLiquidity);
            }
            let bal_before = Self::raw_token_balance(&env)?;
            client.withdraw(&pull);
            let bal_after = Self::raw_token_balance(&env)?;
            let received = bal_after
                .checked_sub(bal_before)
                .ok_or(RouterError::Overflow)?;
            // Anyone may call this, so only the allocator may accept a larger loss than a rebalance would.
            let lost = metrics.real_assets - client.real_assets() - received;
            if lost > pull * Self::max_rebalance_slippage_bps(env.clone()) as i128 / BPS_DENOM
                && (is_move || !is_allocator)
            {
                return Err(RouterError::SlippageExceeded);
            }
            Self::add_tracked_idle(&env, received)?;
            Self::bump_instance(&env);

            ForceDeallocated {
                caller,
                adapter,
                amount: received,
            }
            .publish(&env);
            Ok(received)
        })
    }

    // --- Timelocked WASM Upgradeability (24h User Exit Window) ---

    pub fn submit_upgrade(env: Env, wasm_hash: BytesN<32>) -> Result<u64, RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        Self::assert_not_abdicated(&env, Symbol::new(&env, "upgrade"))?;
        let timelock = Self::timelock_seconds(env.clone());
        let executable_at = env.ledger().timestamp().saturating_add(timelock);
        let pending = PendingUpgrade {
            wasm_hash: wasm_hash.clone(),
            executable_at,
        };
        env.storage()
            .instance()
            .set(&DataKey::PendingUpgrade, &pending);
        Self::bump_instance(&env);
        UpgradeSubmitted {
            owner: roles.owner,
            wasm_hash,
            executable_at,
        }
        .publish(&env);
        Ok(executable_at)
    }

    pub fn accept_upgrade(env: Env) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        Self::assert_not_abdicated(&env, Symbol::new(&env, "upgrade"))?;
        let pending: PendingUpgrade = env
            .storage()
            .instance()
            .get(&DataKey::PendingUpgrade)
            .ok_or(RouterError::NoPendingUpgrade)?;
        if env.ledger().timestamp() < pending.executable_at {
            return Err(RouterError::TimelockNotElapsed);
        }
        env.storage().instance().remove(&DataKey::PendingUpgrade);
        Self::bump_instance(&env);
        UpgradeAccepted {
            owner: roles.owner,
            wasm_hash: pending.wasm_hash.clone(),
        }
        .publish(&env);
        #[allow(deprecated)]
        env.deployer()
            .update_current_contract_wasm(pending.wasm_hash);
        Ok(())
    }

    pub fn revoke_pending_upgrade(env: Env) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        if !env.storage().instance().has(&DataKey::PendingUpgrade) {
            return Err(RouterError::NoPendingUpgrade);
        }
        env.storage().instance().remove(&DataKey::PendingUpgrade);
        Self::bump_instance(&env);
        UpgradeRevoked {
            guardian: roles.guardian,
        }
        .publish(&env);
        Ok(())
    }

    pub fn pending_upgrade(env: Env) -> Option<PendingUpgrade> {
        env.storage().instance().get(&DataKey::PendingUpgrade)
    }

    // --- Morpho Vault V2 Primitives: firstTotalAssets, abdicate, maxRate ---

    fn anchor_first_total_assets(env: &Env, current_total_assets: i128) -> i128 {
        let seq = env.ledger().sequence();
        if let Some((stored_seq, stored_assets)) = env
            .storage()
            .instance()
            .get::<_, (u32, i128)>(&DataKey::FirstTotalAssets)
        {
            if stored_seq == seq && stored_assets > 0 {
                return stored_assets;
            }
        }
        if current_total_assets > 0 {
            env.storage()
                .instance()
                .set(&DataKey::FirstTotalAssets, &(seq, current_total_assets));
        }
        current_total_assets
    }

    pub fn first_total_assets(env: Env) -> i128 {
        let seq = env.ledger().sequence();
        if let Some((stored_seq, stored_assets)) = env
            .storage()
            .instance()
            .get::<_, (u32, i128)>(&DataKey::FirstTotalAssets)
        {
            if stored_seq == seq {
                return stored_assets;
            }
        }
        0
    }

    fn assert_not_abdicated(env: &Env, selector: Symbol) -> Result<(), RouterError> {
        let abdicated: bool = env
            .storage()
            .instance()
            .get(&DataKey::Abdicated(selector))
            .unwrap_or(false);
        if abdicated {
            return Err(RouterError::SelectorAbdicated);
        }
        Ok(())
    }

    pub fn abdicate(env: Env, selector: Symbol) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.owner.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::Abdicated(selector.clone()), &true);
        Self::bump_instance(&env);
        SelectorAbdicatedEvent {
            selector,
            by: roles.owner,
        }
        .publish(&env);
        Ok(())
    }

    pub fn is_abdicated(env: Env, selector: Symbol) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::Abdicated(selector))
            .unwrap_or(false)
    }

    pub fn set_max_rate_bps(env: Env, max_rate_bps: u32) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.curator.require_auth();
        Self::assert_not_abdicated(&env, Symbol::new(&env, "max_rate"))?;
        if max_rate_bps > MAX_MAX_RATE_BPS {
            return Err(RouterError::InvalidConfig);
        }
        env.storage()
            .instance()
            .set(&DataKey::MaxRateBps, &max_rate_bps);
        env.storage()
            .instance()
            .set(&DataKey::LastRateAccrualTs, &env.ledger().timestamp());
        Self::bump_instance(&env);
        MaxRateUpdated { max_rate_bps }.publish(&env);
        Ok(())
    }

    /// Curator sets the share of a position that a rehearsed exit must return before a venue gets money.
    /// Once a timelock is active the floor can only be raised.
    pub fn set_min_exit_bps(env: Env, min_exit_bps: u32) -> Result<(), RouterError> {
        Self::roles(&env)?.curator.require_auth();
        if min_exit_bps > BPS_DENOM as u32 {
            return Err(RouterError::InvalidConfig);
        }
        if min_exit_bps < Self::min_exit_bps(env.clone()) && Self::timelock_seconds(env.clone()) > 0
        {
            return Err(RouterError::TimelockRequired);
        }
        env.storage()
            .instance()
            .set(&DataKey::MinExitBps, &min_exit_bps);
        Self::bump_instance(&env);
        MinExitUpdated { min_exit_bps }.publish(&env);
        Ok(())
    }

    pub fn min_exit_bps(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::MinExitBps)
            .unwrap_or(0)
    }

    /// Rehearses a full exit from one venue: what the vault books there, and what comes back right now.
    /// Anyone can simulate it. No state changes, because the rehearsal is rolled back.
    pub fn exit_leg(env: Env, adapter: Address) -> Result<ExitLeg, RouterError> {
        Self::run_nonreentrant(&env, || {
            if !Self::adapters(&env).iter().any(|cfg| cfg.adapter == adapter) {
                return Err(RouterError::AdapterNotFound);
            }
            let claimed = match YieldAdapterClient::new(&env, &adapter).try_real_assets() {
                Ok(Ok(v)) => v,
                _ => 0,
            };
            let recoverable_bps = Self::rehearse_exit(&env, &adapter, 0)?;
            Ok(ExitLeg {
                claimed,
                recoverable: claimed
                    .checked_mul(recoverable_bps as i128)
                    .ok_or(RouterError::Overflow)?
                    / BPS_DENOM,
                recoverable_bps,
                adapter,
            })
        })
    }

    pub fn max_rate_bps(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::MaxRateBps)
            .unwrap_or(0)
    }
}

#[cfg(test)]
mod test;

#[cfg(test)]
mod test_exit;

#[cfg(test)]
mod test_audit;
mod test_isolation;
mod test_sandwich;
