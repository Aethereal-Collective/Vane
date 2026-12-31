//! Share balances and allowances.

use crate::contract::VaneRouter;
use crate::keys::DataKey;
use crate::types::AllowanceValue;
use soroban_sdk::{Address, Env};

impl VaneRouter {
    pub(crate) fn get_shares(env: &Env, user: &Address) -> i128 {
        let key = DataKey::ShareBalance(user.clone());
        let bal: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        if bal > 0 {
            Self::bump_persistent(env, &key);
        }
        bal
    }

    pub(crate) fn set_shares(env: &Env, user: &Address, amount: i128) {
        let key = DataKey::ShareBalance(user.clone());
        if amount <= 0 {
            env.storage().persistent().remove(&key);
        } else {
            env.storage().persistent().set(&key, &amount);
            Self::bump_persistent(env, &key);
        }
    }

    pub(crate) fn get_allowance_entry(
        env: &Env,
        from: &Address,
        spender: &Address,
    ) -> AllowanceValue {
        let key = DataKey::Allowance(from.clone(), spender.clone());
        let val: AllowanceValue = env
            .storage()
            .temporary()
            .get(&key)
            .unwrap_or(AllowanceValue {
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

    pub(crate) fn set_allowance_entry(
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
            env.storage()
                .temporary()
                .extend_ttl(&key, live_for, live_for);
        }
    }
}
