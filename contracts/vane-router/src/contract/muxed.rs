//! Partner sub-accounts (CAP-84) and quarantined deposits.

use crate::constants::MAX_ADAPTERS;
use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::{
    DepositQuarantined, MuxedOwnerRegistered, MuxedSurplusReconciled, QuarantineClaimed,
};
use crate::keys::DataKey;
use soroban_sdk::{contractimpl, token, Address, Env, MuxedAddress};

#[contractimpl]
impl VaneRouter {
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

            let shares = Self::shares_for(amount, total_assets_before, total_shares_before)?;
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
        token::Client::new(&env, &asset).transfer(
            &env.current_contract_address(),
            &recipient,
            &q_amt,
        );
        Self::bump_instance(&env);
        QuarantineClaimed {
            muxed_id,
            recipient,
            amount: q_amt,
        }
        .publish(&env);
        Ok(q_amt)
    }
}
