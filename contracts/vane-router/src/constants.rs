//! Limits and fixed-point scales used across the vault.

pub(crate) const INSTANCE_TTL_THRESHOLD: u32 = 17_280 * 30;
pub(crate) const INSTANCE_TTL_EXTEND: u32 = 17_280 * 150;
pub(crate) const PERSISTENT_TTL_THRESHOLD: u32 = 17_280 * 30;
pub(crate) const PERSISTENT_TTL_EXTEND: u32 = 17_280 * 180;

pub(crate) const SCALE: i128 = 10_000_000; // 1e7 Stellar standard precision
pub(crate) const VIRTUAL_OFFSET: i128 = 1_000_000; // Virtual share/asset offset (0.1 USDC scale, anti-inflation)
pub(crate) const BPS_DENOM: i128 = 10_000;
pub(crate) const MAX_PERFORMANCE_FEE_BPS: u32 = 2_000; // Hard-capped at 20%
pub(crate) const MAX_UTIL_HARD_CAP_BPS: u32 = 9_000; // Absolute 90% utilization ceiling (protects withdrawal liquidity)
pub(crate) const CURATOR_FEE_SPLIT_BPS: i128 = 7_000; // 70% Curator / 30% Protocol Treasury
pub(crate) const MAX_ADAPTERS: u32 = 12;
pub(crate) const MAX_AUTO_ROUTE_HOPS: u32 = 3;
/// A venue that fails its exit test is skipped by automatic routing for this long, so it cannot block the others.
pub(crate) const EXIT_RETRY_SECS: u64 = 3_600;
pub(crate) const MIN_ROUTE_AMOUNT: i128 = 1_000_000; // 0.1 token (7 decimals) minimum to avoid dust AMM swaps
pub(crate) const MAX_TIMELOCK_SECONDS: u64 = 604_800; // 7 days max
pub(crate) const MAX_PROFIT_UNLOCK_SECONDS: u64 = 604_800; // 7 days max
pub(crate) const MAX_MAX_RATE_BPS: u32 = 20_000; // 200% APR ceiling (Morpho Vault V2 MAX_MAX_RATE parity)
pub(crate) const SECONDS_PER_YEAR: i128 = 31_536_000;
/// Adapters end an exit rehearsal by failing with `salt << 14 | recovered_bps`, which rolls it back.
pub(crate) const REHEARSAL_BPS_BITS: u32 = 14;
