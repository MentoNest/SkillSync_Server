#![cfg(test)]

use super::*;
use soroban_sdk::testutils::{Address as _, Events as _};
use soroban_sdk::{vec, Address, BytesN, Env, Event, String};

fn initialize(
    env: &Env,
    client: &SkillSyncContractClient,
    admin: &Address,
    admin2: &Address,
    treasury: &Address,
) {
    let admins = vec![env, admin.clone(), admin2.clone()];
    client.initialize(&admins, &2, treasury);
}

fn approve(
    client: &SkillSyncContractClient,
    admin: &Address,
    admin2: &Address,
    payload: soroban_sdk::Bytes,
) {
    let id = client.get_admin_proposal_id(&payload);
    client.submit_admin_proposal(admin, &id, &payload);
    client.approve_admin_proposal(admin2, &id);
}

#[test]
fn hello_returns_greeting() {
    let env = Env::default();
    let contract_id = env.register(SkillSyncContract, ());
    let client = SkillSyncContractClient::new(&env, &contract_id);

    let result = client.hello(&String::from_str(&env, "SkillSync"));

    assert_eq!(
        result,
        vec![
            &env,
            String::from_str(&env, "Hello"),
            String::from_str(&env, "SkillSync"),
        ]
    );
}

#[test]
fn initialize_sets_admin_treasury_and_default_duration() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(SkillSyncContract, ());
    let client = SkillSyncContractClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let treasury = Address::generate(&env);

    initialize(&env, &client, &admin, &admin2, &treasury);

    assert_eq!(env.events().all().events().len(), 1);
    assert_eq!(client.get_admin(), Some(admin));
    assert_eq!(client.get_treasury(), Some(treasury));
    assert_eq!(client.get_max_session_duration(), DEFAULT_MAX_DURATION);
}

#[test]
fn initialize_cannot_be_called_twice() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(SkillSyncContract, ());
    let client = SkillSyncContractClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);

    initialize(&env, &client, &admin, &Address::generate(&env), &treasury);
    let result = client.try_initialize(
        &vec![&env, admin.clone(), Address::generate(&env)],
        &2,
        &treasury,
    );

    assert_eq!(result, Err(Ok(ContractError::AlreadyInitialized)));
    assert_eq!(client.get_admin(), Some(admin));
    assert_eq!(client.get_treasury(), Some(treasury));
}

#[test]
#[should_panic]
fn initialize_requires_admin_authorization() {
    let env = Env::default();
    let contract_id = env.register(SkillSyncContract, ());
    let client = SkillSyncContractClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let treasury = Address::generate(&env);

    initialize(&env, &client, &admin, &admin2, &treasury);
}

#[test]
fn rbac_grant_revoke_and_role_gates() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(SkillSyncContract, ());
    let client = SkillSyncContractClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let fee_manager = Address::generate(&env);
    let fee_role = BytesN::from_array(&env, &FEE_MANAGER_ROLE);

    initialize(&env, &client, &admin, &admin2, &Address::generate(&env));
    assert_eq!(client.has_role(&fee_role, &fee_manager), false);

    client.grant_role(&admin, &fee_role, &fee_manager);
    assert_eq!(client.has_role(&fee_role, &fee_manager), true);
    assert_eq!(
        client.try_set_platform_fee(&fee_manager, &100),
        Err(Ok(ContractError::NotAdmin))
    );
    approve(&client, &admin, &admin2, admin_payload_for_fee(&env, 100));
    client.set_platform_fee(&admin, &100);
    assert_eq!(client.get_platform_fee(), 100);

    client.revoke_role(&admin, &fee_role, &fee_manager);
    assert_eq!(client.has_role(&fee_role, &fee_manager), false);
    assert_eq!(
        client.try_set_platform_fee(&fee_manager, &200),
        Err(Ok(ContractError::NotAdmin))
    );
}

#[test]
fn rbac_only_default_admin_can_manage_roles() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(SkillSyncContract, ());
    let client = SkillSyncContractClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let stranger = Address::generate(&env);
    let upgrader_role = BytesN::from_array(&env, &UPGRADER_ROLE);

    initialize(&env, &client, &admin, &admin2, &Address::generate(&env));
    assert_eq!(
        client.try_grant_role(&stranger, &upgrader_role, &stranger),
        Err(Ok(ContractError::NotAdmin))
    );
    assert_eq!(client.has_role(&upgrader_role, &stranger), false);
}

#[test]
fn capped_fee_handles_the_largest_token_amount() {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(SkillSyncContract, ());
    let client = SkillSyncContractClient::new(&env, &id);
    let admin = Address::generate(&env);
    let admin2 = Address::generate(&env);
    initialize(&env, &client, &admin, &admin2, &Address::generate(&env));
    approve(&client, &admin, &admin2, admin_payload_for_fee(&env, 1_000));
    client.set_platform_fee(&admin, &1_000);
    env.as_contract(&id, || {
        assert_eq!(fee_for(&env, i128::MAX), Ok(i128::MAX / 10));
    });
}

#[test]
fn admin_sets_and_reads_the_relay_webhook() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(SkillSyncContract, ());
    let client = SkillSyncContractClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let admin2 = Address::generate(&env);

    initialize(&env, &client, &admin, &admin2, &Address::generate(&env));
    assert_eq!(client.get_webhook(), None);

    let url = String::from_str(&env, "https://relayer.example.com/skillsync/events");
    client.set_webhook(&url);

    assert_eq!(client.get_webhook(), Some(url));
}

#[test]
fn set_webhook_emits_a_structured_webhook_updated_event() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(SkillSyncContract, ());
    let client = SkillSyncContractClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let admin2 = Address::generate(&env);
    initialize(&env, &client, &admin, &admin2, &Address::generate(&env));

    let url = String::from_str(&env, "https://relayer.example.com/skillsync/events");
    client.set_webhook(&url);

    let emitted = WebhookUpdated {
        url,
        updated_by: admin,
        timestamp: env.ledger().timestamp(),
    };
    let all_events = env.events().all();
    let events = all_events.events();
    assert_eq!(events.last(), Some(&emitted.to_xdr(&env, &contract_id)));
}

#[test]
fn set_webhook_requires_admin_authorization() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(SkillSyncContract, ());
    let client = SkillSyncContractClient::new(&env, &contract_id);
    initialize(
        &env,
        &client,
        &Address::generate(&env),
        &Address::generate(&env),
        &Address::generate(&env),
    );

    env.set_auths(&[]);
    let url = String::from_str(&env, "https://relayer.example.com/skillsync/events");
    assert!(client.try_set_webhook(&url).is_err());
    assert_eq!(client.get_webhook(), None);
}
