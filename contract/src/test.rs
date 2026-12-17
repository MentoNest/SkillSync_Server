#![cfg(test)]

use super::*;
use soroban_sdk::{vec, Env, String};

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
