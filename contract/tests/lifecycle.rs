mod common;
use common::Pool;
use skillsync_contract::{
    AutoRefundExecuted, ContractError as Error, DisputeOpened, DisputeResolved,
    SessionStatus as Status, DISPUTE_WINDOW,
};
use soroban_sdk::{
    testutils::{Events, Ledger},
    Bytes, Event, String,
};

#[test]
fn amount_and_fee_errors_match_their_contract_codes() {
    assert_eq!(Error::InvalidAmount as u32, 400);
    assert_eq!(Error::InsufficientBalance as u32, 401);
    assert_eq!(Error::FeeTooHigh as u32, 402);
    assert_eq!(Error::InvalidSplit as u32, 403);
    assert_eq!(Error::Overflow as u32, 404);
}

#[test]
fn invalid_amount_and_insufficient_balance_are_distinct() {
    let p = Pool::new();
    let c = p.client();
    let id = Bytes::from_slice(&p.env, &[1; 32]);

    assert_eq!(
        c.try_lock_funds(&id, &p.buyer, &p.seller, &0, &p.token),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        c.try_lock_funds(&id, &p.buyer, &p.seller, &-1, &p.token),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        c.try_lock_funds(&id, &p.buyer, &p.seller, &100_001, &p.token),
        Err(Ok(Error::InsufficientBalance))
    );
}

#[test]
fn refund_window_starts_at_completion_and_excludes_its_last_ledger() {
    let p = Pool::new();
    let c = p.client();
    let id = p.lock(1, 9000);
    p.env.ledger().set_sequence_number(100);
    p.env.ledger().set_timestamp(500);
    c.complete_session(&id, &p.seller);
    let end = 100 + DISPUTE_WINDOW;
    for n in [end - 1, end] {
        p.env.ledger().set_sequence_number(n);
        assert_eq!(c.try_auto_refund(&id), Err(Ok(Error::InvalidSessionState)));
        assert_eq!(p.balance(&p.id), 9000);
    }
    p.env.ledger().set_sequence_number(end + 1);
    p.env.ledger().set_timestamp(5505);
    c.auto_refund(&id);
    let event = AutoRefundExecuted {
        session_id: id.clone(),
        buyer: p.buyer.clone(),
        amount: 9000,
        completed_at: 500,
        refunded_at: 5505,
    };
    assert_eq!(
        p.env.events().all().events().last(),
        Some(&event.to_xdr(&p.env, &p.id))
    );
    assert_eq!(c.get_session(&id).status, Status::Refunded);
    assert_eq!(
        c.try_approve_session(&id, &p.buyer),
        Err(Ok(Error::InvalidSessionState))
    );
    assert_eq!(c.try_auto_refund(&id), Err(Ok(Error::InvalidSessionState)));
    assert_eq!(p.balance(&p.buyer), 100_000);
    assert_eq!(p.balance(&p.treasury), 0);
    assert_eq!(p.balance(&p.id), 0);
}

#[test]
fn parties_must_mutually_accept_a_deadline_extension() {
    let p = Pool::new();
    let c = p.client();
    let id = p.lock(1, 500);
    let before = c.get_session(&id).expires_at;

    c.propose_extension(&id, &p.buyer, &500);
    assert_eq!(
        c.try_accept_extension(&id, &p.buyer),
        Err(Ok(Error::InvalidExtension))
    );
    assert_eq!(c.get_session(&id).expires_at, before);
    c.accept_extension(&id, &p.seller);
    assert_eq!(c.get_session(&id).expires_at, before + 500);
    assert_eq!(
        c.try_accept_extension(&id, &p.seller),
        Err(Ok(Error::InvalidExtension))
    );

    c.propose_extension(&id, &p.seller, &250);
    c.accept_extension(&id, &p.buyer);
    assert_eq!(c.get_session(&id).expires_at, before + 750);
}

#[test]
fn dispute_splits_conserve_escrow_and_emit_net_amounts() {
    for (buyer, seller) in [(300, 700), (1000, 0), (0, 1000)] {
        let p = Pool::new();
        let c = p.client();
        let id = p.lock(1, 1000);
        let caller = if buyer == 0 {
            &p.seller
        } else {
            c.complete_session(&id, &p.seller);
            &p.buyer
        };
        let reason = String::from_str(&p.env, "delivery");
        c.open_dispute(&id, caller, &reason);
        let opened = DisputeOpened {
            session_id: id.clone(),
            opened_by: caller.clone(),
            reason,
            timestamp: p.env.ledger().timestamp(),
        };
        assert_eq!(
            p.env.events().all().events(),
            &[opened.to_xdr(&p.env, &p.id)]
        );
        for (a, b) in [(500, 499), (501, 500), (-1, 1001), (i128::MAX, 1)] {
            p.approve_dispute(&id, a, b);
            assert_eq!(
                c.try_resolve_dispute(&id, &p.admin, &a, &b),
                Err(Ok(Error::InvalidSplit))
            );
            assert_eq!(c.get_session(&id).status, Status::Disputed);
            assert_eq!(p.balance(&p.id), 1000);
        }
        p.approve_dispute(&id, buyer, seller);
        c.resolve_dispute(&id, &p.admin, &buyer, &seller);
        let resolved = DisputeResolved {
            session_id: id.clone(),
            resolver: p.admin.clone(),
            buyer_share: buyer * 98 / 100,
            seller_share: seller * 98 / 100,
            fee: 20,
            timestamp: p.env.ledger().timestamp(),
        };
        assert_eq!(
            p.env.events().all().filter_by_contract(&p.id).events(),
            &[resolved.to_xdr(&p.env, &p.id)]
        );
        assert_eq!(p.balance(&p.buyer), 99000 + resolved.buyer_share);
        assert_eq!(p.balance(&p.seller), resolved.seller_share);
        assert_eq!(p.balance(&p.treasury), 20);
        assert_eq!(p.balance(&p.id), 0);
        assert_eq!(c.get_session(&id).status, Status::Resolved);
    }
}

#[test]
fn interleaved_approval_refund_and_dispute_are_isolated() {
    let p = Pool::new();
    let c = p.client();
    let a = p.lock(1, 1000);
    let b = p.lock(2, 2000);
    let d = p.lock(3, 3000);
    c.complete_session(&a, &p.seller);
    c.open_dispute(&d, &p.seller, &String::from_str(&p.env, "work"));
    c.refund_session(&b, &p.buyer);
    assert_eq!(p.balance(&p.id), 4000);
    assert_eq!(c.get_session(&a).status, Status::Completed);
    assert_eq!(c.get_session(&d).status, Status::Disputed);
    c.approve_session(&a, &p.buyer);
    assert_eq!(p.balance(&p.treasury), 20);
    p.approve_dispute(&d, 1000, 2000);
    c.resolve_dispute(&d, &p.admin, &1000, &2000);
    assert_eq!(c.get_session(&a).status, Status::Approved);
    assert_eq!(c.get_session(&b).status, Status::Refunded);
    assert_eq!(c.get_session(&d).status, Status::Resolved);
    assert_eq!(p.balance(&p.buyer), 96980);
    assert_eq!(p.balance(&p.seller), 2940);
    assert_eq!(p.balance(&p.treasury), 80);
    assert_eq!(p.balance(&p.id), 0);
}

#[test]
fn fees_round_down_and_accumulate_without_crossing_the_cap() {
    let p = Pool::new();
    let c = p.client();
    assert_eq!(
        c.try_set_platform_fee(&p.admin, &1001),
        Err(Ok(Error::FeeTooHigh))
    );
    let mut total = 0;
    let mut fees = 0;
    for (key, rate, amount, fee) in [
        (1, 0, 5000, 0),
        (2, 1000, 5000, 500),
        (3, 123, 1234, 15),
        (4, 1000, 1, 0),
    ] {
        p.approve_fee(rate);
        c.set_platform_fee(&p.admin, &rate);
        let id = p.lock(key, amount);
        c.complete_session(&id, &p.seller);
        c.approve_session(&id, &p.buyer);
        total += amount;
        fees += fee;
        assert_eq!(p.balance(&p.treasury), fees);
        assert_eq!(p.balance(&p.seller), total - fees);
        assert_eq!(p.balance(&p.buyer), 100_000 - total);
        assert_eq!(p.balance(&p.id), 0);
    }
}
