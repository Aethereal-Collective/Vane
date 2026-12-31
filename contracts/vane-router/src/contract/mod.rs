//! The contract type and everything a user, wallet or role can call.
//! Shared logic lives in `logic`.

mod adapters;
mod admin;
mod allocation;
mod deallocate;
mod emergency;
mod exact_shares;
mod limits;
mod muxed;
mod performance_fee;
mod previews;
mod price_guards;
mod profit_unlock;
mod redeem_queue;
mod safeguards;
mod share_token;
mod timelock;
mod upgrade;
mod vault;
mod views;

use soroban_sdk::contract;

#[contract]
pub struct VaneRouter;
