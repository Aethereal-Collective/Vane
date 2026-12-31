//! Contracts the vault calls: yield adapters and the price oracle.

use crate::types::{OracleAsset, PriceData, VenueMetrics};
use soroban_sdk::{contractclient, Env, Vec};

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

#[allow(dead_code)]
#[contractclient(name = "ReflectorClient")]
pub trait ReflectorInterface {
    fn decimals(env: Env) -> u32;
    fn lastprice(env: Env, asset: OracleAsset) -> Option<PriceData>;
    fn prices(env: Env, asset: OracleAsset, records: u32) -> Option<Vec<PriceData>>;
}
