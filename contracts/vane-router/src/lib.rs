//! Vane router: a curated vault that tests a venue's exit before funding it.
//!
//! - `contract`: what users, wallets and roles can call
//! - `logic`: shared accounting, routing and safety checks
//! - `types`, `keys`, `errors`, `events`: the data the contract stores and publishes
#![no_std]

mod constants;
mod contract;
mod errors;
mod events;
mod interfaces;
mod keys;
mod logic;
mod types;

pub use contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
pub use errors::RouterError;
pub use events::*;
pub use interfaces::*;
pub use keys::DataKey;
pub use types::*;

#[cfg(test)]
mod test;
#[cfg(test)]
mod test_audit;
#[cfg(test)]
mod test_exit;
#[cfg(test)]
mod test_isolation;
#[cfg(test)]
mod test_sandwich;
