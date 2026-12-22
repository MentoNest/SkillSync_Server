mod common;
use common::Pool;
use skillsync_contract::{
    admin_payload_for_fee, ContractError as Error, FundsLocked, Initialized, SessionStatus,
    DISPUTE_WINDOW,
};
use soroban_sdk::{
    testutils::{Address as _, Events, Ledger},
    Address, BytesN, Event, Executable, String,
};

#[test]
fn readiness_and_lock_metadata_are_indexable() {
    let p = Pool::new();
    let c = p.client();
    let ready = Initialized {
        admins: soroban_sdk::vec![&p.env, p.admin.clone(), p.admin2.clone()],
        threshold: 2,
        dispute_window: DISPUTE_WINDOW,
    };
    assert_eq!(
        p.env.events().all().events(),
        &[ready.to_xdr(&p.env, &p.id)]
    );
    assert_eq!(
        c.try_initialize(
            &soroban_sdk::vec![&p.env, p.admin.clone(), p.admin2.clone()],
            &2,
            &p.treasury
        ),
        Err(Ok(Error::AlreadyInitialized))
    );
    assert!(p.env.events().all().events().is_empty());
    p.env.ledger().set_timestamp(125);
    let id = p.lock(1, 250);
    let locked = FundsLocked {
        session_id: id,
        buyer: p.buyer.clone(),
        seller: p.seller.clone(),
        amount: 250,
        timestamp: 125,
        token: p.token.clone(),
        expires_at: p.env.ledger().sequence() + 30_000,
    };
    assert_eq!(
        p.env.events().all().filter_by_contract(&p.id).events(),
        &[locked.to_xdr(&p.env, &p.id)]
    );
    assert_eq!(p.balance(&p.id), 250);
}

#[test]
fn set_admins_bootstraps_the_multisig_without_a_legacy_single_admin() {
    let env = soroban_sdk::Env::default();
    env.mock_all_auths();
    let contract_id = env.register(skillsync_contract::SkillSyncContract, ());
    let client = skillsync_contract::SkillSyncContractClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let second_admin = Address::generate(&env);
    let admins = soroban_sdk::vec![&env, admin.clone(), second_admin.clone()];

    client.set_admins(&admins, &2);
    assert_eq!(client.get_admin(), Some(admin.clone()));

    let payload = admin_payload_for_fee(&env, 425);
    let proposal_id = client.get_admin_proposal_id(&payload);
    client.submit_admin_proposal(&second_admin, &proposal_id, &payload);
    assert_eq!(
        client.try_set_platform_fee(&second_admin, &425),
        Err(Ok(Error::ProposalNotApproved))
    );
    client.approve_admin_proposal(&admin, &proposal_id);
    client.set_platform_fee(&second_admin, &425);
    assert_eq!(client.get_platform_fee(), 425);
}

#[test]
fn admin_and_session_roles_are_not_interchangeable() {
    let p = Pool::new();
    let c = p.client();
    let id = p.lock(1, 1000);
    let hash = BytesN::from_array(&p.env, &[0; 32]);
    let denied = Err(Ok(Error::NotAdmin));
    assert_eq!(c.try_set_platform_fee(&p.buyer, &10), denied);
    assert_eq!(c.try_set_treasury(&p.seller, &p.seller), denied);
    assert_eq!(c.try_set_max_session_duration(&p.buyer, &10), denied);
    assert_eq!(c.try_upgrade(&p.seller, &hash), denied);
    assert_eq!(
        c.try_complete_session(&id, &p.buyer),
        Err(Ok(Error::NotSeller))
    );
    assert_eq!(
        c.try_refund_session(&id, &p.seller),
        Err(Ok(Error::NotBuyer))
    );
    c.complete_session(&id, &p.seller);
    assert_eq!(
        c.try_approve_session(&id, &p.seller),
        Err(Ok(Error::NotBuyer))
    );
    let reason = String::from_str(&p.env, "delivery");
    assert_eq!(
        c.try_open_dispute(&id, &p.admin, &reason),
        Err(Ok(Error::Unauthorized))
    );
    c.open_dispute(&id, &p.buyer, &reason);
    assert_eq!(c.try_resolve_dispute(&id, &p.buyer, &0, &1000), denied);
    p.approve_dispute(&id, 0, 1000);
    c.resolve_dispute(&id, &p.admin, &0, &1000);
    let second = p.lock(2, 500);
    c.open_dispute(&second, &p.seller, &reason);
    let third = p.lock(3, 500);
    c.refund_session(&third, &p.buyer);
}

#[test]
fn zero_wasm_hash_is_rejected() {
    let p = Pool::new();
    let c = p.client();
    let zero_hash = BytesN::from_array(&p.env, &[0; 32]);

    assert_eq!(
        c.try_upgrade(&p.admin, &zero_hash),
        Err(Ok(Error::InvalidWasmHash))
    );
}

#[test]
fn critical_actions_need_distinct_admin_approvals() {
    let p = Pool::new();
    let c = p.client();
    let payload = admin_payload_for_fee(&p.env, 375);
    let proposal_id = c.get_admin_proposal_id(&payload);

    c.submit_admin_proposal(&p.admin, &proposal_id, &payload);
    assert_eq!(
        c.try_set_platform_fee(&p.admin, &375),
        Err(Ok(Error::ProposalNotApproved))
    );
    assert_eq!(
        c.try_approve_admin_proposal(&p.admin, &proposal_id),
        Err(Ok(Error::ProposalAlreadyApproved))
    );
    c.approve_admin_proposal(&p.admin2, &proposal_id);
    c.set_platform_fee(&p.admin, &375);
    assert_eq!(c.get_platform_fee(), 375);
    assert_eq!(
        c.try_set_platform_fee(&p.admin, &375),
        Err(Ok(Error::InvalidProposal))
    );
}

#[test]
fn treasury_and_duration_changes_are_bound_to_approved_payloads() {
    let p = Pool::new();
    let c = p.client();
    let treasury = Address::generate(&p.env);
    assert_eq!(
        c.try_set_treasury(&p.admin, &treasury),
        Err(Ok(Error::ProposalNotFound))
    );
    p.approve_treasury(&treasury);
    c.set_treasury(&p.admin, &treasury);
    assert_eq!(c.get_treasury(), Some(treasury));

    assert_eq!(
        c.try_set_max_session_duration(&p.admin, &10),
        Err(Ok(Error::ProposalNotFound))
    );
    p.approve_duration(10);
    c.set_max_session_duration(&p.admin, &10);
    assert_eq!(c.get_max_session_duration(), 10);
}

#[test]
fn knowing_the_role_address_does_not_authorize_a_call() {
    let p = Pool::new();
    let c = p.client();
    let id = p.lock(1, 500);
    let done = p.lock(2, 500);
    c.complete_session(&done, &p.seller);
    let disputed = p.lock(3, 500);
    let reason = String::from_str(&p.env, "delivery");
    c.open_dispute(&disputed, &p.seller, &reason);
    p.env.set_auths(&[]);
    assert!(c.try_set_platform_fee(&p.admin, &100).is_err());
    assert!(c.try_set_treasury(&p.admin, &p.buyer).is_err());
    assert!(c.try_set_max_session_duration(&p.admin, &10).is_err());
    assert!(c
        .try_upgrade(&p.admin, &BytesN::from_array(&p.env, &[0; 32]))
        .is_err());
    assert!(c
        .try_resolve_dispute(&disputed, &p.admin, &500, &0)
        .is_err());
    assert!(c.try_complete_session(&id, &p.seller).is_err());
    assert!(c.try_refund_session(&id, &p.buyer).is_err());
    assert!(c.try_approve_session(&done, &p.buyer).is_err());
    assert!(c.try_open_dispute(&id, &p.buyer, &reason).is_err());
    assert!(c
        .try_lock_funds(
            &soroban_sdk::Bytes::from_slice(&p.env, &[4; 32]),
            &p.buyer,
            &p.seller,
            &50,
            &p.token
        )
        .is_err());
    p.env
        .ledger()
        .set_sequence_number(p.env.ledger().sequence() + DISPUTE_WINDOW + 1);
    c.auto_refund(&done);
    assert_eq!(c.get_session(&done).status, SessionStatus::Refunded);
}

#[test]
#[ignore = "run stellar contract build first"]
fn upgrade_preserves_live_escrow_and_nondefault_configuration() {
    let mut wasm = std::fs::read("target/wasm32v1-none/release/skillsync_contract.wasm").unwrap();
    let mut p = Pool::new();
    p.env.cost_estimate().budget().reset_unlimited();
    p.id = p.env.register(wasm.as_slice(), ());
    let c = p.client();
    c.initialize(
        &soroban_sdk::vec![&p.env, p.admin.clone(), p.admin2.clone()],
        &2,
        &p.treasury,
    );
    let next = Address::generate(&p.env);
    p.approve_treasury(&next);
    c.set_treasury(&p.admin, &next);
    p.approve_fee(350);
    c.set_platform_fee(&p.admin, &350);
    let id = p.lock(1, 1000);
    let before = c.get_session(&id);
    // A valid custom section changes the code hash without changing the ABI.
    wasm.extend_from_slice(b"\x00\x03\x02v2");
    let hash = p.env.deployer().upload_contract_wasm(wasm.as_slice());
    assert_ne!(p.id.executable(), Some(Executable::Wasm(hash.clone())));
    p.approve_upgrade(&hash);
    c.upgrade(&p.admin, &hash);
    assert_eq!(p.id.executable(), Some(Executable::Wasm(hash)));
    assert_eq!(c.get_session(&id), before);
    assert_eq!(c.get_treasury(), Some(next.clone()));
    assert_eq!(c.get_platform_fee(), 350);
    c.complete_session(&id, &p.seller);
    c.approve_session(&id, &p.buyer);
    assert_eq!(p.balance(&p.seller), 965);
    assert_eq!(p.balance(&next), 35);
    assert_eq!(p.balance(&p.id), 0);
}
