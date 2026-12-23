#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, vec, Address, Bytes,
    BytesN, Env, String, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum ContractError {
    /// Initialization errors (codes 1-2)
    AlreadyInitialized = 1,
    NotInitialized = 2,

    /// Authorization errors (codes 200-203)
    Unauthorized = 200,
    NotAdmin = 201,
    NotBuyer = 202,
    NotSeller = 203,
    NotRole = 204,

    /// Session errors (codes 300-306)
    SessionNotFound = 300,
    DuplicateSessionId = 301,
    InvalidSessionState = 302,
    SessionAlreadyCompleted = 303,
    SessionAlreadyApproved = 304,
    SessionAlreadyRefunded = 305,
    SessionInDispute = 306,

    /// Amount validation errors (codes 400-401)
    InvalidAmount = 400,
    InsufficientBalance = 401,

    /// Fee validation errors (code 402)
    FeeTooHigh = 402,

    /// Split validation errors (code 403)
    InvalidSplit = 403,

    /// Arithmetic overflow errors (code 404)
    Overflow = 404,

    /// Dispute validation errors (codes 501-502)
    DisputeAlreadyOpen = 501,
    DisputeNotOpen = 502,

    /// Contract upgrade errors (codes 600-601)
    InvalidWasmHash = 600,
    UpgradeFailed = 601,

    /// Reentrancy and expiry errors (codes 700-702)
    ReentrancyDetected = 700,
    SessionExpired = 701,
    DisputeWindowNotPassed = 702,
    InvalidAdminConfiguration = 703,
    ProposalNotFound = 704,
    ProposalAlreadyExists = 705,
    ProposalAlreadyApproved = 706,
    ProposalNotApproved = 707,
    InvalidProposal = 708,
    InvalidExtension = 709,
}

#[soroban_sdk::contractevent(topics = ["Initialized"])]
pub struct Initialized {
    #[topic]
    pub admins: Vec<Address>,
    pub threshold: u32,
    pub dispute_window: u32,
}

#[soroban_sdk::contractevent(topics = ["FundsLocked"])]
pub struct FundsLocked {
    #[topic]
    pub session_id: Bytes,
    pub buyer: Address,
    pub seller: Address,
    pub amount: i128,
    pub timestamp: u64,
    pub token: Address,
    pub expires_at: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum SessionStatus {
    Locked,
    Completed,
    Disputed,
    Approved,
    Refunded,
    Resolved,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Session {
    pub buyer: Address,
    pub seller: Address,
    pub token: Address,
    pub amount: i128,
    pub status: SessionStatus,
    pub created_at: u64,
    /// Ledger timestamp of completion; 0 until the seller completes.
    pub completed_at: u64,
    /// Ledger timestamp the dispute was resolved; 0 until resolution.
    pub dispute_resolved_at: u64,
    /// Ledger sequence at which the locked session expires.
    pub expires_at: u32,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Admins,
    AdminThreshold,
    Treasury,
    Initialized,
    MaxDuration,
    Reentrancy,
    DisputeWindow,
    Session(Bytes),
    Completion(Bytes),
    FeeBps,
    WasmHash,
    /// Off-chain relay endpoint configured by the admin via `set_webhook`.
    WebhookUrl,
    Proposal(BytesN<32>),
    ProposalVote(BytesN<32>, Address),
    ProposalExecuted(BytesN<32>),
    Extension(Bytes),
    Role(BytesN<32>, Address),
    ActiveSessionsCount,
    TotalVolumeLocked,
    TotalSessionsCount,
    TotalDisputesCount,
    TotalFeesCollected,
    TotalResolutionLedgers,
    ResolvedDisputesCount,
    DisputeOpenedLedger(Bytes),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AdminProposal {
    pub payload: Bytes,
    pub approvals: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ExtensionProposal {
    pub proposed_by: Address,
    pub additional_ledgers: u32,
}

// Keep completion metadata separate so existing Session records remain readable.
pub const DISPUTE_WINDOW: u32 = 1_000;
pub const DEFAULT_ADMIN_ROLE: [u8; 32] = [0; 32];
pub const FEE_MANAGER_ROLE: [u8; 32] = [1; 32];
pub const UPGRADER_ROLE: [u8; 32] = [2; 32];
pub const DISPUTE_RESOLVER_ROLE: [u8; 32] = [3; 32];

#[soroban_sdk::contractevent(topics = ["SessionCompleted"])]
pub struct SessionCompleted {
    #[topic]
    pub session_id: Bytes,
    pub seller: Address,
    pub completed_at: u64,
}

#[soroban_sdk::contractevent(topics = ["ExtensionProposed"])]
pub struct ExtensionProposed {
    #[topic]
    pub session_id: Bytes,
    pub proposed_by: Address,
    pub additional_ledgers: u32,
}

#[soroban_sdk::contractevent(topics = ["ExtensionAccepted"])]
pub struct ExtensionAccepted {
    #[topic]
    pub session_id: Bytes,
    pub accepted_by: Address,
    pub new_expires_at: u32,
}

#[soroban_sdk::contractevent(topics = ["RoleGranted"])]
pub struct RoleGranted {
    pub role: BytesN<32>,
    pub account: Address,
    pub caller: Address,
}

#[soroban_sdk::contractevent(topics = ["RoleRevoked"])]
pub struct RoleRevoked {
    pub role: BytesN<32>,
    pub account: Address,
    pub caller: Address,
}

#[soroban_sdk::contractevent(topics = ["SessionApproved"])]
pub struct SessionApproved {
    #[topic]
    pub session_id: Bytes,
    pub buyer: Address,
    pub seller: Address,
    pub amount: i128,
    pub fee: i128,
    pub seller_amount: i128,
    pub timestamp: u64,
}

#[soroban_sdk::contractevent(topics = ["SessionRefunded"])]
pub struct SessionRefunded {
    #[topic]
    pub session_id: Bytes,
    pub buyer: Address,
    pub amount: i128,
    pub timestamp: u64,
}

#[soroban_sdk::contractevent(topics = ["ContractUpgraded"])]
pub struct ContractUpgraded {
    pub old_wasm_hash: soroban_sdk::BytesN<32>,
    pub new_wasm_hash: soroban_sdk::BytesN<32>,
    pub upgraded_by: Address,
    pub timestamp: u64,
}

#[soroban_sdk::contractevent(topics = ["AutoRefundExecuted"])]
pub struct AutoRefundExecuted {
    #[topic]
    pub session_id: Bytes,
    pub buyer: Address,
    pub amount: i128,
    pub completed_at: u64,
    pub refunded_at: u64,
}

fn refund(env: &Env, id: &Bytes, s: &mut Session) {
    if matches!(s.status, SessionStatus::Locked | SessionStatus::Completed) {
        let active: u32 = env
            .storage()
            .instance()
            .get(&DataKey::ActiveSessionsCount)
            .unwrap_or(0);
        env.storage()
            .instance()
            .set(&DataKey::ActiveSessionsCount, &active.saturating_sub(1));
    }
    payout(env, &s.token, &s.buyer, s.amount);
    s.status = SessionStatus::Refunded;
    put_session(env, id, s);
    SessionRefunded {
        session_id: id.clone(),
        buyer: s.buyer.clone(),
        amount: s.amount,
        timestamp: env.ledger().timestamp(),
    }
    .publish(env);
}

const DEFAULT_MAX_DURATION: u32 = 30_000;
const DEFAULT_FEE_BPS: u32 = 200;

fn require_initialized(env: &Env) -> Result<(), ContractError> {
    if !env.storage().instance().has(&DataKey::Initialized) {
        return Err(ContractError::NotInitialized);
    }
    Ok(())
}

fn read_admins(env: &Env) -> Option<Vec<Address>> {
    env.storage().instance().get(&DataKey::Admins)
}

fn is_admin(env: &Env, address: &Address) -> bool {
    read_admins(env)
        .map(|admins| admins.contains(address))
        .unwrap_or(false)
}

fn role_bytes(env: &Env, role: [u8; 32]) -> BytesN<32> {
    BytesN::from_array(env, &role)
}

fn role_key(_env: &Env, role: &BytesN<32>, account: &Address) -> DataKey {
    DataKey::Role(role.clone(), account.clone())
}

fn has_role(env: &Env, role: &BytesN<32>, account: &Address) -> bool {
    env.storage()
        .persistent()
        .get(&role_key(env, role, account))
        .unwrap_or(false)
}

/// Guard for role-gated entry points. The default admin role is a superset of
/// every other role, so the original admin keeps working after the RBAC split.
/// `NotAdmin` is returned for callers without the role to preserve the existing
/// public error contract.
fn require_role(env: &Env, role: &BytesN<32>, caller: &Address) -> Result<(), ContractError> {
    require_initialized(env)?;
    if !has_role(env, role, caller) && !is_admin(env, caller) {
        return Err(ContractError::NotAdmin);
    }
    caller.require_auth();
    Ok(())
}

fn require_admin(env: &Env, caller: &Address) -> Result<(), ContractError> {
    require_initialized(env)?;
    if !is_admin(env, caller) {
        return Err(ContractError::NotAdmin);
    }
    caller.require_auth();
    Ok(())
}

fn append_bytes(env: &Env, target: &mut Bytes, part: &Bytes) {
    let _ = env;
    target.append(part);
}

fn address_bytes(_env: &Env, address: &Address) -> Bytes {
    address.to_string().to_bytes()
}

fn action_payload(env: &Env, action: &[u8], data: &Bytes) -> Bytes {
    let mut payload = Bytes::from_slice(env, action);
    append_bytes(env, &mut payload, data);
    payload
}

fn fee_action_payload(env: &Env, bps: u32) -> Bytes {
    action_payload(env, b"fee:", &Bytes::from_array(env, &bps.to_be_bytes()))
}

fn treasury_action_payload(env: &Env, treasury: &Address) -> Bytes {
    action_payload(env, b"treasury:", &address_bytes(env, treasury))
}

fn upgrade_action_payload(env: &Env, hash: &BytesN<32>) -> Bytes {
    action_payload(env, b"upgrade:", &Bytes::from_array(env, &hash.to_array()))
}

fn dispute_action_payload(env: &Env, id: &Bytes, buyer: i128, seller: i128) -> Bytes {
    let mut data = id.clone();
    data.append(&Bytes::from_array(env, &buyer.to_be_bytes()));
    data.append(&Bytes::from_array(env, &seller.to_be_bytes()));
    action_payload(env, b"dispute:", &data)
}

fn duration_action_payload(env: &Env, duration: u32) -> Bytes {
    action_payload(env, b"duration:", &Bytes::from_array(env, &duration.to_be_bytes()))
}

pub fn admin_payload_for_fee(env: &Env, bps: u32) -> Bytes {
    fee_action_payload(env, bps)
}

pub fn admin_payload_for_treasury(env: &Env, treasury: &Address) -> Bytes {
    treasury_action_payload(env, treasury)
}

pub fn admin_payload_for_upgrade(env: &Env, hash: &BytesN<32>) -> Bytes {
    upgrade_action_payload(env, hash)
}

pub fn admin_payload_for_dispute(
    env: &Env,
    session_id: &Bytes,
    buyer_share: i128,
    seller_share: i128,
) -> Bytes {
    dispute_action_payload(env, session_id, buyer_share, seller_share)
}

pub fn admin_payload_for_duration(env: &Env, duration: u32) -> Bytes {
    duration_action_payload(env, duration)
}

fn proposal_id(env: &Env, payload: &Bytes) -> BytesN<32> {
    env.crypto().sha256(payload).into()
}

fn require_approved_action(env: &Env, payload: &Bytes) -> Result<(), ContractError> {
    let id = proposal_id(env, payload);
    let proposal: AdminProposal = env
        .storage()
        .persistent()
        .get(&DataKey::Proposal(id.clone()))
        .ok_or(ContractError::ProposalNotFound)?;
    let threshold: u32 = env
        .storage()
        .instance()
        .get(&DataKey::AdminThreshold)
        .ok_or(ContractError::NotInitialized)?;
    if proposal.payload != *payload || proposal.approvals < threshold {
        return Err(ContractError::ProposalNotApproved);
    }
    if env
        .storage()
        .persistent()
        .get::<_, bool>(&DataKey::ProposalExecuted(id.clone()))
        .unwrap_or(false)
    {
        return Err(ContractError::InvalidProposal);
    }
    env.storage()
        .persistent()
        .set(&DataKey::ProposalExecuted(id), &true);
    Ok(())
}

fn initialize_admins(
    env: &Env,
    admins: Vec<Address>,
    threshold: u32,
) -> Result<(), ContractError> {
    if env.storage().instance().has(&DataKey::Initialized) {
        return Err(ContractError::AlreadyInitialized);
    }
    if admins.len() < 2 || threshold < 2 || threshold > admins.len() {
        return Err(ContractError::InvalidAdminConfiguration);
    }
    let mut index = 0;
    while index < admins.len() {
        let admin = admins.get(index).unwrap();
        let mut previous_index = 0;
        while previous_index < index {
            if admins.get(previous_index) == Some(admin.clone()) {
                return Err(ContractError::InvalidAdminConfiguration);
            }
            previous_index += 1;
        }
        admin.require_auth();
        index += 1;
    }
    env.storage().instance().set(&DataKey::Admins, &admins);
    env.storage()
        .instance()
        .set(&DataKey::AdminThreshold, &threshold);
    env.storage()
        .instance()
        .set(&DataKey::MaxDuration, &DEFAULT_MAX_DURATION);
    env.storage().instance().set(&DataKey::Initialized, &true);
    Initialized {
        admins,
        threshold,
        dispute_window: DISPUTE_WINDOW,
    }
    .publish(env);
    Ok(())
}

fn max_duration(env: &Env) -> u32 {
    env.storage()
        .instance()
        .get(&DataKey::MaxDuration)
        .unwrap_or(DEFAULT_MAX_DURATION)
}

fn get_session(env: &Env, id: &Bytes) -> Result<Session, ContractError> {
    env.storage()
        .persistent()
        .get(&DataKey::Session(id.clone()))
        .ok_or(ContractError::SessionNotFound)
}

fn put_session(env: &Env, id: &Bytes, session: &Session) {
    env.storage()
        .persistent()
        .set(&DataKey::Session(id.clone()), session);
}

/// Helper requested by the storage-mapping issue: save a session under its id.
pub fn save_session(env: &Env, id: &Bytes, session: &Session) {
    put_session(env, id, session);
}

fn session_id_bytes(env: &Env, id: &BytesN<32>) -> Bytes {
    Bytes::from_array(env, &id.to_array())
}

fn ensure_not_expired(session: &Session, ledger: u32) -> Result<(), ContractError> {
    if ledger > session.expires_at {
        return Err(ContractError::SessionExpired);
    }
    Ok(())
}

/// Finalized ids cannot be used again by the state-changing session calls.
fn ensure_not_finalized(session: &Session) -> Result<(), ContractError> {
    match session.status {
        SessionStatus::Completed
        | SessionStatus::Approved
        | SessionStatus::Refunded
        | SessionStatus::Resolved => Err(ContractError::DuplicateSessionId),
        _ => Ok(()),
    }
}

struct ReentrancyGuard<'a> {
    env: &'a Env,
}

impl<'a> ReentrancyGuard<'a> {
    fn enter(env: &'a Env) -> Result<Self, ContractError> {
        if env
            .storage()
            .instance()
            .get(&DataKey::Reentrancy)
            .unwrap_or(false)
        {
            return Err(ContractError::ReentrancyDetected);
        }
        env.storage().instance().set(&DataKey::Reentrancy, &true);
        Ok(Self { env })
    }
}

impl Drop for ReentrancyGuard<'_> {
    fn drop(&mut self) {
        self.env
            .storage()
            .instance()
            .set(&DataKey::Reentrancy, &false);
    }
}

fn payout(env: &Env, token_addr: &Address, to: &Address, amount: i128) {
    if amount > 0 {
        token::Client::new(env, token_addr).transfer(&env.current_contract_address(), to, &amount);
    }
}

fn fee_for(env: &Env, amount: i128) -> Result<i128, ContractError> {
    let rate = i128::from(SkillSyncContract::get_platform_fee(env.clone()));
    // Split before multiplication to avoid overflowing at i128::MAX.
    let whole = (amount / 10_000)
        .checked_mul(rate)
        .ok_or(ContractError::Overflow)?;
    whole
        .checked_add((amount % 10_000) * rate / 10_000)
        .ok_or(ContractError::Overflow)
}

#[soroban_sdk::contractevent(topics = ["DisputeOpened"])]
pub struct DisputeOpened {
    #[topic]
    pub session_id: Bytes,
    pub opened_by: Address,
    pub reason: String,
    pub timestamp: u64,
}

#[soroban_sdk::contractevent(topics = ["DisputeResolved"])]
pub struct DisputeResolved {
    #[topic]
    pub session_id: Bytes,
    pub resolver: Address,
    pub buyer_share: i128,
    pub seller_share: i128,
    pub fee: i128,
    pub timestamp: u64,
}

#[soroban_sdk::contractevent(topics = ["PlatformFeeUpdated"])]
pub struct PlatformFeeUpdated {
    pub old_fee_bps: u32,
    pub new_fee_bps: u32,
    pub updated_by: Address,
}

#[soroban_sdk::contractevent(topics = ["TreasuryUpdated"])]
pub struct TreasuryUpdated {
    pub old_treasury: Address,
    pub new_treasury: Address,
    pub updated_by: Address,
}

/// Emitted when the admin configures (or clears) the off-chain relay endpoint.
/// The indexer watches this event to learn where to POST relayed payloads.
#[soroban_sdk::contractevent(topics = ["WebhookUpdated"])]
pub struct WebhookUpdated {
    pub url: String,
    pub updated_by: Address,
    pub timestamp: u64,
}

#[contract]
pub struct SkillSyncContract;

#[contractimpl]
impl SkillSyncContract {
    pub fn hello(env: Env, to: String) -> Vec<String> {
        vec![&env, String::from_str(&env, "Hello"), to]
    }

    pub fn set_admins(
        env: Env,
        admins: Vec<Address>,
        threshold: u32,
    ) -> Result<(), ContractError> {
        initialize_admins(&env, admins, threshold)
    }

    pub fn initialize(
        env: Env,
        admins: Vec<Address>,
        threshold: u32,
        treasury: Address,
    ) -> Result<(), ContractError> {
        initialize_admins(&env, admins, threshold)?;
        env.storage().instance().set(&DataKey::Treasury, &treasury);
        Ok(())
    }

    pub fn get_admin_proposal_id(env: Env, payload: Bytes) -> BytesN<32> {
        proposal_id(&env, &payload)
    }

    pub fn submit_admin_proposal(
        env: Env,
        caller: Address,
        proposal_id_arg: BytesN<32>,
        payload: Bytes,
    ) -> Result<(), ContractError> {
        require_admin(&env, &caller)?;
        if payload.is_empty() || proposal_id(&env, &payload) != proposal_id_arg {
            return Err(ContractError::InvalidProposal);
        }
        let key = DataKey::Proposal(proposal_id_arg.clone());
        if env.storage().persistent().has(&key) {
            return Err(ContractError::ProposalAlreadyExists);
        }
        env.storage().persistent().set(
            &key,
            &AdminProposal {
                payload,
                approvals: 1,
            },
        );
        env.storage()
            .persistent()
            .set(&DataKey::ProposalVote(proposal_id_arg, caller), &true);
        Ok(())
    }

    pub fn approve_admin_proposal(
        env: Env,
        caller: Address,
        proposal_id: BytesN<32>,
    ) -> Result<(), ContractError> {
        require_admin(&env, &caller)?;
        let key = DataKey::Proposal(proposal_id.clone());
        let mut proposal: AdminProposal = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(ContractError::ProposalNotFound)?;
        let vote_key = DataKey::ProposalVote(proposal_id, caller.clone());
        if env.storage().persistent().has(&vote_key) {
            return Err(ContractError::ProposalAlreadyApproved);
        }
        proposal.approvals = proposal
            .approvals
            .checked_add(1)
            .ok_or(ContractError::Overflow)?;
        env.storage().persistent().set(&key, &proposal);
        env.storage().persistent().set(&vote_key, &true);
        Ok(())
    }

    pub fn set_platform_fee(env: Env, caller: Address, bps: u32) -> Result<(), ContractError> {
        require_admin(&env, &caller)?;
        if bps > 1000 {
            return Err(ContractError::FeeTooHigh);
        }
        require_approved_action(&env, &fee_action_payload(&env, bps))?;
        let old_fee_bps = Self::get_platform_fee(env.clone());
        env.storage().persistent().set(&DataKey::FeeBps, &bps);
        PlatformFeeUpdated {
            old_fee_bps,
            new_fee_bps: bps,
            updated_by: caller,
        }
        .publish(&env);
        Ok(())
    }

    pub fn get_platform_fee(env: Env) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::FeeBps)
            .unwrap_or(DEFAULT_FEE_BPS)
    }

    pub fn get_admin(env: Env) -> Option<Address> {
        read_admins(&env).and_then(|admins| admins.get(0))
    }

    /// Grants `role` to `account`. Only the default admin role may call it.
    pub fn grant_role(
        env: Env,
        caller: Address,
        role: BytesN<32>,
        account: Address,
    ) -> Result<(), ContractError> {
        require_admin(&env, &caller)?;
        env.storage()
            .persistent()
            .set(&role_key(&env, &role, &account), &true);
        RoleGranted {
            role,
            account,
            caller,
        }
        .publish(&env);
        Ok(())
    }

    /// Revokes `role` from `account`. Only the default admin role may call it.
    pub fn revoke_role(
        env: Env,
        caller: Address,
        role: BytesN<32>,
        account: Address,
    ) -> Result<(), ContractError> {
        require_admin(&env, &caller)?;
        env.storage()
            .persistent()
            .set(&role_key(&env, &role, &account), &false);
        RoleRevoked {
            role,
            account,
            caller,
        }
        .publish(&env);
        Ok(())
    }

    /// View: whether `account` currently holds `role`.
    pub fn has_role(env: Env, role: BytesN<32>, account: Address) -> bool {
        has_role(&env, &role, &account)
    }

    pub fn get_treasury(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::Treasury)
    }

    pub fn set_treasury(env: Env, caller: Address, treasury: Address) -> Result<(), ContractError> {
        require_admin(&env, &caller)?;
        require_approved_action(&env, &treasury_action_payload(&env, &treasury))?;
        let old_treasury: Address = env.storage().instance().get(&DataKey::Treasury).unwrap_or(treasury.clone());
        env.storage().instance().set(&DataKey::Treasury, &treasury);
        TreasuryUpdated {
            old_treasury,
            new_treasury: treasury,
            updated_by: caller,
        }
        .publish(&env);
        Ok(())
    }

    pub fn upgrade(
        env: Env,
        caller: Address,
        new_wasm_hash: soroban_sdk::BytesN<32>,
    ) -> Result<(), ContractError> {
        require_admin(&env, &caller)?;
        let zero_hash = soroban_sdk::BytesN::from_array(&env, &[0; 32]);
        if new_wasm_hash == zero_hash {
            return Err(ContractError::InvalidWasmHash);
        }
        require_approved_action(&env, &upgrade_action_payload(&env, &new_wasm_hash))?;
        let old_wasm_hash = env
            .storage()
            .instance()
            .get(&DataKey::WasmHash)
            .unwrap_or_else(|| soroban_sdk::BytesN::from_array(&env, &[0; 32]));
        env.deployer()
            .update_current_contract_wasm(new_wasm_hash.clone());
        env.storage()
            .instance()
            .set(&DataKey::WasmHash, &new_wasm_hash);
        ContractUpgraded {
            old_wasm_hash,
            new_wasm_hash,
            upgraded_by: caller,
            timestamp: env.ledger().timestamp(),
        }
        .publish(&env);
        Ok(())
    }

    pub fn set_max_session_duration(
        env: Env,
        caller: Address,
        max_duration_ledgers: u32,
    ) -> Result<(), ContractError> {
        require_admin(&env, &caller)?;
        require_approved_action(&env, &duration_action_payload(&env, max_duration_ledgers))?;
        env.storage()
            .instance()
            .set(&DataKey::MaxDuration, &max_duration_ledgers);
        env.events()
            .publish((symbol_short!("max_dur"),), max_duration_ledgers);
        Ok(())
    }

    pub fn get_max_session_duration(env: Env) -> u32 {
        max_duration(&env)
    }

    /// Configures the off-chain webhook the indexer relays events to.
    ///
    /// Only the contract admin may call it; the stored admin is required to
    /// authorize the invocation. An empty URL clears the endpoint and stops
    /// relaying. Emits `WebhookUpdated` so the indexer can pick the URL up.
    pub fn set_webhook(env: Env, url: String) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let admin = read_admins(&env)
            .and_then(|admins| admins.get(0))
            .ok_or(ContractError::NotInitialized)?;
        admin.require_auth();
        env.storage().instance().set(&DataKey::WebhookUrl, &url);
        WebhookUpdated {
            url,
            updated_by: admin,
            timestamp: env.ledger().timestamp(),
        }
        .publish(&env);
        Ok(())
    }

    /// View: the currently configured relay endpoint, if any.
    pub fn get_webhook(env: Env) -> Option<String> {
        env.storage().instance().get(&DataKey::WebhookUrl)
    }

    pub fn lock_funds(
        env: Env,
        session_id: Bytes,
        buyer: Address,
        seller: Address,
        amount: i128,
        token_address: Address,
    ) -> Result<(), ContractError> {
        require_initialized(&env)?;
        if amount <= 0 {
            return Err(ContractError::InvalidAmount);
        }
        if env
            .storage()
            .persistent()
            .has(&DataKey::Session(session_id.clone()))
        {
            return Err(ContractError::DuplicateSessionId);
        }
        buyer.require_auth();
        let token_client = token::Client::new(&env, &token_address);
        if token_client.balance(&buyer) < amount {
            return Err(ContractError::InsufficientBalance);
        }
        token_client.transfer(
            &buyer,
            &env.current_contract_address(),
            &amount,
        );
        let created_at = env.ledger().timestamp();
        let session = Session {
            buyer: buyer.clone(),
            seller: seller.clone(),
            token: token_address.clone(),
            amount,
            status: SessionStatus::Locked,
            created_at,
            completed_at: 0,
            dispute_resolved_at: 0,
            expires_at: env.ledger().sequence().saturating_add(max_duration(&env)),
        };
        put_session(&env, &session_id, &session);
        let tvl: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalVolumeLocked)
            .unwrap_or(0);
        env.storage()
            .instance()
            .set(&DataKey::TotalVolumeLocked, &tvl.saturating_add(amount));
        let active: u32 = env
            .storage()
            .instance()
            .get(&DataKey::ActiveSessionsCount)
            .unwrap_or(0);
        env.storage()
            .instance()
            .set(&DataKey::ActiveSessionsCount, &active.saturating_add(1));
        let total_sessions: u32 = env
            .storage()
            .instance()
            .get(&DataKey::TotalSessionsCount)
            .unwrap_or(0);
        env.storage().instance().set(
            &DataKey::TotalSessionsCount,
            &total_sessions.saturating_add(1),
        );
        FundsLocked {
            session_id,
            buyer,
            seller,
            amount,
            timestamp: env.ledger().timestamp(),
            token: token_address,
            expires_at: session.expires_at,
        }
        .publish(&env);
        Ok(())
    }

    /// Issue-named wrapper for `lock_funds` taking a fixed 32-byte session id.
    pub fn lock_funds_bytes32(
        env: Env,
        session_id: BytesN<32>,
        buyer: Address,
        seller: Address,
        amount: i128,
        token_address: Address,
    ) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let id = session_id_bytes(&env, &session_id);
        Self::lock_funds(env, id, buyer, seller, amount, token_address)
    }

    pub fn complete_session(
        env: Env,
        session_id: Bytes,
        caller: Address,
    ) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let mut s = get_session(&env, &session_id)?;
        ensure_not_finalized(&s)?;
        if caller != s.seller {
            return Err(ContractError::NotSeller);
        }
        caller.require_auth();
        ensure_not_expired(&s, env.ledger().sequence())?;
        match s.status {
            SessionStatus::Locked => {}
            SessionStatus::Disputed => return Err(ContractError::SessionInDispute),
            _ => return Err(ContractError::InvalidSessionState),
        }
        s.status = SessionStatus::Completed;
        env.storage().persistent().set(
            &DataKey::Completion(session_id.clone()),
            &(env.ledger().sequence(), env.ledger().timestamp()),
        );
        put_session(&env, &session_id, &s);
        SessionCompleted {
            session_id,
            seller: caller,
            completed_at: env.ledger().timestamp(),
        }
        .publish(&env);
        Ok(())
    }

    pub fn propose_extension(
        env: Env,
        session_id: Bytes,
        caller: Address,
        additional_ledgers: u32,
    ) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let session = get_session(&env, &session_id)?;
        if session.status != SessionStatus::Locked
            || env.ledger().sequence() > session.expires_at
            || additional_ledgers == 0
        {
            return Err(ContractError::InvalidExtension);
        }
        if caller != session.buyer && caller != session.seller {
            return Err(ContractError::Unauthorized);
        }
        caller.require_auth();
        let key = DataKey::Extension(session_id.clone());
        if let Some(existing) = env
            .storage()
            .persistent()
            .get::<_, ExtensionProposal>(&key)
        {
            if existing.proposed_by != caller {
                return Err(ContractError::InvalidExtension);
            }
        }
        env.storage().persistent().set(
            &key,
            &ExtensionProposal {
                proposed_by: caller.clone(),
                additional_ledgers,
            },
        );
        ExtensionProposed {
            session_id,
            proposed_by: caller,
            additional_ledgers,
        }
        .publish(&env);
        Ok(())
    }

    pub fn accept_extension(
        env: Env,
        session_id: Bytes,
        caller: Address,
    ) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let mut session = get_session(&env, &session_id)?;
        let key = DataKey::Extension(session_id.clone());
        let proposal: ExtensionProposal = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(ContractError::InvalidExtension)?;
        let counterparty = if proposal.proposed_by == session.buyer {
            &session.seller
        } else {
            &session.buyer
        };
        if &caller != counterparty
            || session.status != SessionStatus::Locked
            || env.ledger().sequence() > session.expires_at
        {
            return Err(ContractError::InvalidExtension);
        }
        caller.require_auth();
        session.expires_at = session
            .expires_at
            .checked_add(proposal.additional_ledgers)
            .ok_or(ContractError::Overflow)?;
        let new_expires_at = session.expires_at;
        put_session(&env, &session_id, &session);
        env.storage().persistent().remove(&key);
        ExtensionAccepted {
            session_id,
            accepted_by: caller,
            new_expires_at,
        }
        .publish(&env);
        Ok(())
    }

    /// Issue-named wrapper for `complete_session` taking a fixed 32-byte id.
    pub fn complete_session_bytes32(env: Env, session_id: BytesN<32>) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let id = session_id_bytes(&env, &session_id);
        let seller = get_session(&env, &id)?.seller;
        Self::complete_session(env, id, seller)
    }

    pub fn approve_session(
        env: Env,
        session_id: Bytes,
        caller: Address,
    ) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let _guard = ReentrancyGuard::enter(&env)?;
        let mut s = get_session(&env, &session_id)?;
        if caller != s.buyer {
            return Err(ContractError::NotBuyer);
        }
        caller.require_auth();
        ensure_not_finalized(&s)?;
        ensure_not_expired(&s, env.ledger().sequence())?;
        match s.status {
            SessionStatus::Completed => {}
            SessionStatus::Disputed => return Err(ContractError::SessionInDispute),
            _ => return Err(ContractError::InvalidSessionState),
        }
        let fee = fee_for(&env, s.amount)?;
        let seller_amount = s.amount.checked_sub(fee).ok_or(ContractError::Overflow)?;
        let treasury: Address = env
            .storage()
            .instance()
            .get(&DataKey::Treasury)
            .ok_or(ContractError::NotInitialized)?;
        payout(&env, &s.token, &s.seller, seller_amount);
        payout(&env, &s.token, &treasury, fee);
        env.storage()
            .persistent()
            .remove(&DataKey::Completion(session_id.clone()));
        s.status = SessionStatus::Approved;
        put_session(&env, &session_id, &s);
        let fees: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalFeesCollected)
            .unwrap_or(0);
        env.storage()
            .instance()
            .set(&DataKey::TotalFeesCollected, &fees.saturating_add(fee));
        let active: u32 = env
            .storage()
            .instance()
            .get(&DataKey::ActiveSessionsCount)
            .unwrap_or(0);
        env.storage()
            .instance()
            .set(&DataKey::ActiveSessionsCount, &active.saturating_sub(1));
        SessionApproved {
            session_id,
            buyer: s.buyer,
            seller: s.seller,
            amount: s.amount,
            fee,
            seller_amount,
            timestamp: env.ledger().timestamp(),
        }
        .publish(&env);
        Ok(())
    }

    /// Issue-named wrapper for `approve_session` taking a fixed 32-byte id.
    pub fn approve_session_bytes32(env: Env, session_id: BytesN<32>) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let id = session_id_bytes(&env, &session_id);
        let buyer = get_session(&env, &id)?.buyer;
        Self::approve_session(env, id, buyer)
    }

    pub fn refund_session(
        env: Env,
        session_id: Bytes,
        caller: Address,
    ) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let _guard = ReentrancyGuard::enter(&env)?;
        let mut s = get_session(&env, &session_id)?;
        ensure_not_finalized(&s)?;
        if caller != s.buyer {
            return Err(ContractError::NotBuyer);
        }
        caller.require_auth();
        match s.status {
            SessionStatus::Locked => {}
            SessionStatus::Disputed => return Err(ContractError::SessionInDispute),
            _ => return Err(ContractError::InvalidSessionState),
        }
        refund(&env, &session_id, &mut s);
        Ok(())
    }

    /// Anyone can trigger a full refund after the last ledger of the dispute window.
    pub fn auto_refund(env: Env, session_id: Bytes) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let _guard = ReentrancyGuard::enter(&env)?;
        let mut s = get_session(&env, &session_id)?;
        if s.status != SessionStatus::Completed {
            return Err(ContractError::InvalidSessionState);
        }
        let key = DataKey::Completion(session_id.clone());
        let (ledger, completed_at): (u32, u64) = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(ContractError::InvalidSessionState)?;
        if env.ledger().sequence().saturating_sub(ledger) <= DISPUTE_WINDOW {
            return Err(ContractError::InvalidSessionState);
        }
        refund(&env, &session_id, &mut s);
        env.storage().persistent().remove(&key);
        AutoRefundExecuted {
            session_id,
            buyer: s.buyer,
            amount: s.amount,
            completed_at,
            refunded_at: env.ledger().timestamp(),
        }
        .publish(&env);
        Ok(())
    }

    /// Issue-named wrapper for `refund_session` taking a fixed 32-byte id.
    pub fn refund_session_bytes32(env: Env, session_id: BytesN<32>) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let id = session_id_bytes(&env, &session_id);
        let buyer = get_session(&env, &id)?.buyer;
        Self::refund_session(env, id, buyer)
    }

    pub fn cancel_expired_session(env: Env, session_id: Bytes) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let _guard = ReentrancyGuard::enter(&env)?;
        let mut s = get_session(&env, &session_id)?;
        if s.status != SessionStatus::Locked {
            return Err(ContractError::InvalidSessionState);
        }
        if env.ledger().sequence() <= s.expires_at {
            return Err(ContractError::InvalidSessionState);
        }
        refund(&env, &session_id, &mut s);
        env.events()
            .publish((symbol_short!("expired"), session_id), (s.buyer, s.amount));
        Ok(())
    }

    pub fn open_dispute(
        env: Env,
        session_id: Bytes,
        caller: Address,
        reason: String,
    ) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let mut s = get_session(&env, &session_id)?;
        if caller != s.buyer && caller != s.seller {
            return Err(ContractError::Unauthorized);
        }
        caller.require_auth();
        match s.status {
            SessionStatus::Locked | SessionStatus::Completed => {}
            SessionStatus::Disputed => return Err(ContractError::DisputeAlreadyOpen),
            _ => return Err(ContractError::InvalidSessionState),
        }
        env.storage()
            .persistent()
            .remove(&DataKey::Completion(session_id.clone()));
        s.status = SessionStatus::Disputed;
        put_session(&env, &session_id, &s);
        let active: u32 = env
            .storage()
            .instance()
            .get(&DataKey::ActiveSessionsCount)
            .unwrap_or(0);
        env.storage()
            .instance()
            .set(&DataKey::ActiveSessionsCount, &active.saturating_sub(1));
        let disputes: u32 = env
            .storage()
            .instance()
            .get(&DataKey::TotalDisputesCount)
            .unwrap_or(0);
        env.storage()
            .instance()
            .set(&DataKey::TotalDisputesCount, &disputes.saturating_add(1));
        env.storage().persistent().set(
            &DataKey::DisputeOpenedLedger(session_id.clone()),
            &env.ledger().sequence(),
        );
        DisputeOpened {
            session_id,
            opened_by: caller,
            reason,
            timestamp: env.ledger().timestamp(),
        }
        .publish(&env);
        Ok(())
    }

    pub fn resolve_dispute(
        env: Env,
        session_id: Bytes,
        caller: Address,
        buyer_share: i128,
        seller_share: i128,
    ) -> Result<(), ContractError> {
        require_initialized(&env)?;
        require_admin(&env, &caller)?;
        require_approved_action(
            &env,
            &dispute_action_payload(&env, &session_id, buyer_share, seller_share),
        )?;
        let _guard = ReentrancyGuard::enter(&env)?;
        let mut s = get_session(&env, &session_id)?;
        if s.status != SessionStatus::Disputed {
            return Err(ContractError::DisputeNotOpen);
        }
        if buyer_share < 0
            || seller_share < 0
            || buyer_share.checked_add(seller_share) != Some(s.amount)
        {
            return Err(ContractError::InvalidSplit);
        }
        let buyer_fee = fee_for(&env, buyer_share)?;
        let seller_fee = fee_for(&env, seller_share)?;
        let buyer_payout = buyer_share
            .checked_sub(buyer_fee)
            .ok_or(ContractError::Overflow)?;
        let seller_payout = seller_share
            .checked_sub(seller_fee)
            .ok_or(ContractError::Overflow)?;
        let total_fee = buyer_fee
            .checked_add(seller_fee)
            .ok_or(ContractError::Overflow)?;
        let treasury: Address = env
            .storage()
            .instance()
            .get(&DataKey::Treasury)
            .ok_or(ContractError::NotInitialized)?;
        payout(&env, &s.token, &s.buyer, buyer_payout);
        payout(&env, &s.token, &s.seller, seller_payout);
        payout(&env, &s.token, &treasury, total_fee);
        let fees: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalFeesCollected)
            .unwrap_or(0);
        env.storage().instance().set(
            &DataKey::TotalFeesCollected,
            &fees.saturating_add(total_fee),
        );
        if let Some(opened_ledger) = env
            .storage()
            .persistent()
            .get::<_, u32>(&DataKey::DisputeOpenedLedger(session_id.clone()))
        {
            let ledgers = env.ledger().sequence().saturating_sub(opened_ledger) as u64;
            let total_ledgers: u64 = env
                .storage()
                .instance()
                .get(&DataKey::TotalResolutionLedgers)
                .unwrap_or(0);
            env.storage().instance().set(
                &DataKey::TotalResolutionLedgers,
                &total_ledgers.saturating_add(ledgers),
            );
            let resolved_count: u32 = env
                .storage()
                .instance()
                .get(&DataKey::ResolvedDisputesCount)
                .unwrap_or(0);
            env.storage().instance().set(
                &DataKey::ResolvedDisputesCount,
                &resolved_count.saturating_add(1),
            );
            env.storage()
                .persistent()
                .remove(&DataKey::DisputeOpenedLedger(session_id.clone()));
        }
        s.status = SessionStatus::Resolved;
        s.dispute_resolved_at = env.ledger().timestamp();
        put_session(&env, &session_id, &s);
        DisputeResolved {
            session_id,
            resolver: caller,
            buyer_share: buyer_payout,
            seller_share: seller_payout,
            fee: total_fee,
            timestamp: s.dispute_resolved_at,
        }
        .publish(&env);
        Ok(())
    }

    pub fn auto_refund_bytes32(env: Env, session_id: BytesN<32>) -> Result<(), ContractError> {
        let id = session_id_bytes(&env, &session_id);
        Self::auto_refund(env, id)
    }

    pub fn get_session(env: Env, session_id: Bytes) -> Result<Session, ContractError> {
        get_session(&env, &session_id)
    }

    pub fn get_session_bytes32(env: Env, session_id: BytesN<32>) -> Result<Session, ContractError> {
        get_session(&env, &session_id_bytes(&env, &session_id))
    }

    pub fn total_volume_locked(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::TotalVolumeLocked)
            .unwrap_or(0)
    }

    pub fn total_fees_collected(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::TotalFeesCollected)
            .unwrap_or(0)
    }

    pub fn active_sessions_count(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::ActiveSessionsCount)
            .unwrap_or(0)
    }

    pub fn dispute_rate(env: Env) -> (u32, u32) {
        let disputes: u32 = env
            .storage()
            .instance()
            .get(&DataKey::TotalDisputesCount)
            .unwrap_or(0);
        let total: u32 = env
            .storage()
            .instance()
            .get(&DataKey::TotalSessionsCount)
            .unwrap_or(0);
        (disputes, total)
    }

    pub fn average_resolution_time(env: Env) -> u64 {
        let total_ledgers: u64 = env
            .storage()
            .instance()
            .get(&DataKey::TotalResolutionLedgers)
            .unwrap_or(0);
        let resolved: u32 = env
            .storage()
            .instance()
            .get(&DataKey::ResolvedDisputesCount)
            .unwrap_or(0);
        if resolved == 0 {
            0
        } else {
            total_ledgers / resolved as u64
        }
    }
}

#[cfg(test)]
mod test;
