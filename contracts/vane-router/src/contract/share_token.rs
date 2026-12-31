//! The vault share as a SEP-41 token.

use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::{Approved, Transferred, VaultMetadataUpdated};
use crate::keys::DataKey;
use soroban_sdk::{contractimpl, Address, Env, MuxedAddress, String, Symbol};

#[contractimpl]
impl VaneRouter {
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

    pub fn set_vault_metadata(env: Env, name: String, symbol: String) -> Result<(), RouterError> {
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
        Self::set_allowance_entry(
            &env,
            &from,
            &spender,
            next_allowance,
            entry.expiration_ledger,
        );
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
}
