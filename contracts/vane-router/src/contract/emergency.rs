//! Pausing, impairing venues and the post-quantum guardian key.

use crate::contract::{VaneRouter, VaneRouterArgs, VaneRouterClient};
use crate::errors::RouterError;
use crate::events::{
    AdapterForceImpaired, AdapterImpaired, GuardianPqKeyUpdated, PausedToggled, PqEmergencyExecuted,
};
use crate::interfaces::YieldAdapterClient;
use crate::keys::DataKey;
use crate::types::AdapterStatus;
use soroban_sdk::{contractimpl, xdr::ToXdr, Address, Bytes, BytesN, Env, Symbol};

#[contractimpl]
impl VaneRouter {
    /// Guardian emergency pause toggle (halts deposits and rebalances; withdrawals remain open).
    pub fn emergency_pause(env: Env, paused: bool) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        env.storage().instance().set(&DataKey::Paused, &paused);
        Self::bump_instance(&env);

        PausedToggled {
            guardian: roles.guardian,
            paused,
        }
        .publish(&env);
        Ok(())
    }

    /// Guardian marks an impaired adapter and immediately unwinds all liquid assets back to vault idle balance.
    pub fn mark_impaired_and_unwind(env: Env, adapter: Address) -> Result<i128, RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();

        Self::run_nonreentrant(&env, || {
            let mut list = Self::adapters(&env);
            let mut found = false;
            let mut already_lost = false;
            for i in 0..list.len() {
                let mut cfg = list.get(i).unwrap();
                if cfg.adapter == adapter {
                    already_lost = cfg.status == AdapterStatus::Impaired;
                    cfg.status = AdapterStatus::Impaired;
                    cfg.max_allocation_bps = 0;
                    cfg.max_absolute_cap = 0;
                    list.set(i, cfg);
                    found = true;
                    break;
                }
            }
            if !found {
                return Err(RouterError::AdapterNotFound);
            }
            Self::set_adapters(&env, &list);
            env.storage()
                .instance()
                .remove(&DataKey::PendingCap(adapter.clone()));

            let bal_before = Self::raw_token_balance(&env)?;
            let client = YieldAdapterClient::new(&env, &adapter);
            let pre_principal = client.metrics().principal;
            let _recovered = client.emergency_unwind();
            let bal_after = Self::raw_token_balance(&env)?;
            let actual_received = bal_after
                .checked_sub(bal_before)
                .ok_or(RouterError::Overflow)?;
            // A venue impaired earlier was already counted as lost, so what it returns now reduces that figure.
            let lost_delta = if already_lost {
                -actual_received
            } else {
                (pre_principal - actual_received).max(0)
            };
            let lost = (Self::lost_assets(env.clone()) + lost_delta).max(0);
            env.storage().instance().set(&DataKey::LostAssets, &lost);
            Self::add_tracked_idle(&env, actual_received)?;
            Self::settle_loss(&env, Self::readable_total_assets(&env)?);
            Self::bump_instance(&env);

            AdapterImpaired {
                guardian: roles.guardian,
                adapter,
                recovered_assets: actual_received,
            }
            .publish(&env);
            Ok(actual_received)
        })
    }

    pub(crate) fn apply_force_mark_impaired(
        env: &Env,
        guardian: Address,
        adapter: Address,
    ) -> Result<(), RouterError> {
        let mut list = Self::adapters(env);
        let mut found = false;
        for i in 0..list.len() {
            let mut cfg = list.get(i).unwrap();
            if cfg.adapter == adapter {
                cfg.status = AdapterStatus::Impaired;
                cfg.max_allocation_bps = 0;
                cfg.max_absolute_cap = 0;
                list.set(i, cfg);
                found = true;
                break;
            }
        }
        if !found {
            return Err(RouterError::AdapterNotFound);
        }
        Self::set_adapters(env, &list);
        env.storage()
            .instance()
            .remove(&DataKey::PendingCap(adapter.clone()));
        let shortfall = Self::settle_loss(env, Self::readable_total_assets(env)?);
        let lost = Self::lost_assets(env.clone())
            .checked_add(shortfall)
            .ok_or(RouterError::Overflow)?;
        env.storage().instance().set(&DataKey::LostAssets, &lost);
        Self::bump_instance(env);

        AdapterForceImpaired { guardian, adapter }.publish(env);
        Ok(())
    }

    pub(crate) fn build_pq_pause_message(
        env: &Env,
        paused: bool,
        nonce: u64,
        deadline: u64,
    ) -> Bytes {
        let mut msg = Bytes::from_slice(env, b"pause:");
        msg.push_back(if paused { 1u8 } else { 0u8 });
        msg.extend_from_slice(&nonce.to_be_bytes());
        msg.extend_from_slice(&deadline.to_be_bytes());
        msg.append(&env.current_contract_address().to_xdr(env));
        let net_id: Bytes = env.ledger().network_id().into();
        msg.append(&net_id);
        msg
    }

    pub(crate) fn build_pq_impair_message(
        env: &Env,
        adapter: &Address,
        nonce: u64,
        deadline: u64,
    ) -> Bytes {
        let mut msg = Bytes::from_slice(env, b"impair:");
        msg.append(&adapter.to_xdr(env));
        msg.extend_from_slice(&nonce.to_be_bytes());
        msg.extend_from_slice(&deadline.to_be_bytes());
        msg.append(&env.current_contract_address().to_xdr(env));
        let net_id: Bytes = env.ledger().network_id().into();
        msg.append(&net_id);
        msg
    }

    pub(crate) fn verify_and_consume_pq_sig(
        env: &Env,
        msg: &Bytes,
        nonce: u64,
        deadline: u64,
        signature: &BytesN<3309>,
    ) -> Result<(), RouterError> {
        let pk: BytesN<1952> = env
            .storage()
            .instance()
            .get(&DataKey::GuardianPqKey)
            .ok_or(RouterError::PqKeyNotConfigured)?;
        let current_nonce: u64 = env
            .storage()
            .instance()
            .get(&DataKey::GuardianPqNonce)
            .unwrap_or(0);
        if nonce != current_nonce {
            return Err(RouterError::InvalidPqNonce);
        }
        if env.ledger().timestamp() > deadline {
            return Err(RouterError::SignatureExpired);
        }
        let ctx = Bytes::from_slice(env, b"VANE_PQ_GUARDIAN_V1");
        env.crypto().ml_dsa_65_verify(&pk, msg, signature, &ctx);
        let next_nonce = current_nonce.checked_add(1).ok_or(RouterError::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::GuardianPqNonce, &next_nonce);
        Ok(())
    }

    /// Guardian emergency isolation without any external adapter calls (un-brickable if adapter panics/reverts).
    pub fn force_mark_impaired(env: Env, adapter: Address) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        Self::apply_force_mark_impaired(&env, roles.guardian, adapter)
    }

    /// Protocol 30 CAP-87: Guardian configures a NIST FIPS-204 ML-DSA-65 post-quantum public key for the Guardian kill-switch.
    pub fn set_guardian_pq_key(env: Env, pq_public_key: BytesN<1952>) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::GuardianPqKey, &pq_public_key);
        Self::bump_instance(&env);
        GuardianPqKeyUpdated {
            owner: roles.guardian,
            key_len: 1952,
        }
        .publish(&env);
        Ok(())
    }

    pub fn clear_guardian_pq_key(env: Env) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        roles.guardian.require_auth();
        env.storage().instance().remove(&DataKey::GuardianPqKey);
        Self::bump_instance(&env);
        Ok(())
    }

    /// Protocol 30 CAP-87: Post-Quantum ML-DSA-65 emergency pause toggle (permissionless relay with valid PQ signature).
    pub fn pq_emergency_pause(
        env: Env,
        paused: bool,
        nonce: u64,
        deadline: u64,
        signature: BytesN<3309>,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        let msg = Self::build_pq_pause_message(&env, paused, nonce, deadline);
        Self::verify_and_consume_pq_sig(&env, &msg, nonce, deadline, &signature)?;
        env.storage().instance().set(&DataKey::Paused, &paused);
        Self::bump_instance(&env);

        PausedToggled {
            guardian: roles.guardian,
            paused,
        }
        .publish(&env);
        PqEmergencyExecuted {
            action: Symbol::new(&env, "pause"),
            nonce,
        }
        .publish(&env);
        Ok(())
    }

    /// Protocol 30 CAP-87: Post-Quantum ML-DSA-65 emergency adapter impairment isolation.
    pub fn pq_force_mark_impaired(
        env: Env,
        adapter: Address,
        nonce: u64,
        deadline: u64,
        signature: BytesN<3309>,
    ) -> Result<(), RouterError> {
        let roles = Self::roles(&env)?;
        let msg = Self::build_pq_impair_message(&env, &adapter, nonce, deadline);
        Self::verify_and_consume_pq_sig(&env, &msg, nonce, deadline, &signature)?;
        Self::apply_force_mark_impaired(&env, roles.guardian, adapter)?;
        PqEmergencyExecuted {
            action: Symbol::new(&env, "impair"),
            nonce,
        }
        .publish(&env);
        Ok(())
    }
}
