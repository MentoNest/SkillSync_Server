# Auth Audit Logging, Request Logging, and Escrow Extensions

This document specifies the implementation plan, API contracts, data model,
events, configuration, and tests for four issues assigned to the project:

| Issue | Feature | Scope |
| --- | --- | --- |
| #1885 | Execute off-chain signed approvals | Ed25519 buyer/seller signatures, per-address nonces, `approve_with_signature`, `OffchainApprovalExecuted` |
| #1878 | Add time-locked vesting releases for sellers | `lock_funds_with_vesting`, `claim_vested`, linear vesting with cliff, dispute handling, vesting events |
| #1778 | Auth audit logging | Expanded `audit_logs` schema, auth event coverage, suspicious-event flagging, admin API, retention/archiving |
| #1768 | Global request logging middleware | Structured JSON request logs, request IDs, levels, timing precision, redaction, stack traces in development only |

This is a documentation-only change. The sections below are written against the
current codebase (`contract/src/lib.rs`, `backend/src/auth`,
`backend/src/audit`, `backend/src/common`, `backend/src/migrations`) and list
the exact files, contracts, and acceptance criteria each implementation step
must satisfy.

Related work already specified elsewhere in the repository: refresh tokens
(#1774), logout and token invalidation (#1775), RBAC (#1776), and the contract
error/timeout extensions (#1871). Integration points with those features are
noted where relevant.

---

## 1. Execute off-chain signed approvals (#1885)

### Current state

- `approve_session(env, session_id, caller)` in `contract/src/lib.rs` requires
  `caller == session.buyer` and `caller.require_auth()`. It is only allowed
  when the session is `Completed`, pays the seller `amount - fee` and the
  treasury `fee`, removes the completion record, marks the session `Approved`,
  and emits `SessionApproved`.
- The contract has no signature verification, no nonce storage, and no way for
  a buyer and seller to pre-authorize settlement with off-chain signatures.
- `contract/Cargo.toml` uses `soroban-sdk = "30"`; `Env::crypto()` exposes
  `ed25519_verify(&BytesN<32> public_key, &Bytes message, &BytesN<64> signature)`.
- Existing helpers to reuse: `require_initialized`, `ReentrancyGuard::enter`,
  `get_session`, `put_session`, `ensure_not_finalized`, `ensure_not_expired`,
  `fee_for`, `payout`, and `require_admin` in `contract/src/lib.rs`.

### Storage additions

Extend `DataKey` with:

| Key | Value type | Purpose |
| --- | --- | --- |
| `Ed25519Key(Address)` | `BytesN<32>` | Registered Ed25519 signing key for an address |
| `OffchainNonce(Address)` | `u64` | Next expected off-chain approval nonce per signer address (default `0`) |

Because the existing `Session` stores `Address` values (`buyer`, `seller`) and
`Crypto::ed25519_verify` takes a raw `BytesN<32>` public key, signatures are
verified against keys registered by each party:

```rust
pub fn register_signing_key(
    env: Env,
    caller: Address,
    public_key: BytesN<32>,
) -> Result<(), ContractError>
```

- Calls `require_initialized(&env)?` and `caller.require_auth()`.
- Stores `DataKey::Ed25519Key(caller.clone()) = public_key`.
- Emits `SigningKeyRegistered { address: caller, public_key }`.
- Re-registering replaces the key; nonces are **not** reset on key rotation so
  a previously signed payload cannot be replayed after rotation.
- `approve_with_signature` returns `ContractError::SigningKeyNotRegistered`
  when either party has no registered key.

Add getters:

```rust
pub fn get_nonce(env: Env, address: Address) -> u64;
pub fn get_signing_key(env: Env, address: Address) -> Option<BytesN<32>>;
```

### Signed payload

The signed message is a deterministic `Bytes` payload built by the contract
(never trusted from calldata) and domain-separated so signatures cannot be
replayed across contracts, sessions, roles, or chains:

```text
payload(role) = sha256(
  "SKILLSYNC_OFFCHAIN_APPROVAL_V1"
  || network_passphrase_id (u32 big-endian; SHALL be derived from env or configured)
  || contract_address (UTF-8 bytes of Address::to_string())
  || session_id (raw Bytes, length-prefixed)
  || buyer (UTF-8 bytes of Address::to_string())
  || seller (UTF-8 bytes of Address::to_string())
  || token (UTF-8 bytes of Address::to_string())
  || amount (i128 big-endian, 16 bytes)
  || role ("buyer" | "seller" UTF-8 bytes)
  || signer_address (UTF-8 bytes of Address::to_string())
  || nonce (u64 big-endian, 8 bytes)
)
```

- The buyer signs `payload("buyer")` with the buyer's current nonce.
- The seller signs `payload("seller")` with the seller's current nonce.
- Each signature covers the session ID, the full session economic terms, the
  signer role, the signer address, and a per-address nonce. Replays on another
  session, contract instance, role, or after a nonce increment are rejected.
- A shared helper `approval_payload(env, session, role, signer, nonce) -> Bytes`
  must construct the payload so unit tests can recompute it.

### `approve_with_signature`

```rust
pub fn approve_with_signature(
    env: Env,
    session_id: Bytes,
    buyer_sig: BytesN<64>,
    seller_sig: BytesN<64>,
) -> Result<(), ContractError>
```

Behavior, in order:

1. `require_initialized(&env)?` and enter a `ReentrancyGuard`.
2. Load the session with `get_session(&env, &session_id)?`.
3. Reject finalized or disputed sessions:
   - `Approved | Refunded | Resolved | Completed` → `InvalidSessionState`
     (off-chain approvals are the settlement step; a `Completed` session has
     already had the seller's on-chain completion and may still settle via
     signatures, so allow `Locked | Completed` as pre-approval states, and
     reject `Disputed` with `SessionInDispute` and other statuses with
     `InvalidSessionState`).
4. `ensure_not_expired(&session, env.ledger().sequence())?`.
5. Resolve both registered Ed25519 keys; missing key →
   `SigningKeyNotRegistered`.
6. Read `buyer_nonce = get_nonce(buyer)` and `seller_nonce = get_nonce(seller)`.
7. Build both payloads and verify both signatures with
   `env.crypto().ed25519_verify(&key, &payload, &signature)`.
   Verification must occur **before any storage write or token transfer**. An
   invalid signature must fail the call without consuming either nonce. Map
   verification failure to `ContractError::InvalidSignature` (where the SDK's
   panicking crypto call is isolated in a helper; tests assert the invocation
   fails and no state changed).
8. Increment both nonces in persistent storage (`checked_add(1)` captured by
   the `Overflow` error mapping; a nonce is incremented only after both
   signatures verify).
9. Perform the same payout split as `approve_session`: `fee = fee_for(amount)`,
   `seller_amount = amount - fee`, transfer `seller_amount` of `session.token`
   to the seller and `fee` to the treasury from the contract. Remove
   `DataKey::Completion(session_id)` if present, set
   `session.status = SessionStatus::Approved`, persist the session.
10. Emit `OffchainApprovalExecuted` (see below).
11. Return `Ok(())`.

Add wrapper `approve_with_signature_bytes32(env, session_id: BytesN<32>,
buyer_sig, seller_sig)` mirroring the existing `*_bytes32` entry points.

### Event

```rust
#[soroban_sdk::contractevent(topics = ["OffchainApprovalExecuted"])]
pub struct OffchainApprovalExecuted {
    #[topic]
    pub session_id: Bytes,
    pub buyer: Address,
    pub seller: Address,
    pub amount: i128,
    pub fee: i128,
    pub seller_amount: i128,
    pub buyer_nonce: u64,
    pub seller_nonce: u64,
    pub timestamp: u64,
}
```

Also add the supporting event:

```rust
#[soroban_sdk::contractevent(topics = ["SigningKeyRegistered"])]
pub struct SigningKeyRegistered {
    pub address: Address,
    pub public_key: BytesN<32>,
}
```

### Error variants

Add to `ContractError` (keep existing variant codes unchanged; use the next
free auth-code range 204+ and a dedicated off-chain range):

| Variant | Code | Meaning |
| --- | --- | --- |
| `InvalidSignature` | `204` | Ed25519 verification failed for buyer or seller |
| `SigningKeyNotRegistered` | `205` | Buyer or seller has no registered signing key |
| `NonceOverflow` | `206` | Per-address nonce reached `u64::MAX` |
| `OffchainApprovalExpired` | `704` | Reserved for future deadline support; not required by #1885 |

### Tests

Add contract unit tests in `contract/src/test.rs` (and a `contract/tests/offchain_approvals.rs`
integration suite using `env.crypto()` / test keypairs):

- Successful buyer + seller signed approval of a `Completed` session pays the
  seller and treasury, marks the session `Approved`, increments both nonces,
  and publishes `OffchainApprovalExecuted` with the correct fields.
- Successful approval of a `Locked` session (settlement without an on-chain
  `complete_session`) completes payout in one on-chain transaction.
- Replaying the same signatures fails after the nonces increment (nonce
  mismatch / `InvalidSignature`), with no second payout.
- A signature from the wrong party, wrong session ID, wrong role, wrong amount,
  wrong token, wrong contract, or a tampered payload fails and leaves nonces
  and balances unchanged.
- Disputed, refunded, resolved, expired, or unknown sessions fail with the
  appropriate existing errors; reentrancy guard is honored.
- Missing signing key returns `SigningKeyNotRegistered`; key rotation keeps
  the nonce and invalidates signatures made with the previous key.
- Nonce increments are independent per address, so one signer's later approval
  does not affect another signer's nonce.
- `*_bytes32` wrapper behaves identically.

### Acceptance criteria mapping

- [x] `approve_with_signature(session_id, buyer_sig, seller_sig)` executes
  settlement from off-chain approvals.
- [x] Buyer and seller signatures are verified with Ed25519
  (`env.crypto().ed25519_verify`).
- [x] The signed payload includes the session ID and a nonce, with domain
  separation and full session binding.
- [x] Nonces are tracked per signer address in persistent storage and consumed
  only on a successful approval.
- [x] An `OffchainApprovalExecuted` event is emitted with session, parties,
  payout split, nonces, and timestamp.

---

## 2. Add time-locked vesting releases for sellers (#1878)

### Current state

- `lock_funds(env, session_id, buyer, seller, amount, token_address)` checks
  `require_initialized`, validates `amount > 0`, rejects duplicate session IDs,
  calls `buyer.require_auth()`, transfers `amount` of the token into the
  contract, stores a `Session` with `status = Locked`, `created_at`, and
  `expires_at = current_ledger + max_duration`, and emits `FundsLocked`.
- There is no vesting concept, no per-session accounting for funds already
  claimed by the seller, and dispute settlement pays the full `session.amount`
  as `buyer_share + seller_share`.
- Ledger time is represented by `env.ledger().sequence()` (as used for
  `DISPUTE_WINDOW` and `expires_at`).

### Storage additions

Extend `DataKey` with:

| Key | Value type | Purpose |
| --- | --- | --- |
| `Vesting(Bytes)` | `VestingSchedule` | Vesting state for a session |
| `VestingClaimed(Bytes)` | `i128` | Total already claimed by the seller (default `0`) |

New stored struct:

```rust
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VestingSchedule {
    pub session_id: Bytes,
    pub seller: Address,
    pub buyer: Address,
    pub token: Address,
    pub total: i128,
    pub start_ledger: u32,
    pub cliff_ledgers: u32,
    pub duration_ledgers: u32,
    pub claimed: i128,
    pub active: bool,
}
```

### `lock_funds_with_vesting`

The vesting-specific parameters from the issue are `(session_id, seller,
amount, cliff_ledgers, vesting_duration)`. Because the contract has no ambient
token or caller identity, the entry point also takes the buyer and token
address used by the existing `lock_funds` flow:

```rust
pub fn lock_funds_with_vesting(
    env: Env,
    session_id: Bytes,
    buyer: Address,
    seller: Address,
    amount: i128,
    token_address: Address,
    cliff_ledgers: u32,
    vesting_duration: u32,
) -> Result<(), ContractError>
```

Validation and behavior:

1. `require_initialized(&env)?`.
2. `amount > 0`, otherwise `InvalidAmount`.
3. `vesting_duration > 0` and `cliff_ledgers <= vesting_duration`, otherwise
   `InvalidVestingSchedule` (code `510`).
4. Reject duplicate session IDs (`DuplicateSessionId`) and any session that
   already has a vesting schedule (`VestingAlreadyExists`, code `511`).
5. `buyer.require_auth()`.
6. Transfer `amount` of `token_address` from `buyer` to the contract using the
   same `token::Client::new(...).transfer(...)` call as `lock_funds`.
7. Create the `Session` exactly as `lock_funds` does (`Locked`, `created_at`,
   `expires_at = current_ledger + max_duration`) and store it.
8. Store `VestingSchedule` with `start_ledger = env.ledger().sequence()`,
   `claimed = 0`, `active = true`, and set `DataKey::VestingClaimed` to `0`.
9. Emit `FundsLocked` (unchanged) and `VestingCreated`:

```rust
#[soroban_sdk::contractevent(topics = ["VestingCreated"])]
pub struct VestingCreated {
    #[topic]
    pub session_id: Bytes,
    pub buyer: Address,
    pub seller: Address,
    pub token: Address,
    pub total: i128,
    pub start_ledger: u32,
    pub cliff_ledgers: u32,
    pub duration_ledgers: u32,
}
```

Add `lock_funds_with_vesting_bytes32` mirroring the existing wrappers.

### Claimable math

Use ledger sequence elapsed time with overflow-safe arithmetic:

```text
elapsed = min(duration_ledgers, current_ledger.saturating_sub(start_ledger))
if elapsed < cliff_ledgers: vested = 0
else: vested = total * elapsed / duration_ledgers   (floor, rounded down)
claimable = max(0, vested - claimed)
```

Implement with the same split-multiply pattern as `fee_for` so large `i128`
amounts cannot overflow:

```text
vested = (total / duration) * elapsed + ((total % duration) * elapsed) / duration
```

- Before the cliff, vested and claimable are `0`.
- At or after `start_ledger + duration_ledgers`, vested equals `total` and any
  rounding remainder stays claimable, so the seller can eventually claim the
  full `total`.
- Clamp `elapsed` to `duration_ledgers` and reject stale schedules whose
  `duration_ledgers == 0` defensively.

Add a read-only view:

```rust
pub fn get_claimable(env: Env, session_id: Bytes) -> Result<i128, ContractError>;
pub fn get_vesting_schedule(env: Env, session_id: Bytes) -> Result<VestingSchedule, ContractError>;
```

### `claim_vested`

```rust
pub fn claim_vested(env: Env, session_id: Bytes) -> Result<i128, ContractError>
```

Behavior:

1. `require_initialized(&env)?` and enter a `ReentrancyGuard`.
2. Load session and vesting schedule; missing either returns
   `SessionNotFound` / `VestingNotFound` (code `512`).
3. Load `schedule`; require `schedule.active`, otherwise
   `VestingNotActive` (code `513`).
4. Reject disputed sessions (`SessionInDispute`) and terminal session statuses
   (`Refunded`, `Resolved`, `Approved` with inactive schedule); allow claiming
   while the session is `Locked` or `Completed`.
5. `schedule.seller.require_auth()`.
6. Compute `claimable` using the ledger sequence rules above.
7. If `claimable == 0`, return `Err(ContractError::NothingToClaim)` (code
   `514`), except when nothing has ever been claimable and the seller may retry
   after the cliff; no state changes are made.
8. `schedule.claimed = schedule.claimed.checked_add(claimable)` (overflow →
   `Overflow`), persist the schedule, and update `DataKey::VestingClaimed`.
9. Transfer `claimable` of `schedule.token` from the contract to
   `schedule.seller`.
10. Emit `VestingClaimed` and return `Ok(claimable)`.

```rust
#[soroban_sdk::contractevent(topics = ["VestingClaimed"])]
pub struct VestingClaimed {
    #[topic]
    pub session_id: Bytes,
    pub seller: Address,
    pub amount: i128,
    pub total_claimed: i128,
    pub timestamp: u64,
}
```

Add `claim_vested_bytes32` wrapper.

### Dispute, refund, and expiry handling

The vesting schedule and escrow must stay consistent in every settlement path:

- **`open_dispute`:** allowed while the session is `Locked` or `Completed`; it
  snapshots the vesting split at the dispute-open ledger (or resolution uses
  the dispute-open ledger) and marks the schedule inactive so no further
  `claim_vested` succeeds while disputed. Store the snapshot accrued amount
  (e.g. `DataKey::DisputeVestingSnapshot(session_id) -> (u32, i128)`) or
  retain `schedule` with `active = false` for the resolver.
- **`resolve_dispute(session_id, caller, buyer_share, seller_share)`:**
  for a vesting session compute:
  - `vested = vested_amount(schedule, dispute_ledger)`,
  - `unvested = total - vested`,
  - `seller_unclaimed = vested - schedule.claimed`.
  Enforce `buyer_share == unvested` and
  `seller_share == seller_unclaimed` (or allow the admin to allocate only
  `buyer_share >= unvested`, capped by the remaining escrow, with the
  remaining seller payout equal to `seller_unclaimed`; `InvalidSplit`
  otherwise). Pay the buyer the unvested share, pay the seller the vested but
  unclaimed share, pay fees on the seller share via `fee_for`, mark the
  schedule inactive with `claimed = vested`, remove snapshots, and set the
  session `Resolved`. **Unvested amounts always return to the buyer.**
- **`refund_session` / `auto_refund` / `cancel_expired_session`:** for a
  vesting session, pay the buyer all remaining unvested funds (and any
  unclaimed balance after subtracting what was already vested/claimed as
  appropriate for that path), mark the schedule inactive, and emit the
  existing refund event. `Approved` settlement with a vesting schedule pays
  `seller_amount` only after `claim_vested` has been accounted for, so the
  contract never pays twice for the same vested amount.

All paths must preserve the invariant:

```text
contract token balance for session
  >= (total - claimed - paid_out)   and   total == claimed + unvested + paid_out
```

### Error variants

Add to `ContractError` (codes are illustrative next-free values; keep existing
codes untouched):

| Variant | Code | Meaning |
| --- | --- | --- |
| `InvalidVestingSchedule` | `510` | Duration is zero or cliff exceeds duration |
| `VestingAlreadyExists` | `511` | Session already has a vesting schedule |
| `VestingNotFound` | `512` | Session has no vesting schedule |
| `VestingNotActive` | `513` | Schedule was cancelled or settled |
| `NothingToClaim` | `514` | Claimable amount is zero |

### Tests

Add `contract/tests/vesting.rs` and/or unit tests in `contract/src/test.rs`:

- `lock_funds_with_vesting` locks the token, creates the session and schedule,
  emits `FundsLocked` and `VestingCreated`; rejects zero amount, zero
  duration, `cliff > duration`, duplicate IDs, and missing/failed buyer auth.
- Before the cliff `claim_vested` returns `NothingToClaim` (and
  `get_claimable` returns `0`); at the cliff boundary claims exactly the
  accrued linear amount; mid-duration claims are proportional; after duration
  the remainder is fully claimable with no dust left in the contract.
- Partial claims accumulate in `claimed` and `VestingClaimed.total_claimed`;
  a second claim at the same ledger returns `NothingToClaim`; ledger time
  moves with `env.ledger().set_sequence_number(...)`.
- Non-seller claim fails; unknown session/schedule fails; reentrancy guard is
  respected.
- Dispute before/after cliff: opening a dispute stops further claims, and
  `resolve_dispute` returns unvested funds to the buyer and vested unclaimed
  funds (minus applicable fees) to the seller; already-claimed funds are not
  paid again. Session ends `Resolved`, schedule inactive.
- Expired/cancelled/refunded vesting sessions return the correct buyer amount
  and cannot be claimed afterwards.
- Large `i128` values near `i128::MAX` do not overflow the claimable math
  except where the total exceeds the valid token amount.

### Acceptance criteria mapping

- [x] `lock_funds_with_vesting(session_id, seller, amount, cliff_ledgers,
  vesting_duration)` is provided (extended with the existing `buyer` and
  `token_address` contract context parameters).
- [x] The seller claims vested funds via `claim_vested(session_id)`.
- [x] Claimable amount equals `total * elapsed / duration` using the
  overflow-safe split calculation, with cliff and duration clamping.
- [x] Unvested amounts return to the buyer when the session is disputed.
- [x] `VestingCreated` and `VestingClaimed` events are emitted.

---

## 3. Auth audit logging (#1778)

### Current state

- `backend/src/audit/audit-log.entity.ts` maps `audit_logs` with `id` (uuid),
  `action` (varchar, indexed), `actorId` (varchar nullable), `targetId`
  (varchar nullable), `metadata` (jsonb nullable), `createdAt` (timestamp).
- `backend/src/migrations/1797552000000-CreateUsersAndProfiles.ts` created the
  `audit_logs` table; `1797552500000-AddPerformanceIndexes.ts` added indexes on
  `(actorId, createdAt)`, `(targetId, createdAt)`, and `(createdAt)`.
- `AuditService.record(entry)` accepts `{ action, actorId?, targetId?,
  metadata? }` and saves the row. `AuditModule` is `@Global()`.
- `AuthService.login()` records `auth.login.success` / `auth.login.failure`
  with IP in `metadata` and the attempted wallet as `targetId`; `logout()`
  records `auth.logout` without IP or user agent. `POST /auth/login` and
  `POST /auth/refresh` pass only `request.ip` today; there is no audit API,
  no suspicious-event flag, no structured event type column, and no retention
  or archiving.
- Admin routes use `@UseGuards(JwtAuthGuard, RolesGuard)` and `@Roles('admin')`
  (see `backend/src/admin-dashboard/dashboard.controller.ts`).

### Data model

Extend `audit_logs` via migration
`backend/src/migrations/1797552700000-ExpandAuthAuditLogs.ts` and update
`AuditLog` entity. Keep existing columns for backward compatibility with
existing audit records and other services (`account`, `profiles`, `suspension`,
etc.); add the auth-focused columns:

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | uuid | PK, default `uuid_generate_v4()` (existing) |
| `action` | varchar | existing, retained; set equal to `eventType` for new rows |
| `actorId` | varchar | existing, retained; set equal to `userId` for new rows |
| `targetId` | varchar | existing, retained; may hold the target user/resource |
| `metadata` | jsonb | existing, retained; set equal to `details` for new rows |
| `createdAt` | timestamp | existing, retained; set equal to `timestamp` |
| `userId` (`user_id`) | uuid | nullable; FK → `users.id` `ON DELETE SET NULL`; ordinary index |
| `eventType` (`event_type`) | varchar(64) | not null for new rows (default `'legacy.event'` for backfill); index |
| `timestamp` (`timestamp`) | timestamptz | not null default `now()`; index |
| `success` (`success`) | boolean | not null default `true` |
| `ipAddress` (`ip_address`) | varchar(45) | nullable; IPv4/IPv6 |
| `userAgent` (`user_agent`) | varchar(512) | nullable; truncated from `User-Agent` |
| `details` (`details`) | jsonb | not null default `'{}'`; structured event-specific data |
| `isSuspicious` (`is_suspicious`) | boolean | not null default `false`; partial index where `true` |

Backfill in the migration:

```sql
UPDATE audit_logs
SET
  user_id = actor_id::uuid  -- guarded with a regex uuid check; otherwise NULL
  event_type = action,
  timestamp = "createdAt",
  details = COALESCE(metadata, '{}'::jsonb),
  success = (action NOT LIKE '%failure%' AND action NOT LIKE '%failed%')
WHERE event_type IS NULL OR event_type = 'legacy.event';
```

Create indexes (idempotent `CREATE INDEX IF NOT EXISTS`):

- `IDX_audit_logs_user_id` on `(user_id)`
- `IDX_audit_logs_event_type` on `(event_type)`
- `IDX_audit_logs_timestamp` on `(timestamp)`
- `IDX_audit_logs_suspicious` on `(is_suspicious)` with
  `WHERE is_suspicious = true`
- `IDX_audit_logs_user_event_time` on `(user_id, event_type, timestamp)` for
  the admin API query path.

Keep the existing `IDX_audit_logs_action`, `actorId`/`createdAt`/`targetId`
indexes intact. The `down()` migration drops only the new indexes and columns.

### Event catalog

Define `backend/src/audit/audit-events.ts` with constants and types:

| `eventType` | `success` | Trigger | `details` contents |
| --- | --- | --- | --- |
| `auth.login.success` | `true` | `AuthService.login` succeeds | `{ ip, wallet }` |
| `auth.login.failure` | `false` | Login nonce/signature/throttle/unknown-user failure | `{ ip, reason, wallet, attemptCount? }` — attempted wallet address MUST be present |
| `auth.logout` | `true` | `AuthService.logout` | `{ ip, jti? }` |
| `auth.refresh.success` | `true` | Refresh token accepted | `{ ip, userAgent, oldJti?, familyId? }` |
| `auth.refresh.failure` | `false` | Refresh token invalid/expired/reused/revoked | `{ ip, reason, tokenJti? }` |
| `auth.credentials.changed` | `true` | Password-equivalent change (wallet address change, signing key rotation, recovery/re-auth method change) | `{ ip, changeType, changedFields }` (never raw secrets/tokens) |
| `auth.role.assigned` | `true` | Role granted to a user | `{ ip, roleName, assignedBy }` |
| `auth.role.revoked` | `true` | Role removed from a user | `{ ip, roleName, revokedBy }` |
| `auth.suspicious.activity` | `false` | Suspicious login/refresh behaviour detected | `{ ip, reason, wallet?, failureCount, windowSeconds }` |

- Every auth event stores `userId` (actor when known, otherwise target user),
  `targetId` (wallet address or target user id), `ipAddress`, `userAgent`,
  `timestamp`, and `success` plus the details JSON.
- Failed login attempts always include the attempted wallet address in
  `targetId` and `details.wallet`. Unknown wallets therefore have `userId =
  null` and never fail due to the FK.
- Capture request metadata in `AuthController`: pass `@Req() request` into
  `refresh()` and `logout()` (login already receives it) and extract
  `request.ip` and `request.get('user-agent')`. Any client-supplied
  `X-Forwarded-For` is only trusted according to `TRUST_PROXY`.
- Never persist nonces, signatures, JWTs, or raw refresh tokens in
  `details`.

### Suspicious-activity detection

Add `backend/src/auth/suspicious-activity.service.ts` (or extend the hooks
planned in #1782) called by `AuthService` on login/refresh failures:

- Keep a Redis sliding counter keyed by wallet and by IP
  (`auth:audit:failures:wallet:<wallet>` and
  `auth:audit:failures:ip:<ip>`) with a window configured by
  `AUTH_SUSPICIOUS_WINDOW_SECONDS` (default `300`) and threshold
  `AUTH_SUSPICIOUS_FAILURE_THRESHOLD` (default `5`).
- When a failure makes the counter reach the threshold within the window,
  record the failure audit entry with `isSuspicious: true` and also write an
  `auth.suspicious.activity` audit event with `isSuspicious: true`,
  `success: false`, and `details: { reason: 'multiple_rapid_failures',
  failureCount, windowSeconds, wallet, ip }`.
- Rapid failures for the same wallet from different IPs or the same IP across
  multiple wallets flag both the source failure row and the aggregate event.
  Multiple rapid failures MUST set `isSuspicious: true` on the triggering
  failure audit row.
- Suspicious detection failure (e.g. Redis outage) must not mask the original
  auth error; log and fall back to database failure counts if needed.

### Audit service and auth integration

Extend `AuditEntry` in `backend/src/audit/audit.service.ts`:

```ts
export interface AuditEntry {
  action?: string;          // legacy callers; defaults to eventType
  eventType?: string;       // preferred
  actorId?: string | null;  // legacy; defaults to userId
  userId?: string | null;
  targetId?: string | null;
  success?: boolean;
  ipAddress?: string | null;
  userAgent?: string | null;
  details?: Record<string, unknown>;
  metadata?: Record<string, unknown>; // legacy; defaults to details
  isSuspicious?: boolean;
}
```

`record(entry)` creates a row populating both the new columns and the legacy
aliases (`action = eventType`, `actorId = userId`, `metadata = details`,
`createdAt = timestamp`) so existing callers and tests keep working. It must
also expose:

- `recordAuthEvent(event)` — validates the event catalog, fills defaults
  (`success`, `timestamp: new Date()`, `isSuspicious: false`), and calls
  `record`.
- `findForAdmin(query)` — paginated/filterable query by `userId`, `eventType`,
  `success`, `isSuspicious`, `from`, `to`, `ipAddress`, ordered by `timestamp`
  descending (use the existing pagination conventions in
  `backend/src/common/pagination`).
- `cleanupExpired()` — deletes rows older than retention after archiving.
- `archiveExpired(before: Date)` — copies/inserts rows older than `before` into
  `audit_logs_archive` (same columns plus `archived_at timestamptz default
  now()`), in batches, then deletes those archived ids from `audit_logs` inside
  a transaction. The migration creates `audit_logs_archive` and an index on
  `(archived_at)` / `(user_id, timestamp)`.
- `record()` for auth events should be awaited; a persistence failure is
  logged and, for login/refresh/logout, must not leak details to the client.
  Decide fail-open behaviour explicitly: auth still completes but the failure
  is logged with structured error metadata.

### Admin-only audit API

Add `backend/src/audit/audit-admin.controller.ts` (registered in
`AuditModule`), guarded with `@UseGuards(JwtAuthGuard, RolesGuard)` and
`@Roles('admin')`:

- `GET /api/v1/admin/audit-logs`
  - Query params: `page`, `limit` (reuse pagination DTO defaults/max), `userId`,
    `eventType`, `success` (boolean), `isSuspicious` (boolean), `ipAddress`,
    `from` (ISO-8601), `to` (ISO-8601).
  - Returns the standard paginated success envelope with `data.items` and
    `data.meta`; each item exposes `id`, `userId`, `eventType`, `success`,
    `ipAddress`, `userAgent`, `details`, `isSuspicious`, `timestamp`.
- `GET /api/v1/admin/audit-logs/:id` — single entry, `404` via
  `AppNotFoundException` when absent.
- `POST /api/v1/admin/audit-logs/cleanup` — optional admin-triggered
  retention run returning `{ archived, deleted, cutoff }`.
- All routes must reject unauthenticated requests (`401`) and non-admin
  authenticated users (`403` using `AppForbiddenException`/RolesGuard).
- Document the endpoints in Swagger and keep `ApiDeprecationMiddleware` /
  response envelope behavior unchanged.

### Retention and archiving

- Add environment configuration in `backend/src/config/environment.ts`:
  - `AUDIT_LOG_RETENTION_DAYS` — integer, default `90`, valid range `1–3650`;
    invalid values fail startup validation like other env settings.
  - `AUDIT_LOG_ARCHIVE_BATCH_SIZE` — integer, default `1000`, range
    `1–10000`.
  - `AUDIT_LOG_CLEANUP_INTERVAL_HOURS` — integer, default `24`, range `1–168`.
  - `AUTH_SUSPICIOUS_FAILURE_THRESHOLD` — default `5`, range `1–100`.
  - `AUTH_SUSPICIOUS_WINDOW_SECONDS` — default `300`, range `1–86400`.
- Add `.env.example` entries (in `backend/` if present at project root).
- Implement scheduled cleanup in `AuditService` using an interval timer
  (Nest `OnModuleInit`/`OnModuleDestroy`, `.unref()` so it does not keep the
  process alive, guarded so only one run executes at a time and only in
  non-test environments or when explicitly enabled). Each run:
  1. computes `cutoff = now - retentionDays * 24h`;
  2. archives rows with `timestamp < cutoff` into `audit_logs_archive` in
     configured batches in a transaction;
  3. deletes archived rows from `audit_logs`;
  4. logs counts (`{ archived, deleted, cutoff }`) via the structured logger
     from #1768.
- Retention must not delete already-archived rows from the archive table
  without a separate longer archival policy; document that archive table is
  retained indefinitely unless manually pruned.

### Tests

Add `backend/src/audit/audit.service.spec.ts` expansions, an
`audit-admin.controller.spec.ts`, an `auth.service.spec.ts` update, and a
migration/e2e test:

- Entity/record persists all new fields and mirrors legacy `action`,
  `actorId`, `metadata`, `createdAt`; omitted optional fields normalize to
  `null`/`{}`/`false`/`true` as specified.
- Login success/failure, logout, refresh success/failure, credential change,
  role assign/revoke, and suspicious activity each write the right
  `eventType`, `success`, IP, user agent, timestamp, and details JSON.
- Failed login for an unregistered wallet stores the attempted address and
  `userId = null`; failed login for a known wallet stores `userId`.
- Five rapid failures within the configured window set `isSuspicious: true`
  on the triggering failure row and create an `auth.suspicious.activity`
  event; failures outside the window or below threshold do not.
- Admin API returns filtered/paginated results; `401` without token, `403` for
  mentor/mentee users, `200`/envelope for admin; invalid query params produce
  validation errors.
- Retention test: rows older than the retention period are archived then
  deleted, recent rows remain, batch size respected, cleanup is idempotent,
  and transactions roll back on archive failure.
- Migration test: existing rows are backfilled into new columns and all
  required indexes exist.

### Acceptance criteria mapping

- [x] Audit logs are stored in `audit_logs` with indexes on `userId`,
  `eventType`, and `timestamp`.
- [x] Success and failure are tracked with appropriate event types
  (`success` boolean plus distinct `eventType` values).
- [x] IP address, user agent, and timestamp are saved for each auth event.
- [x] `details` is a JSONB field for flexible event-specific data.
- [x] Failed login attempts include the attempted wallet address.
- [x] Suspicious events from multiple rapid failures are flagged with
  `isSuspicious: true`.
- [x] Audit logs API is restricted to admin users only.
- [x] Automatic cleanup removes logs older than the configured retention
  period after archiving.

---

## 4. Global request logging middleware (#1768)

### Current state

- `backend/src/app.module.ts` applies `RequestIdMiddleware`,
  `ApiDeprecationMiddleware`, and `MetricsMiddleware` to `'*'`.
- `RequestIdMiddleware` (`backend/src/common/middleware/request-id.middleware.ts`)
  accepts an incoming `x-request-id` (length ≤ 128) or generates a UUID,
  writes it back onto `request.headers['x-request-id']` and the response
  `X-Request-Id` header.
- `MetricsMiddleware` (`backend/src/metrics/metrics.middleware.ts`) already
  measures request duration with `process.hrtime.bigint()` and observes
  Prometheus metrics on `finish`/`close`.
- `AllExceptionsFilter` logs only 5xx exceptions and includes `stack` in the
  HTTP error body when `NODE_ENV !== 'production'`. There is no structured
  per-request access log and no redaction helper.

### New middleware

Add `backend/src/common/middleware/request-logging.middleware.ts` exporting:

- `RequestLoggingMiddleware` (`@Injectable()`, `NestMiddleware`) or an
  injectable/functional factory usable with `app.use()`.
- `redactSensitiveData(value, options)` — recursive redactor used by the
  middleware and unit tests.
- `SENSITIVE_KEY_PATTERN` — case-insensitive key matcher covering
  `password`, `passwd`, `pwd`, `secret`, `token`, `accessToken`,
  `refreshToken`, `authorization`, `cookie`, `set-cookie`, `x-api-key`,
  `apiKey`, `signature`, `privateKey`, `seed`, `mnemonic`, `nonce`.
- `SENSITIVE_VALUE_PATTERNS` — string matchers for `Bearer <token>`,
  `Basic <token>`, JWT-shaped strings (`eyJ...`), and
  `-----BEGIN ... PRIVATE KEY-----` blocks.

### Log record schema

Emit one structured JSON line per completed request using a dedicated logger
or `console.log(JSON.stringify(record))`:

```json
{
  "timestamp": "2026-12-21T12:00:00.000Z",
  "level": "info",
  "type": "http_request",
  "requestId": "2f1c...",
  "method": "POST",
  "path": "/api/v1/auth/login",
  "statusCode": 200,
  "durationMs": 12.345678,
  "ip": "203.0.113.10",
  "userAgent": "Mozilla/5.0 ...",
  "userId": "uuid-or-null",
  "error": null
}
```

Field rules:

- `durationMs`: `Number(process.hrtime.bigint() - startedAt) / 1_000_000`,
  preserving sub-millisecond precision (at least 3 fractional digits, not
  rounded to whole ms). Record once on `response.once('finish', ...)` and fall
  back to `response.once('close', ...)` if the connection aborts before finish
  (use the same once-guard pattern as `MetricsMiddleware`).
- `level`: `"info"` for status < 400, `"warn"` for 400–499, `"error"` for
  500–599.
- `method`: uppercase HTTP method. `path`: `request.originalUrl` or
  `request.path` **with the query string redacted or omitted**; never log
  raw query values containing tokens (`?token=...` must become
  `?token=%5BREDACTED%5D` or be stripped).
- `ip`: `request.ip`; honor `TRUST_PROXY` through Express as configured today.
- `userAgent`: truncated to 512 characters (matching audit logging).
- `requestId`: read from `request.headers['x-request-id']` populated by
  `RequestIdMiddleware`; if absent (for example when registered before it),
  generate a UUID, write it to both request and response headers, and log it.
- `userId`: from the authenticated `request.user.id` when present, else
  `null`; never log the wallet address or roles unless explicitly safe.
- `error`: for 5xx responses, a redacted error object
  `{ name, message, stack? }`; for non-error responses `null`. Stack traces
  are included **only when `NODE_ENV !== 'production'`** and are omitted
  entirely in production. Error details are populated by
  `AllExceptionsFilter` (set `response.locals.requestError` or an equivalent
  typed property before responding) and are defensively re-redacted.

### Registration and ordering

Register globally so it applies to every route and path (`'*'`) without
per-controller decorators. Either of the following is acceptable as long as
the ordering is guaranteed:

1. In `AppModule.configure(consumer)`, apply
   `RequestIdMiddleware` first, then `RequestLoggingMiddleware` after it (so
   the request ID is always present), followed by the existing deprecation
   and metrics middleware. Keep the global `ApiDeprecationMiddleware` and
   `MetricsMiddleware` behavior unchanged.
2. Or expose a factory and mount `app.use(createRequestLoggingMiddleware())`
   in `backend/src/main.ts` before the Nest module middleware/listen, with the
   middleware itself generating a request ID fallback as described above.

Document the chosen registration in the middleware file header. Global
application is mandatory: every request (health, metrics, API, auth, 404,
errors) must produce exactly one log line when the response finishes/closes.

### Redaction

- **Headers:** redact values for keys matching `SENSITIVE_KEY_PATTERN`
  (replace with `"[REDACTED]"`). At minimum `authorization`, `cookie`,
  `set-cookie`, `x-api-key`, and `x-auth-token`. If headers are logged at all,
  log only a redacted allow-list/object; by default do not log the full header
  object.
- **Body:** never log request/response bodies by default. When error logging
  or explicit debug logging includes body objects, recursively replace any
  key matching `SENSITIVE_KEY_PATTERN` with `"[REDACTED]"` before
  serialization. Handle nested objects, arrays, `Map`-like plain records, and
  `null` safely without throwing on circular references.
- **String values:** apply `SENSITIVE_VALUE_PATTERNS` to free-text fields
  (including error messages and stack traces) so embedded `Bearer` tokens,
  JWTs, and private-key blocks are replaced with `"[REDACTED]"`.
- Redaction must be applied before `JSON.stringify` and must never mutate the
  original request/response objects.

### Configuration and integration

- `LOG_LEVEL` (optional, default `info`) can suppress debug logs; request
  logs are always emitted for `info`/`warn`/`error` levels according to status.
  Add validation to `backend/src/config/environment.ts` if `LOG_LEVEL` is
  introduced (`debug|info|warn|error`, default `info`).
- Keep `AllExceptionsFilter` behavior backward compatible: it may continue to
  log 5xx errors and include `stack` in the response body only outside
  production, but it must also expose the redacted error for the request
  logger. Do not duplicate unbounded stack traces in production logs.
- `RequestLoggingMiddleware` must not throw or change response status/body;
  wrap serialization in a try/catch that falls back to a minimal JSON record
  and logs the serialization failure separately.

### Tests

Add `backend/src/common/middleware/request-logging.middleware.spec.ts` (and
extend `request-id.middleware` tests if request ID fallback moves):

- Success (`2xx`) logs exactly one `info` JSON line with method, path, status,
  durationMs (sub-millisecond precision), ip, userAgent, requestId, userId;
  an aborted (`close`) request still logs once.
- `4xx` logs at `warn`, `5xx` at `error`; 5xx includes error name/message/stack
  outside production and omits `stack` in production.
- Request ID: reuses an incoming valid `x-request-id`, generates one when
  missing, and the logged `requestId` matches the response header.
- Redaction: `authorization`, `cookie`, `x-api-key`, `password`,
  `refreshToken`, nested tokens, arrays, Bearer/JWT/private-key strings are
  replaced; non-sensitive fields remain intact; original objects are not
  mutated; circular objects do not crash.
- Query strings containing `token`/`password` are redacted or omitted; body
  is never logged by default.
- Integration: middleware runs globally in the Nest testing module for a
  sample route, a 404, and a thrown 500, producing exactly one log line per
  request and never changing the response status or envelope.
- Redaction unit tests cover case-insensitive keys, hyphenated keys, and null
  values.

### Acceptance criteria mapping

- [x] Logs all requests with method, path, status, duration, IP, user agent,
  and request ID.
- [x] Shows response time in milliseconds with high precision
  (`process.hrtime.bigint()`, fractional ms).
- [x] Logs errors with stack traces in development only (omitted in
  production).
- [x] Middleware applied globally (module consumer `forRoutes('*')` or
  `app.use()` before routing).
- [x] Unique request ID generated and logged for each request when absent.
- [x] Sensitive data redaction works for headers and body patterns.
- [x] Structured JSON output is emitted (including in production).

---

## Shared changes summary

| Area | Files / artifacts |
| --- | --- |
| Contract storage | `DataKey::Ed25519Key`, `DataKey::OffchainNonce`, `DataKey::Vesting`, `DataKey::VestingClaimed`, `DataKey::DisputeVestingSnapshot` |
| Contract entry points | `register_signing_key`, `get_nonce`, `get_signing_key`, `approve_with_signature[_bytes32]`, `lock_funds_with_vesting[_bytes32]`, `claim_vested[_bytes32]`, `get_claimable`, `get_vesting_schedule` |
| Contract errors | `InvalidSignature`, `SigningKeyNotRegistered`, `NonceOverflow`, `InvalidVestingSchedule`, `VestingAlreadyExists`, `VestingNotFound`, `VestingNotActive`, `NothingToClaim` |
| Contract events | `SigningKeyRegistered`, `OffchainApprovalExecuted`, `VestingCreated`, `VestingClaimed` |
| Backend migrations | `1797552700000-ExpandAuthAuditLogs.ts` (audit columns, archive table, backfill, indexes) |
| Backend audit | `audit-log.entity.ts`, `audit.service.ts`, `audit-events.ts`, `audit-admin.controller.ts`, `audit.module.ts`, `auth.service.ts`, `auth.controller.ts` |
| Backend logging | `common/middleware/request-logging.middleware.ts`, `app.module.ts` / `main.ts`, `common/filters/all-exceptions.filter.ts`, `config/environment.ts` |
| Configuration | `AUDIT_LOG_RETENTION_DAYS` (90), `AUDIT_LOG_ARCHIVE_BATCH_SIZE` (1000), `AUDIT_LOG_CLEANUP_INTERVAL_HOURS` (24), `AUTH_SUSPICIOUS_FAILURE_THRESHOLD` (5), `AUTH_SUSPICIOUS_WINDOW_SECONDS` (300), optional `LOG_LEVEL` (info) |
| Tests | `contract/src/test.rs`, `contract/tests/offchain_approvals.rs`, `contract/tests/vesting.rs`, audit/auth middleware specs, admin audit controller spec, migration/e2e checks |

## Implementation order and cross-issue notes

1. **Global request logging (#1768)** and **auth audit logging (#1778)** share
   redaction and request metadata handling. Implement the redaction helper and
   request metadata extraction first; the audit service can reuse the same
   patterns rather than duplicating them, and request logging should avoid
   logging audit payloads or auth tokens.
2. **Auth audit logging (#1778)** integrates with the refresh-token (#1774) and
   logout/RBAC (#1775/#1776) work: emit `auth.refresh.*` and role/credential
   events at those endpoints, and reuse the suspicious-login hooks planned in
   #1782. Keep the legacy `action`/`actorId`/`metadata` columns populated so
   existing `AuditService.record` callers continue to work.
3. **Off-chain approvals (#1885)** should reuse settlement helpers from
   `approve_session` and existing error codes/event conventions in
   `contract/src/lib.rs`; signed approvals do not require an on-chain
   `complete_session`.
4. **Vesting (#1878)** touches every settlement path (`approve_session`,
   `resolve_dispute`, refunds, expiry). Implement the claimable math and
   schedule storage first, then apply the invariant checks to dispute and
   refund flows so unvested funds always return to the buyer.
