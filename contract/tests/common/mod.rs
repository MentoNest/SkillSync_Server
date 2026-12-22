use skillsync_contract::{SkillSyncContract, SkillSyncContractClient};
use soroban_sdk::{testutils::Address as _, token, Address, Bytes, Env};

pub struct Pool {
    pub env: Env,
    pub id: Address,
    pub admin: Address,
    pub buyer: Address,
    pub seller: Address,
    pub treasury: Address,
    pub token: Address,
}

impl Pool {
    pub fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let buyer = Address::generate(&env);
        let seller = Address::generate(&env);
        let treasury = Address::generate(&env);
        let token = env
            .register_stellar_asset_contract_v2(admin.clone())
            .address();
        token::StellarAssetClient::new(&env, &token).mint(&buyer, &100_000);
        let id = env.register(SkillSyncContract, ());
        let pool = Self {
            env,
            id,
            admin,
            buyer,
            seller,
            treasury,
            token,
        };
        pool.client().initialize(&pool.admin, &pool.treasury);
        pool
    }

    pub fn client(&self) -> SkillSyncContractClient<'_> {
        SkillSyncContractClient::new(&self.env, &self.id)
    }

    pub fn lock(&self, key: u8, amount: i128) -> Bytes {
        let id = Bytes::from_slice(&self.env, &[key; 32]);
        self.client()
            .lock_funds(&id, &self.buyer, &self.seller, &amount, &self.token);
        id
    }

    pub fn balance(&self, who: &Address) -> i128 {
        token::Client::new(&self.env, &self.token).balance(who)
    }
}
