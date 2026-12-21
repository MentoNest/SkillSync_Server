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

    /// Session errors (codes 300-306)
    SessionNotFound = 300,
    DuplicateSessionId = 301,
    InvalidSessionState = 302,
    SessionAlreadyCompleted = 303,
    SessionAlreadyApproved = 304,
    SessionAlreadyRefunded = 305,
    SessionInDispute = 306,

    /// Amount validation errors (code 400)
    InvalidAmount = 400,

    /// Overflow errors (code 402)
    Overflow = 402,

    /// Split validation errors (codes 500-506)
    InvalidSplit = 500,
    DisputeAlreadyOpen = 501,
    DisputeNotOpen = 502,
    DaoNotSet = 503,
    DisputeAlreadySubmittedToDao = 504,
    DaoVotingNotComplete = 505,
    DaoFallbackNotReached = 506,

    /// Reentrancy and expiry errors (codes 700-702)
    ReentrancyDetected = 700,
    SessionExpired = 701,
    DisputeWindowNotPassed = 702,
}

#[soroban_sdk::contractevent(topics = ["Initialized"])]
pub struct Initialized {
    #[topic]
    pub admin: Address,
    pub treasury: Address,
    pub dispute_window: u32,
}

#[soroban_sdk::contractevent(topics = ["TreasuryUpdated"])]
pub struct TreasuryUpdated {
    #[topic]
    pub treasury: Address,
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
    Treasury,
    Initialized,
    MaxDuration,
    Reentrancy,
    DisputeWindow,
    Session(Bytes),
    Completion(Bytes),
    FeeBps,
    WasmHash,
    DisputeDao,
    DaoDispute(Bytes),
    TotalVolumeLocked,
    TotalFeesCollected,
    ActiveSessionsCount,
    TotalSessionsCount,
    TotalDisputesCount,
    DisputeOpenedLedger(Bytes),
    TotalResolutionLedgers,
    ResolvedDisputesCount,
}

// Keep completion metadata separate so existing Session records remain readable.
pub const DISPUTE_WINDOW: u32 = 1_000;
pub const DAO_FALLBACK_LEDGERS: u32 = 10_000;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DaoResolutionResult {
    pub resolved: bool,
    pub buyer_share: i128,
    pub seller_share: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DaoDisputeData {
    pub dao_address: Address,
    pub proposal_id: u64,
    pub submitted_at_ledger: u32,
    pub admin_resolved: bool,
    pub dao_executed: bool,
}

#[soroban_sdk::contractclient(name = "DisputeDaoClient")]
pub trait DisputeDao {
    fn submit_dispute(env: Env, session_id: Bytes, proposal_id: u64, amount: i128);
    fn get_resolution(env: Env, proposal_id: u64) -> DaoResolutionResult;
}

#[soroban_sdk::contractevent(topics = ["SessionCompleted"])]
pub struct SessionCompleted {
    #[topic]
    pub session_id: Bytes,
    pub seller: Address,
    pub completed_at: u64,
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

fn read_admin(env: &Env) -> Option<Address> {
    env.storage().instance().get(&DataKey::Admin)
}

fn require_admin(env: &Env, caller: &Address) -> Result<Address, ContractError> {
    require_initialized(env)?;
    let admin = read_admin(env).ok_or(ContractError::NotInitialized)?;
    if caller != &admin {
        return Err(ContractError::NotAdmin);
    }
    caller.require_auth();
    Ok(admin)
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

#[soroban_sdk::contractevent(topics = ["PlatformFeeUpdated"])]
pub struct PlatformFeeUpdated {
    pub fee_bps: u32,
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

#[soroban_sdk::contractevent(topics = ["DisputeSentToDAO"])]
pub struct DisputeSentToDAO {
    #[topic]
    pub session_id: Bytes,
    pub dao_address: Address,
    pub proposal_id: u64,
    pub submitted_at_ledger: u32,
}

#[soroban_sdk::contractevent(topics = ["DisputeResolvedByDAO"])]
pub struct DisputeResolvedByDAO {
    #[topic]
    pub session_id: Bytes,
    pub dao_address: Address,
    pub proposal_id: u64,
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

#[contract]
pub struct SkillSyncContract;

#[contractimpl]
impl SkillSyncContract {
    pub fn hello(env: Env, to: String) -> Vec<String> {
        vec![&env, String::from_str(&env, "Hello"), to]
    }

    pub fn initialize(env: Env, admin: Address, treasury: Address) -> Result<(), ContractError> {
        if env.storage().instance().has(&DataKey::Initialized) {
            return Err(ContractError::AlreadyInitialized);
        }
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Treasury, &treasury);
        env.storage()
            .instance()
            .set(&DataKey::MaxDuration, &DEFAULT_MAX_DURATION);
        env.storage().instance().set(&DataKey::Initialized, &true);
        Initialized {
            admin,
            treasury,
            dispute_window: DISPUTE_WINDOW,
        }
        .publish(&env);
        Ok(())
    }

    pub fn set_platform_fee(env: Env, caller: Address, bps: u32) -> Result<(), ContractError> {
        require_admin(&env, &caller)?;
        if bps > 1000 {
            return Err(ContractError::InvalidAmount);
        }
        env.storage().persistent().set(&DataKey::FeeBps, &bps);
        PlatformFeeUpdated { fee_bps: bps }.publish(&env);
        Ok(())
    }

    pub fn get_platform_fee(env: Env) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::FeeBps)
            .unwrap_or(DEFAULT_FEE_BPS)
    }

    pub fn get_admin(env: Env) -> Option<Address> {
        read_admin(&env)
    }

    pub fn get_treasury(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::Treasury)
    }

    pub fn set_treasury(env: Env, caller: Address, treasury: Address) -> Result<(), ContractError> {
        require_admin(&env, &caller)?;
        let old_treasury: Address = env
            .storage()
            .instance()
            .get(&DataKey::Treasury)
            .ok_or(ContractError::NotInitialized)?;
        env.storage().instance().set(&DataKey::Treasury, &treasury);
        TreasuryUpdated { treasury }.publish(&env);
        Ok(())
    }

    pub fn upgrade(
        env: Env,
        caller: Address,
        new_wasm_hash: soroban_sdk::BytesN<32>,
    ) -> Result<(), ContractError> {
        require_admin(&env, &caller)?;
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
        token::Client::new(&env, &token_address).transfer(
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
        env.storage()
            .instance()
            .set(&DataKey::TotalSessionsCount, &total_sessions.saturating_add(1));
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

    /// Issue-named wrapper for `complete_session` taking a fixed 32-byte id.
    pub fn complete_session_bytes32(
        env: Env,
        session_id: BytesN<32>,
    ) -> Result<(), ContractError> {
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
        ensure_not_finalized(&s)?;
        if caller != s.buyer {
            return Err(ContractError::NotBuyer);
        }
        caller.require_auth();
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
    pub fn approve_session_bytes32(
        env: Env,
        session_id: BytesN<32>,
    ) -> Result<(), ContractError> {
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
    pub fn refund_session_bytes32(
        env: Env,
        session_id: BytesN<32>,
    ) -> Result<(), ContractError> {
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

    pub fn set_dispute_dao(
        env: Env,
        caller: Address,
        dao_address: Address,
    ) -> Result<(), ContractError> {
        require_initialized(&env)?;
        require_admin(&env, &caller)?;
        env.storage()
            .instance()
            .set(&DataKey::DisputeDao, &dao_address);
        Ok(())
    }

    pub fn resolve_dispute_via_dao(
        env: Env,
        session_id: Bytes,
        proposal_id: u64,
    ) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let s = get_session(&env, &session_id)?;
        if s.status != SessionStatus::Disputed {
            return Err(ContractError::DisputeNotOpen);
        }
        if let Some(existing) = env
            .storage()
            .persistent()
            .get::<_, DaoDisputeData>(&DataKey::DaoDispute(session_id.clone()))
        {
            if !existing.dao_executed {
                return Err(ContractError::DisputeAlreadySubmittedToDao);
            }
        }
        let dao_address: Address = env
            .storage()
            .instance()
            .get(&DataKey::DisputeDao)
            .ok_or(ContractError::DaoNotSet)?;

        DisputeDaoClient::new(&env, &dao_address).submit_dispute(
            &session_id,
            &proposal_id,
            &s.amount,
        );

        let submitted_at_ledger = env.ledger().sequence();
        let data = DaoDisputeData {
            dao_address: dao_address.clone(),
            proposal_id,
            submitted_at_ledger,
            admin_resolved: false,
            dao_executed: false,
        };
        env.storage()
            .persistent()
            .set(&DataKey::DaoDispute(session_id.clone()), &data);

        DisputeSentToDAO {
            session_id,
            dao_address,
            proposal_id,
            submitted_at_ledger,
        }
        .publish(&env);
        Ok(())
    }

    pub fn execute_dao_resolution(env: Env, session_id: Bytes) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let _guard = ReentrancyGuard::enter(&env)?;
        let mut s = get_session(&env, &session_id)?;
        let mut dao_data: DaoDisputeData = env
            .storage()
            .persistent()
            .get(&DataKey::DaoDispute(session_id.clone()))
            .ok_or(ContractError::DisputeNotOpen)?;

        if dao_data.dao_executed {
            return Err(ContractError::InvalidSessionState);
        }

        let is_override = s.status == SessionStatus::Resolved && dao_data.admin_resolved;
        if s.status != SessionStatus::Disputed && !is_override {
            return Err(ContractError::DisputeNotOpen);
        }

        let res = DisputeDaoClient::new(&env, &dao_data.dao_address)
            .get_resolution(&dao_data.proposal_id);
        if !res.resolved {
            return Err(ContractError::DaoVotingNotComplete);
        }

        if res.buyer_share < 0
            || res.seller_share < 0
            || res.buyer_share.checked_add(res.seller_share) != Some(s.amount)
        {
            return Err(ContractError::InvalidSplit);
        }

        let buyer_fee = fee_for(&env, res.buyer_share)?;
        let seller_fee = fee_for(&env, res.seller_share)?;
        let buyer_payout = res
            .buyer_share
            .checked_sub(buyer_fee)
            .ok_or(ContractError::Overflow)?;
        let seller_payout = res
            .seller_share
            .checked_sub(seller_fee)
            .ok_or(ContractError::Overflow)?;
        let total_fee = buyer_fee
            .checked_add(seller_fee)
            .ok_or(ContractError::Overflow)?;

        if !is_override {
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
            env.storage()
                .instance()
                .set(&DataKey::TotalFeesCollected, &fees.saturating_add(total_fee));
        }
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

        dao_data.dao_executed = true;
        env.storage()
            .persistent()
            .set(&DataKey::DaoDispute(session_id.clone()), &dao_data);

        DisputeResolvedByDAO {
            session_id,
            dao_address: dao_data.dao_address,
            proposal_id: dao_data.proposal_id,
            buyer_share: buyer_payout,
            seller_share: seller_payout,
            fee: total_fee,
            timestamp: s.dispute_resolved_at,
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
        let _guard = ReentrancyGuard::enter(&env)?;
        let mut s = get_session(&env, &session_id)?;
        if s.status != SessionStatus::Disputed {
            return Err(ContractError::DisputeNotOpen);
        }
        if let Some(mut dao_data) = env
            .storage()
            .persistent()
            .get::<_, DaoDisputeData>(&DataKey::DaoDispute(session_id.clone()))
        {
            if !dao_data.dao_executed {
                let fallback_ledger = dao_data
                    .submitted_at_ledger
                    .checked_add(DAO_FALLBACK_LEDGERS)
                    .ok_or(ContractError::Overflow)?;
                if env.ledger().sequence() < fallback_ledger {
                    return Err(ContractError::DaoFallbackNotReached);
                }
                dao_data.admin_resolved = true;
                env.storage()
                    .persistent()
                    .set(&DataKey::DaoDispute(session_id.clone()), &dao_data);
            }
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
        env.storage()
            .instance()
            .set(&DataKey::TotalFeesCollected, &fees.saturating_add(total_fee));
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
