mod common;

use common::Pool;
use soroban_sdk::{testutils::Ledger, String};

#[test]
fn analytics_view_functions_track_lifecycle() {
    let p = Pool::new();
    p.approve_fee(1_000);
    p.client().set_platform_fee(&p.admin, &1_000); // 10%

    assert_eq!(p.client().total_volume_locked(), 0);
    assert_eq!(p.client().total_fees_collected(), 0);
    assert_eq!(p.client().active_sessions_count(), 0);
    assert_eq!(p.client().dispute_rate(), (0, 0));
    assert_eq!(p.client().average_resolution_time(), 0);

    // Session 1: lock -> complete -> approve
    let s1 = p.lock(1, 1_000);
    assert_eq!(p.client().total_volume_locked(), 1_000);
    assert_eq!(p.client().active_sessions_count(), 1);
    assert_eq!(p.client().dispute_rate(), (0, 1));

    p.client().complete_session(&s1, &p.seller);
    assert_eq!(p.client().active_sessions_count(), 1);

    p.client().approve_session(&s1, &p.buyer);
    assert_eq!(p.client().active_sessions_count(), 0);
    assert_eq!(p.client().total_fees_collected(), 100);

    // Session 2: lock -> dispute -> resolve after 50 ledgers
    let s2 = p.lock(2, 2_000);
    assert_eq!(p.client().total_volume_locked(), 3_000);
    assert_eq!(p.client().active_sessions_count(), 1);

    p.client()
        .open_dispute(&s2, &p.buyer, &String::from_str(&p.env, "issue"));
    assert_eq!(p.client().active_sessions_count(), 0);
    assert_eq!(p.client().dispute_rate(), (1, 2));

    p.env.ledger().with_mut(|l| l.sequence_number += 50);
    p.approve_dispute(&s2, 1_000, 1_000);
    p.client().resolve_dispute(&s2, &p.admin, &1_000, &1_000);
    assert_eq!(p.client().total_fees_collected(), 300);
    assert_eq!(p.client().average_resolution_time(), 50);
}
