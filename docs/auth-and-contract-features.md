# Authentication and Escrow Contract Extensions

This document specifies the implementation plan, API contracts, data model,
configuration, and tests for four issues assigned to the project:

| Issue | Feature | Scope |
| --- | --- | --- |
| #1774 | Refresh token support | Rotating refresh tokens persisted in PostgreSQL with device audit metadata |
| #1782 | Suspicious login detection hooks | Failed-attempt counters, new-IP and impossible-travel detection, alerts, dashboard API |
| #1871 | Timeout and dispute errors (500–503) | `ContractError` variants and deterministic error mapping for timeout/dispute flows |
| #1875 | Support any Soroban-compliant token per session | `transfer_from` escrow funding, single-token sessions, configurable fee asset |

This is a documentation-only change. The sections below are written against the
current codebase (`backend/src/auth`, `backend/src/audit`, `contract/src/lib.rs`)
and call out the exact files and acceptance criteria each implementation step
must satisfy.

Related work already specified elsewhere in the repository: logout and token
versioning (#1775), RBAC (#1776), and wallet normalization (#1781). Whenever this
document references those features it notes the integration point explicitly.

---

## 1. Refresh token support (#1774)

### Current state

- `POST /api/v1/auth/refresh` is wired in `backend/src/auth/auth.controller.ts`
  through `AuthService.refresh(refreshToken)`.
- `AuthService.issueTokens(user)` already returns an access/refresh pair where
  both JWTs share the core claims (`sub`, `wallet`, `roles`, `status`) and carry
  `type: 'access' | 'refresh'` plus a unique `jti`.
- `JWT_REFRESH_TTL_SECONDS` defaults to 7 days; `JWT_ACCESS_TTL_SECONDS`
  defaults to 15 minutes (`backend/src/auth/auth.service.ts`).
- Gaps: refresh tokens are stateless, are not stored in PostgreSQL, are not
  rotated, carry no device metadata, and reuse/concurrent refresh is not
  detected. `logout` only blacklists the access token.

### Persistence

Add a TypeORM entity `backend/src/auth/entities/refresh-token.entity.ts`
mapping table `refresh_tokens`, plus migration
`backend/src/migrations/1797552700000-CreateRefreshTokens.ts`.

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | uuid | primary key, generated |
| `userId` (`user_id`) | uuid | FK → `users.id`, `ON DELETE CASCADE`, not null |
| `familyId` (`family_id`) | uuid | not null; all rotations of one login share a family |
| `jti` | varchar(64) | unique, not null; matches the JWT `jti` claim |
| `tokenHash` (`token_hash`) | varchar(64) | unique, not null; SHA-256 hex of the raw refresh JWT |
| `userAgent` (`user_agent`) | varchar(512) | nullable; from `User-Agent` header |
| `ipAddress` (`ip_address`) | varchar(45) | nullable; IPv4/IPv6 request IP |
| `expiresAt` (`expires_at`) | timestamptz | not null |
| `revokedAt` (`revoked_at`) | timestamptz | nullable; set when rotated, revoked, or reused |
| `replacedByJti` (`replaced_by_jti`) | varchar(64) | nullable; the successor token's `jti` |
| `createdAt` (`created_at`) | timestamptz | default `now()` |

Indexes: `(user_id)`, `(family_id)`, `(expires_at)`, unique `(token_hash)` and
unique `(jti)`. Only the SHA-256 hash of the token is stored; raw refresh tokens
are never persisted or logged.

### Token claims and expiration

- Both access and refresh tokens keep the same core claims produced by
  `issueTokens`: `sub`, `wallet`, `roles`, `status`, `jti`, `iat`, `exp`, and
  (once #1775 token versioning lands) `tv`. The only difference is
  `type: 'access'` versus `type: 'refresh'` and the expiration/jti values.
- Refresh lifetime is read from `JWT_REFRESH_TTL_SECONDS` and clamped to the
  supported range of **7–30 days** (`604800`–`2592000` seconds). A value outside
  the range is rejected by environment validation with a clear startup error.
- Access lifetime remains `JWT_ACCESS_TTL_SECONDS` (default 900 seconds).

### Endpoint contract

#### `POST /api/v1/auth/refresh`

- **Auth:** none; the refresh token is the credential.
- **Request body (`RefreshDto`):** `{ "refreshToken": "<jwt>" }`.
- **Request metadata captured:** `User-Agent` header and client IP (pass
  `@Req()` into the controller method, matching `login`).
- **Success:** `200 OK`
  ```json
  {
    "accessToken": "<new access jwt>",
    "refreshToken": "<new refresh jwt>",
    "tokenType": "Bearer",
    "expiresIn": 900
  }
  ```
- **Errors:** all authentication failures are `401` with the standard error
  envelope (`code` plus a non-ambiguous `message`):
  - expired refresh JWT or expired database row → `refresh_token_expired`
    (`"Refresh token has expired"`);
  - unknown/never-issued refresh token → `refresh_token_invalid`
    (`"Invalid refresh token"`);
  - already rotated/revoked token → `refresh_token_revoked`
    (`"Refresh token has been revoked"`);
  - reuse of a rotated token → `refresh_token_revoked`, plus a security alert
    and full-family revocation (see below).

Add these codes to `ErrorCode` in
`backend/src/common/exceptions/app.exceptions.ts` and keep the HTTP status at
401 for all of them.

### Issuing, rotation, and concurrent refresh detection

1. **Login (`AuthService.login`)**
   - After signature verification, create the refresh JWT with a new `jti` and
     a new `familyId`, and persist a `refresh_tokens` row containing the hash,
     `jti`, `familyId`, `userId`, `userAgent`, `ipAddress`, and `expiresAt`.
   - `AuthController.login` must pass both `request.ip` and
     `request.headers['user-agent']` to `AuthService.login`.
   - Return the token pair as before; the raw token is returned to the client
     but only its hash is stored.
2. **Refresh (`AuthService.refresh`)**
   1. Verify the JWT signature, algorithm, expiry, and `type === 'refresh'`.
      Map JWT expiry to `refresh_token_expired`.
   2. Compute `tokenHash = sha256(rawToken)` and load the refresh row by
      `tokenHash` (with the user relation or a follow-up user lookup). If no
      row exists, return `401 refresh_token_invalid`.
   3. If `expiresAt <= now`, mark the row revoked if not already and return
      `401 refresh_token_expired`.
   4. If `revokedAt` is already set, treat the request as **refresh token
      reuse/concurrent refresh**:
      - revoke every active row in the same `familyId` (set `revokedAt`);
      - write audit action `auth.refresh.reuse_detected` with
        `metadata.isSuspicious: true`, `familyId`, `jti`, `ip`, `userAgent`;
      - trigger the admin security alert hook from #1782 (best effort);
      - return `401 refresh_token_revoked`.
   5. Atomically rotate inside a database transaction:
      - claim the presented row with a conditional update
        (`UPDATE refresh_tokens SET revoked_at = now() WHERE id = :id AND revoked_at IS NULL`),
        or `SELECT ... FOR UPDATE`; if zero rows were affected, another request
        rotated the same token concurrently → apply step 4 (family revocation +
        suspicious audit + `401 refresh_token_revoked`);
      - create a new refresh row in the **same** `familyId` with a new `jti`,
        new hash, new expiration, and the current request's IP/user-agent;
      - set the old row's `replacedByJti` to the new `jti`;
      - issue a new access token and the new refresh token for the user.
   6. Record audit action `auth.refresh.success` with `actorId`, `familyId`,
      `ip`, and `userAgent` (never the token value).
3. **Logout integration (#1775):** `AuthService.logout` must delete the user's
   refresh token rows (`refresh_tokens WHERE user_id = :id`, or the specific
   family if a refresh token is supplied) in addition to blacklisting the
   presented access token, so a logged-out user cannot refresh.
4. **Cleanup:** expired/revoked rows older than the refresh retention window
   may be deleted by a periodic job or on-demand; correctness never depends on
   cleanup because `expiresAt` and `revokedAt` are checked on every refresh.

### Tests

Add unit tests in `backend/src/auth/auth.service.spec.ts` and an e2e case in
`backend/test/auth.e2e-spec.ts`:

- login stores a refresh row with hashed token, device IP/user-agent, and expiry;
- refresh returns a new pair, marks the old row revoked, links
  `replacedByJti`, and keeps the same `familyId`;
- expired JWT and expired DB row return `401` with the expired code/message;
- unknown token and revoked token return `401` with clear messages;
- replaying an already-rotated token revokes the whole family, emits the
  `isSuspicious` audit event, and returns `401`;
- two concurrent refreshes of the same token allow at most one rotation;
- access and refresh payloads contain the same core claims and differ in
  `type`.

### Acceptance criteria mapping

- [x] Refresh endpoint exists at `POST /api/v1/auth/refresh` (and `/auth/refresh`).
- [x] Rotation is supported; the old refresh token is invalidated after use.
- [x] Expired refresh tokens return `401` with a clear expiration message.
- [x] Invalid, revoked, and reused refresh tokens return `401` with clear messages.
- [x] Refresh tokens are stored in PostgreSQL with a user association.
- [x] Device info (user agent, IP) is stored with each refresh token for audit.
- [x] Concurrent/reused refresh detection triggers a security alert and family revocation.
- [x] Refresh JWTs contain the same core claims as access JWTs.

---

## 2. Suspicious login detection hooks (#1782)

### Current state

`AuthService.login` currently:

- enforces a Redis attempt cap (`auth:login-attempts:<wallet>`, 10 attempts per
  15 minutes) before consuming the nonce;
- consumes the nonce on every attempt;
- records `auth.login.success` and `auth.login.failure` audit events with
  `{ ip, reason }`.

The new detection layer hooks into these points without changing the login
response shape or leaking whether a wallet exists.

### Service and hook points

Create `backend/src/auth/suspicious-login.service.ts` with a small, injectable
`SuspiciousLoginService` (registered in `AuthModule`, depends on `RedisService`
and `AuditService`). Optional dependencies (`GeoIpService`, `AlertService`) are
interface-backed so tests and deployments can disable them.

Hook points in `AuthService.login`:

1. **Before consuming the nonce / verifying the signature**
   - Check `auth:lockdown:<wallet>`; if present, record
     `auth.login.locked` and reject with `429` (`TooManyRequests`) or `423`
     (`Locked`) containing `code: "account_locked"` and `retryAfterSeconds`.
   - Resolve client IP from the request (existing `request.ip`, respecting
     `TRUST_PROXY` when configured).
2. **On failure** (missing/expired/mismatched nonce, invalid signature, or any
   other authentication failure):
   - increment failed-attempt counters (see Redis keys below);
   - record a suspicious audit event when a threshold is reached;
   - trigger alerts and, if enabled, temporary lockdown.
3. **On success**:
   - check the new-IP, impossible-travel, and abnormal-time rules;
   - record suspicious findings if any;
   - update known-IP and last-login location state **after** evaluation;
   - clear the wallet failed-attempt counter on a clean successful login.

### Configuration

Read from environment with defaults (validate numeric bounds at startup, similar
to `backend/src/config/environment.ts`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `MAX_FAILED_ATTEMPTS` | `5` | Failed attempts per wallet within the window before suspicious |
| `TIME_WINDOW_MINUTES` | `15` | Sliding/fixed window for failed-attempt counters |
| `KNOWN_IP_WINDOW_DAYS` | `30` | An IP is "known" only if seen in this many days |
| `SUSPICIOUS_GEO_DISTANCE_KM` | `500` | Distance threshold for rapid location change |
| `SUSPICIOUS_GEO_WINDOW_MINUTES` | `30` | Time window for impossible-travel check |
| `ABNORMAL_LOGIN_START_HOUR_UTC` | `0` | Start of suspicious login hour range (inclusive) |
| `ABNORMAL_LOGIN_END_HOUR_UTC` | `5` | End of suspicious login hour range (exclusive) |
| `ABNORMAL_LOGIN_TIME_ENABLED` | `true` | Toggle abnormal-time detection |
| `LOCKDOWN_ENABLED` | `false` | Opt-in temporary account lockdown (avoids wallet-griefing DoS) |
| `LOCKDOWN_MINUTES` | `30` | Lockdown TTL when enabled |
| `SUSPICIOUS_ALERT_WEBHOOK_URL` | unset | Optional webhook for admin alerts |
| `SUSPICIOUS_ALERT_EMAIL` | unset | Optional admin alert email address |
| `SUSPICIOUS_ALERT_COOLDOWN_MINUTES` | `10` | Per-wallet/reason alert deduplication window |
| `GEO_IP_ENDPOINT` | unset | Optional IP geolocation provider endpoint |

`MAX_FAILED_ATTEMPTS` and `TIME_WINDOW_MINUTES` are the explicitly required
names; the rest extend them for the remaining criteria.

### Redis keys and counters

| Key | Type | TTL | Use |
| --- | --- | --- | --- |
| `auth:failed:<wallet>` | integer counter | `TIME_WINDOW_MINUTES` (set on first increment) | Failed attempts per wallet; threshold = `MAX_FAILED_ATTEMPTS` |
| `auth:failed-ip:<ip>` | integer counter | `TIME_WINDOW_MINUTES` | Failed attempts per source IP for correlation/reason metadata |
| `auth:known-ip:<wallet>:<ip>` | `"1"` | `KNOWN_IP_WINDOW_DAYS` (rolling, refreshed on successful login) | New-IP detection ("not seen in last 30 days") |
| `auth:last-login:<wallet>` | JSON `{ ip, lat, lon, ts }` | `KNOWN_IP_WINDOW_DAYS` | Impossible-travel comparison baseline |
| `auth:lockdown:<wallet>` | `"1"` | `LOCKDOWN_MINUTES` | Temporary account lockdown |
| `auth:alert-cooldown:<wallet>:<reason>` | `"1"` | `SUSPICIOUS_ALERT_COOLDOWN_MINUTES` | Avoid duplicate admin alerts |

Use `RedisService.incr` followed by `expire` only when the counter is first
created, so the window starts at the first failure. Counters expire
automatically; no manual cleanup is required.

### Detection rules

A login attempt produces a list of `reasons: string[]`; any non-empty list makes
the event suspicious (`isSuspicious: true`).

1. **Repeated failures:** wallet counter >= `MAX_FAILED_ATTEMPTS` within
   `TIME_WINDOW_MINUTES` (`reason: "too_many_failed_attempts"`). IP counter
   crossing the same threshold contributes
   `"too_many_failed_attempts_from_ip"`.
2. **New IP address:** on a successful login, if the wallet has prior login
   history (`user.lastLoginAt` is set, or a previously seen IP key exists) and
   `auth:known-ip:<wallet>:<ip>` is missing, add `"new_ip_address"`.
3. **Rapid geographic distance change (optional geolocation):** if
   `GeoIpService` resolves coordinates for the current IP and
   `auth:last-login:<wallet>` has coordinates from a previous login within
   `SUSPICIOUS_GEO_WINDOW_MINUTES`, compute the Haversine distance. If it
   exceeds `SUSPICIOUS_GEO_DISTANCE_KM`, add `"impossible_travel"` and include
   both IPs, coordinates, distance, and elapsed minutes in metadata. If
   geolocation is unconfigured or the lookup fails, skip this rule without
   failing the login.
4. **Abnormal login time:** when enabled, a successful login whose UTC hour (or
   the user's stored `timezone` hour when available) falls in
   `[ABNORMAL_LOGIN_START_HOUR_UTC, ABNORMAL_LOGIN_END_HOUR_UTC)` adds
   `"abnormal_login_time"`.

Signals from #1782 are also reused by #1774 refresh-token reuse and any other
auth-security event via `SuspiciousLoginService.report(event)`.

### Audit logging

Every suspicious event calls `AuditService.record` with:

```json
{
  "action": "auth.login.suspicious",
  "actorId": "<user id when known>",
  "targetId": "<wallet address>",
  "metadata": {
    "isSuspicious": true,
    "reasons": ["new_ip_address"],
    "ip": "203.0.113.10",
    "userAgent": "...",
    "failedAttempts": 5,
    "riskScore": 40
  }
}
```

`AuditLog.createdAt` provides the timestamp; `AuditService` already stores
`metadata` as JSONB. Successful and ordinary failed logins keep their existing
`auth.login.success` / `auth.login.failure` actions; if a suspicious rule fires
on a successful login, emit `auth.login.suspicious` in addition (or merge the
flags into the success metadata while preserving `isSuspicious: true`). For
dashboard filtering, query `audit_logs` where
`metadata->>'isSuspicious' = 'true'`; add an expression index on that path if
volume warrants it.

### Alerts and lockdown

- **Admin alert:** `AlertService` (new `backend/src/auth/alert.service.ts` or
  `notifications` helper) sends a best-effort alert when `isSuspicious` becomes
  true and the cooldown key is absent:
  - webhook: `POST SUSPICIOUS_ALERT_WEBHOOK_URL` with JSON event payload
    (`type: "suspicious_login"`, `reasons`, `wallet`, `ip`, `timestamp`);
  - email: enqueue/send to `SUSPICIOUS_ALERT_EMAIL` using the configured mail
    transport (a logging/no-op transport is acceptable when unset).
  - Alert delivery failures are logged and never fail the login response.
- **Temporary lockdown (optional):** when `LOCKDOWN_ENABLED=true` and the
  failed-attempt threshold is reached, set `auth:lockdown:<wallet>` with TTL
  `LOCKDOWN_MINUTES * 60` (default 30 minutes) and record
  `auth.login.locked`/`isSuspicious: true`. `/auth/login` checks this key first
  and returns a clear `429`/`423` response with retry information; the nonce is
  not consumed for a locked wallet.

### Suspicious activity dashboard API

Add an admin-only endpoint, e.g.
`GET /api/v1/admin/security/suspicious-logins` (controller in
`backend/src/admin-dashboard/` or a dedicated `security` module, registered in
`AppModule`):

- Guards: `@UseGuards(JwtAuthGuard, RolesGuard)` and `@Roles('admin')`.
- Query parameters: `page` (default 1), `limit` (default 20, max 100),
  `wallet`, `ip`, `reason`, `from`, `to` (ISO timestamps).
- Response: paginated list of audit entries with `isSuspicious: true`, exposed
  fields `{ id, action, actorId, targetId, metadata, createdAt }`, and
  pagination metadata `{ page, limit, total, totalPages }`.
- Backed by an `AuditService.searchSuspicious(filters)` method querying
  `audit_logs` with JSONB predicates on `metadata` (`isSuspicious`, `ip`,
  `reasons`). Audit records are never returned to non-admin users.

### Tests

- Unit tests for `SuspiciousLoginService`: failed counter increments/expiry,
  threshold trigger, new-IP detection after known-IP key expires, Haversine
  distance and impossible-travel reason, abnormal-time window boundaries,
  lockdown enable/disable, alert cooldown and webhook payload.
- `AuthService` tests: suspicious login writes `isSuspicious: true` audit
  metadata with IP/timestamp; ordinary login does not; locked wallet is denied
  without consuming nonce; alert provider failure does not fail login.
- Admin dashboard controller tests: non-admin gets `403`, admin receives
  filtered paginated results.

### Acceptance criteria mapping

- [x] Suspicious events are logged with `isSuspicious: true` in the audit log.
- [x] Thresholds are configurable via `MAX_FAILED_ATTEMPTS` (default 5) and `TIME_WINDOW_MINUTES` (default 15).
- [x] New-IP detection flags IPs not seen in the last 30 days.
- [x] Optional temporary account lockdown is supported after the threshold (30 minutes default).
- [x] Admin alert is sent via configurable webhook or email.
- [x] Redis counters for failed attempts expire automatically.
- [x] Suspicious activity dashboard API is available to admins.

---

## 3. Timeout and dispute errors (500–503) (#1871)

### Current state

`ContractError` in `contract/src/lib.rs` currently defines:

- `InvalidSplit = 500`
- `DisputeAlreadyOpen = 501`
- `DisputeNotOpen = 502`
- `DisputeWindowNotPassed = 702`

and `auto_refund` returns `InvalidSessionState` when the dispute window has not
elapsed. The required 500–503 range changes and new error semantics are needed.

### Required error codes

| Code | Variant | Meaning | Raised by |
| --- | --- | --- | --- |
| `500` | `DisputeWindowNotElapsed` | Cannot auto-refund yet because the dispute window has not elapsed | `auto_refund` |
| `501` | `DisputeAlreadyOpen` | A dispute already exists for the session | `open_dispute` |
| `502` | `DisputeNotOpen` | There is no open dispute to resolve | `resolve_dispute` |
| `503` | `ResolutionNotAllowed` | The session is not eligible for resolution (e.g. already finalized) | `resolve_dispute` / settlement guards |

### Collision handling

`InvalidSplit` previously occupied `500`. Move it to `504` and update all
callers/tests:

```rust
/// Split validation errors (codes 504)
InvalidSplit = 504,
```

`DisputeWindowNotPassed = 702` is superseded by
`DisputeWindowNotElapsed = 500`. Retain `DisputeWindowNotPassed = 702` only as
a deprecated, never-returned alias if ABI compatibility is required; otherwise
remove it and document the replacement in `contract/README.md`. All new code
must return `500`, not `702` or `InvalidSessionState`.

### Deterministic state-to-error mapping

`contract/src/lib.rs` methods must map state explicitly:

- **`auto_refund(session_id)`**
  - `SessionStatus::Completed` and
    `ledger - completion_ledger <= DISPUTE_WINDOW` →
    `Err(ContractError::DisputeWindowNotElapsed)` (`500`).
  - `SessionStatus::Locked | Disputed | Approved | Refunded | Resolved` →
    `Err(ContractError::ResolutionNotAllowed)` (`503`) (session is not eligible
    for timeout refund; keep `InvalidSessionState` only where a state guard is
    not about resolution, if tests require it — the timeout case above must be
    `500`).
- **`open_dispute(session_id, caller, reason)`**
  - caller not buyer/seller → `Unauthorized` (`200`).
  - `SessionStatus::Disputed` → `DisputeAlreadyOpen` (`501`).
  - `Locked | Completed` → allowed.
  - `Approved | Refunded | Resolved` (or otherwise ineligible) →
    `ResolutionNotAllowed` (`503`).
- **`resolve_dispute(session_id, caller, buyer_share, seller_share)`**
  - caller not admin → `NotAdmin` (`201`).
  - `SessionStatus::Disputed` → validate split; invalid/negative/non-conserving
    split → `InvalidSplit` (`504`); otherwise resolve.
  - `Locked | Completed` (dispute never opened) → `DisputeNotOpen` (`502`).
  - `Approved | Refunded | Resolved` (already finalized) →
    `ResolutionNotAllowed` (`503`).
- Any settlement guard that rejects a finalized/refunded/resolved session's
  resolution/settlement path returns `ResolutionNotAllowed` (`503`), while the
  normal "no dispute exists" case stays `DisputeNotOpen` (`502`).

Update `contract/tests/lifecycle.rs` (the early-refund assertions currently
expect `InvalidSessionState`), the invalid-split expectations
(`InvalidSplit` remains the same variant name now at `504`), and add explicit
tests asserting each new code (500, 501, 502, 503) from the entry points above.
Document the code table in `contract/README.md` so off-chain clients can decode
the numeric codes.

### Acceptance criteria mapping

- [x] `DisputeWindowNotElapsed = 500` — cannot auto-refund yet.
- [x] `DisputeAlreadyOpen = 501` — a dispute already exists for the session.
- [x] `DisputeNotOpen = 502` — there is no open dispute to resolve.
- [x] `ResolutionNotAllowed = 503` — the session is not eligible for resolution.

---

## 4. Support any Soroban-compliant token per session (#1875)

### Current state

`contract/src/lib.rs` already stores `token: Address` on `Session` and accepts
`token_address` in `lock_funds`, and `payout` uses `token::Client.transfer` for
payouts. Remaining gaps:

- `lock_funds` pulls funds with `transfer` directly from the buyer rather than
  using the token allowance flow (`transfer_from`);
- there is no explicit guard/error preventing a session's token from being
  mixed with another token;
- platform fees are always deducted from the session token; the admin cannot
  configure fees in the native asset or a stablecoin.

### Token-agnostic escrow funding

Any Soroban-compliant SEP-41 token (Stellar Asset Contract for native XLM, a
stablecoin SAC/contract, or a custom Soroban token) must work with the same
code path.

- **`lock_funds(env, session_id, buyer, seller, amount, token_address)`**
  1. Keep all existing checks: initialized, `amount > 0`, no duplicate session
     id.
  2. `buyer.require_auth()`.
  3. Pull funds via the token contract's allowance flow:
     ```rust
     token::Client::new(&env, &token_address).transfer_from(
         &env.current_contract_address(), // spender = escrow contract
         &buyer,                          // from
         &env.current_contract_address(), // to = escrow contract
         &amount,
     );
     ```
     The buyer must first call `token.approve(buyer, escrow_contract, amount,
     expiration_ledger)` on the token contract; the frontend/wallet flow must
     perform this approval before `lock_funds` (document this in
     `contract/README.md` and add a helper example).
  4. Store `token: token_address` on `Session` and emit it in `FundsLocked`
     (already present).
  5. Never assume 7 decimals; all amounts are in the token's base units. Add a
     test using a non-7-decimal mock token.
- **`approve_session(session_id, caller)`**
  - Continue to pay the seller and treasury from escrow using
    `token::Client::new(&env, &s.token).transfer(&env.current_contract_address(), &recipient, &amount)`.
  - Both seller payout and fee transfer use `s.token`; no caller-supplied token
    address is accepted for settlement.
- **Refund/dispute/cancel/auto-refund paths** also use `s.token` exclusively, so
  funds always return in the exact token that was locked.

### One token per session (mixed-token rejection)

- `Session.token` is the single source of truth for a session's asset.
- `contract/src/lib.rs` adds a helper:
  ```rust
  fn ensure_same_token(session: &Session, token: &Address) -> Result<(), ContractError>
  ```
  that returns a dedicated error (e.g.
  `ContractError::MixedTokenNotAllowed = 505`) when a supplied token differs
  from `session.token`. Use it on any future entry point that accepts a token
  address or token-specific operation.
- No entry point may overwrite `Session.token`; all settlement helpers derive
  the token from storage. Tests assert that a session locked with token A
  cannot be settled, refunded, or resolved using token B, and that the stored
  `Session.token` remains token A throughout its lifecycle.

### Configurable fee asset (native or stablecoin)

Add an admin-configurable fee asset so fees can be denominated in the native
asset or a stablecoin, independent of the escrowed token:

- **Storage:** add `DataKey::FeeAsset` storing an enum/address:
  - `FeeAsset::SessionToken` (default; preserves current behavior),
  - `FeeAsset::Native` (native XLM Stellar Asset Contract), or
  - `FeeAsset::Stablecoin(Address)` (an admin-approved stablecoin token).
- **Functions:**
  - `set_fee_asset(env, caller, asset: FeeAsset) -> Result<(), ContractError>` —
    `require_admin`; validate stablecoin address is non-zero/valid; store and
    emit `FeeAssetUpdated { old_asset, new_asset, updated_by }`.
  - `get_fee_asset(env) -> FeeAsset` — returns the configured asset.
- **Settlement:**
  - If the configured fee asset resolves to `s.token` (including the default
    `SessionToken`), compute `fee_for(amount)` and pay the fee from escrow to
    treasury in `s.token` exactly as today.
  - If the configured fee asset differs (native or another stablecoin), compute
    the fee rate in basis points on the session amount and collect the fee in
    the configured fee asset:
    - use the price-oracle interface from #1874 when conversion between the
      session token and fee asset is required; if no oracle/quote is available,
      return `ResolutionNotAllowed` (`503`) or a dedicated
      `FeeAssetUnavailable` error rather than silently charging the wrong
      asset;
    - collect the fee amount from the buyer in the fee asset via
      `transfer_from` (buyer approves the escrow contract for the fee asset at
      settlement) and transfer it from the contract to `treasury`;
    - the seller receives `amount - fee_value` in the session token, ensuring
      escrow conservation and no payout in the wrong asset.
  - All fee paths are bounded by the existing `set_platform_fee` cap (`<= 1000`
    bps) and `fee_for` overflow checks.

### Tests

Add integration tests in `contract/tests/` (or unit tests in
`contract/src/test.rs`):

- Deploy two distinct Soroban asset contracts (and a custom token with
  different decimals); mint to buyer; approve the escrow contract; call
  `lock_funds` with `token_address`; assert `transfer_from` moves funds into the
  contract and `Session.token` records the token.
- Missing/insufficient allowance makes `lock_funds` fail without creating a
  session or moving funds.
- `approve_session`, `refund_session`, dispute resolution, and auto-refund pay
  out in the recorded session token via `transfer`.
- Mixed-token attempts are rejected with `MixedTokenNotAllowed` and never touch
  the wrong token's balance.
- Admin `set_fee_asset` succeeds for native and stablecoin assets; non-admin
  gets `NotAdmin`; `FeeAssetUpdated` is emitted; default `SessionToken` behavior
  is unchanged; fee-asset payout uses the configured asset and conserves total
  value.

### Acceptance criteria mapping

- [x] `lock_funds` accepts a `token_address: Address` parameter.
- [x] Escrow funding pulls funds via the token contract's `transfer_from`.
- [x] `approve_session` (and other settlement paths) pays out via the token's `transfer`.
- [x] Each session records which token it uses (`Session.token`).
- [x] Mixed-token sessions are not allowed (single token per session, guarded).
- [x] The admin can set the fee in the native asset or a stablecoin.

---

## Implementation order and cross-issue notes

1. **Contract errors (#1871)** first: it is small, self-contained, and updates
   the error enum/tests that the multi-token work (#1875) depends on for shared
   error codes.
2. **Multi-token support (#1875)** next: `transfer_from` funding, single-token
   guards, and fee-asset configuration.
3. **Refresh token persistence and rotation (#1774)** in the backend; reuse the
   audit pattern and coordinate logout deletion with #1775 and suspicious-event
   reporting with #1782.
4. **Suspicious login detection (#1782)** last so the refresh reuse event from
   #1774 can call the same `SuspiciousLoginService`/`AlertService` hooks.

All auth features must continue to use `AuditService` for persisted audit
trails, `RedisService` for ephemeral counters/blacklists, and the existing
response/error envelope conventions.
