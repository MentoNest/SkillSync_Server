mod common;
use common::Pool;
use skillsync_contract::{
    AutoRefundExecuted, SessionApproved, SessionCompleted, SessionRefunded, DISPUTE_WINDOW,
};
use soroban_sdk::{
    testutils::{Events, Ledger},
    Event,
};

#[test]
fn completion_and_approval_match_transfers() {
    let p = Pool::new();
    let c = p.client();
    let id = p.lock(1, 1234);
    p.env.ledger().set_timestamp(100);
    c.complete_session(&id, &p.seller);
    let completed = SessionCompleted {
        session_id: id.clone(),
        seller: p.seller.clone(),
        completed_at: 100,
    };
    assert_eq!(
        p.env.events().all().events(),
        &[completed.to_xdr(&p.env, &p.id)]
    );
    p.env.ledger().set_timestamp(110);
    c.approve_session(&id, &p.buyer);
    let approved = SessionApproved {
        session_id: id,
        buyer: p.buyer.clone(),
        seller: p.seller.clone(),
        amount: 1234,
        fee: 24,
        seller_amount: 1210,
        timestamp: 110,
    };
    assert_eq!(
        p.env.events().all().filter_by_contract(&p.id).events(),
        &[approved.to_xdr(&p.env, &p.id)]
    );
    assert_eq!(p.balance(&p.seller), 1210);
    assert_eq!(p.balance(&p.treasury), 24);
}

#[test]
fn manual_and_timeout_refunds_are_distinguishable() {
    let p = Pool::new();
    let c = p.client();
    let first = p.lock(1, 500);
    let second = p.lock(2, 500);
    p.env.ledger().set_timestamp(20);
    c.complete_session(&second, &p.seller);
    p.env.ledger().set_timestamp(6000);
    let refund = |session_id| {
        SessionRefunded {
            session_id,
            buyer: p.buyer.clone(),
            amount: 500,
            timestamp: 6000,
        }
        .to_xdr(&p.env, &p.id)
    };
    c.refund_session(&first, &p.buyer);
    assert_eq!(
        p.env.events().all().filter_by_contract(&p.id).events(),
        &[refund(first)]
    );
    p.env
        .ledger()
        .set_sequence_number(p.env.ledger().sequence() + DISPUTE_WINDOW + 1);
    c.auto_refund(&second);
    let timeout = AutoRefundExecuted {
        session_id: second.clone(),
        buyer: p.buyer.clone(),
        amount: 500,
        completed_at: 20,
        refunded_at: 6000,
    };
    assert_eq!(
        p.env.events().all().filter_by_contract(&p.id).events(),
        &[refund(second), timeout.to_xdr(&p.env, &p.id)]
    );
    assert_eq!(p.balance(&p.buyer), 100_000);
}
