//! Events published by the vault.

use soroban_sdk::{contractevent, Address, BytesN, String, Symbol};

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
