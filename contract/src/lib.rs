#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, vec, Address, Bytes,
    Env, String, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum ContractError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    Unauthorized = 200,
    NotAdmin = 201,
    NotBuyer = 202,
    NotSeller = 203,
    SessionNotFound = 300,
    DuplicateSessionId = 301,
    InvalidSessionState = 302,
    SessionAlreadyCompleted = 303,
    SessionAlreadyApproved = 304,
    SessionAlreadyRefunded = 305,
    SessionInDispute = 306,
    InvalidAmount = 400,
    Overflow = 402,
    InvalidSplit = 500,
    DisputeAlreadyOpen = 501,
    DisputeNotOpen = 502,
    ReentrancyDetected = 700,
    SessionExpired = 701,
}

#[soroban_sdk::contractevent(topics = ["Initialized"])]
pub struct Initialized {
    #[topic]
    pub admin: Address,
    pub treasury: Address,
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
    pub created_at: u32,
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
    Session(Bytes),
    Completion(Bytes),
    FeeBps,
}

// Keep completion metadata separate so existing Session records remain readable.
pub const DISPUTE_WINDOW: u32 = 1_000;

#[soroban_sdk::contractevent(topics = ["SessionRefunded"])]
pub struct SessionRefunded {
    #[topic]
    pub session_id: Bytes,
    pub buyer: Address,
    pub amount: i128,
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

fn ensure_not_expired(session: &Session, ledger: u32) -> Result<(), ContractError> {
    if ledger > session.expires_at {
        return Err(ContractError::SessionExpired);
    }
    Ok(())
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
        env.storage().instance().set(&DataKey::FeeBps, &bps);
        Ok(())
    }

    pub fn get_platform_fee(env: Env) -> u32 {
        env.storage()
            .instance()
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
        env.storage().instance().set(&DataKey::Treasury, &treasury);
        Ok(())
    }

    pub fn upgrade(
        env: Env,
        caller: Address,
        wasm_hash: soroban_sdk::BytesN<32>,
    ) -> Result<(), ContractError> {
        require_admin(&env, &caller)?;
        env.deployer().update_current_contract_wasm(wasm_hash);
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
        let created_at = env.ledger().sequence();
        let session = Session {
            buyer: buyer.clone(),
            seller: seller.clone(),
            token: token_address.clone(),
            amount,
            status: SessionStatus::Locked,
            created_at,
            expires_at: created_at.saturating_add(max_duration(&env)),
        };
        put_session(&env, &session_id, &session);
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

    pub fn complete_session(
        env: Env,
        session_id: Bytes,
        caller: Address,
    ) -> Result<(), ContractError> {
        require_initialized(&env)?;
        let mut s = get_session(&env, &session_id)?;
        if caller != s.seller {
            return Err(ContractError::NotSeller);
        }
        caller.require_auth();
        ensure_not_expired(&s, env.ledger().sequence())?;
        match s.status {
            SessionStatus::Locked => {}
            SessionStatus::Completed => return Err(ContractError::SessionAlreadyCompleted),
            SessionStatus::Disputed => return Err(ContractError::SessionInDispute),
            _ => return Err(ContractError::InvalidSessionState),
        }
        s.status = SessionStatus::Completed;
        env.storage().persistent().set(
            &DataKey::Completion(session_id.clone()),
            &(env.ledger().sequence(), env.ledger().timestamp()),
        );
        put_session(&env, &session_id, &s);
        env.events()
            .publish((symbol_short!("complete"), session_id), caller);
        Ok(())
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
        ensure_not_expired(&s, env.ledger().sequence())?;
        match s.status {
            SessionStatus::Completed => {}
            SessionStatus::Approved => return Err(ContractError::SessionAlreadyApproved),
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
        env.events().publish(
            (symbol_short!("approve"), session_id),
            (s.seller, seller_amount, fee),
        );
        Ok(())
    }

    pub fn refund_session(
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
        match s.status {
            SessionStatus::Locked => {}
            SessionStatus::Refunded => return Err(ContractError::SessionAlreadyRefunded),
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
        env.events()
            .publish((symbol_short!("dispute"), session_id), (caller, reason));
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
        s.status = SessionStatus::Resolved;
        put_session(&env, &session_id, &s);
        env.events().publish(
            (symbol_short!("resolved"), session_id),
            (buyer_payout, seller_payout, total_fee),
        );
        Ok(())
    }

    pub fn get_session(env: Env, session_id: Bytes) -> Result<Session, ContractError> {
        get_session(&env, &session_id)
    }
}

#[cfg(test)]
mod test;
