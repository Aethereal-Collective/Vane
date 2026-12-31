//! Timelocked contract upgrades.

use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::{UpgradeAccepted, UpgradeRevoked, UpgradeSubmitted};
use crate::keys::DataKey;
use crate::types::PendingUpgrade;
use soroban_sdk::{contractimpl, BytesN, Env, Symbol};

#[contractimpl]
impl VaneRouter {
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
}
