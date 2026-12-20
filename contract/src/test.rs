#![cfg(test)]

use super::*;
use soroban_sdk::{vec, Address, Env, String};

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
    let treasury = Address::generate(&env);
    let events_before = env.events().all().len();

    client.initialize(&admin, &treasury);

    assert_eq!(client.get_admin(), Some(admin));
    assert_eq!(client.get_treasury(), Some(treasury));
    assert_eq!(client.get_max_session_duration(), DEFAULT_MAX_DURATION);
    assert_eq!(env.events().all().len(), events_before + 1);
}

#[test]
fn initialize_cannot_be_called_twice() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(SkillSyncContract, ());
    let client = SkillSyncContractClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);

    client.initialize(&admin, &treasury);
    let result = client.try_initialize(&admin, &treasury);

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
    let treasury = Address::generate(&env);

    client.initialize(&admin, &treasury);
}
