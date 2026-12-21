mod common;

use common::Pool;
use skillsync_contract::{
    ContractError, DaoResolutionResult, SessionStatus, DAO_FALLBACK_LEDGERS,
};
use soroban_sdk::{
    contract, contractimpl, contracttype, testutils::{Events, Ledger}, Bytes, Env, String,
};

#[contracttype]
#[derive(Clone)]
enum MockDaoKey {
    Resolution(u64),
    Submitted(u64),
}

#[contract]
pub struct MockDisputeDao;

#[contractimpl]
impl MockDisputeDao {
    pub fn submit_dispute(env: Env, _session_id: Bytes, proposal_id: u64, _amount: i128) {
        env.storage()
            .persistent()
            .set(&MockDaoKey::Submitted(proposal_id), &true);
    }

    pub fn set_resolution(
        env: Env,
        proposal_id: u64,
        resolved: bool,
        buyer_share: i128,
        seller_share: i128,
    ) {
        let res = DaoResolutionResult {
            resolved,
            buyer_share,
            seller_share,
        };
        env.storage()
            .persistent()
            .set(&MockDaoKey::Resolution(proposal_id), &res);
    }

    pub fn get_resolution(env: Env, proposal_id: u64) -> DaoResolutionResult {
        env.storage()
            .persistent()
            .get(&MockDaoKey::Resolution(proposal_id))
            .unwrap_or(DaoResolutionResult {
                resolved: false,
                buyer_share: 0,
                seller_share: 0,
            })
    }
}

#[test]
fn set_dispute_dao_requires_admin() {
    let p = Pool::new();
    let dao_id = p.env.register(MockDisputeDao, ());
    let err = p
        .client()
        .try_set_dispute_dao(&p.buyer, &dao_id)
        .unwrap_err()
        .unwrap();
    assert_eq!(err, ContractError::NotAdmin.into());

    p.client().set_dispute_dao(&p.admin, &dao_id);
}

#[test]
fn dao_dispute_resolution_happy_path() {
    let p = Pool::new();
    let dao_id = p.env.register(MockDisputeDao, ());
    let dao_client = MockDisputeDaoClient::new(&p.env, &dao_id);

    p.client().set_dispute_dao(&p.admin, &dao_id);

    let id = p.lock(1, 1_000);
    p.client()
        .open_dispute(&id, &p.buyer, &String::from_str(&p.env, "late delivery"));

    p.client().resolve_dispute_via_dao(&id, &42);
    assert!(!p.env.events().all().is_empty());

    // Cannot execute before voting is complete
    let err = p
        .client()
        .try_execute_dao_resolution(&id)
        .unwrap_err()
        .unwrap();
    assert_eq!(err, ContractError::DaoVotingNotComplete.into());

    // DAO votes on buyer_share=700, seller_share=300
    dao_client.set_resolution(&42, &true, &700, &300);

    p.client().execute_dao_resolution(&id);

    let session = p.client().get_session(&id);
    assert_eq!(session.status, SessionStatus::Resolved);
    assert_eq!(p.balance(&p.buyer), 99_000 + 700);
    assert_eq!(p.balance(&p.seller), 300);
}

#[test]
fn admin_fallback_after_10000_ledgers_and_dao_override() {
    let p = Pool::new();
    let dao_id = p.env.register(MockDisputeDao, ());
    let dao_client = MockDisputeDaoClient::new(&p.env, &dao_id);

    p.client().set_dispute_dao(&p.admin, &dao_id);

    let id = p.lock(2, 1_000);
    p.client()
        .open_dispute(&id, &p.buyer, &String::from_str(&p.env, "quality issue"));
    p.client().resolve_dispute_via_dao(&id, &99);

    // Admin cannot resolve before 10,000 ledgers
    let err = p
        .client()
        .try_resolve_dispute(&id, &p.admin, &500, &500)
        .unwrap_err()
        .unwrap();
    assert_eq!(err, ContractError::DaoFallbackNotReached.into());

    // Advance 10,000 ledgers
    p.env
        .ledger()
        .with_mut(|l| l.sequence_number += DAO_FALLBACK_LEDGERS);

    // Admin fallback succeeds
    p.client().resolve_dispute(&id, &p.admin, &500, &500);
    let session = p.client().get_session(&id);
    assert_eq!(session.status, SessionStatus::Resolved);

    // DAO resolution still overrides any admin resolution
    dao_client.set_resolution(&99, &true, &800, &200);
    p.client().execute_dao_resolution(&id);
    let session_after = p.client().get_session(&id);
    assert_eq!(session_after.status, SessionStatus::Resolved);
}
