use skillsync_contract::{
    admin_payload_for_dispute, admin_payload_for_duration, admin_payload_for_fee,
    admin_payload_for_treasury, admin_payload_for_upgrade, SkillSyncContract,
    SkillSyncContractClient,
};
use soroban_sdk::{testutils::Address as _, token, vec, Address, Bytes, BytesN, Env};

pub struct Pool {
    pub env: Env,
    pub id: Address,
    pub admin: Address,
    pub admin2: Address,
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
        let admin2 = Address::generate(&env);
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
            admin2,
            buyer,
            seller,
            treasury,
            token,
        };
        let admins = vec![&pool.env, pool.admin.clone(), pool.admin2.clone()];
        pool.client().initialize(&admins, &2, &pool.treasury);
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

    pub fn approve_admin_action(&self, payload: Bytes) -> BytesN<32> {
        let client = self.client();
        let id = client.get_admin_proposal_id(&payload);
        client.submit_admin_proposal(&self.admin, &id, &payload);
        client.approve_admin_proposal(&self.admin2, &id);
        id
    }

    pub fn approve_fee(&self, bps: u32) {
        self.approve_admin_action(admin_payload_for_fee(&self.env, bps));
    }

    pub fn approve_treasury(&self, treasury: &Address) {
        self.approve_admin_action(admin_payload_for_treasury(&self.env, treasury));
    }

    pub fn approve_upgrade(&self, hash: &BytesN<32>) {
        self.approve_admin_action(admin_payload_for_upgrade(&self.env, hash));
    }

    pub fn approve_duration(&self, duration: u32) {
        self.approve_admin_action(admin_payload_for_duration(&self.env, duration));
    }

    pub fn approve_dispute(&self, id: &Bytes, buyer: i128, seller: i128) {
        self.approve_admin_action(admin_payload_for_dispute(&self.env, id, buyer, seller));
    }
}
