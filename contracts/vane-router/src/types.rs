//! Data stored by the vault or returned to callers.

use soroban_sdk::{contracttype, Address, BytesN, String, Symbol};

/// One venue as the harvest read it: index in the adapter list, assets, APY and utilization in bps.
pub(crate) type CachedVenue = (u32, i128, u32, u32);

/// Realized yield, curator fee shares, treasury fee shares, total assets, and the venues read on the way.
pub(crate) type HarvestOutcome = (i128, i128, i128, i128, [CachedVenue; 12], usize);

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
