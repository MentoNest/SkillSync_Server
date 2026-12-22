# Authentication Security Suite

This document specifies the implementation plan and contracts for four related
authentication/authorization features in SkillSync Server:

| Issue | Feature | Scope |
| --- | --- | --- |
| #1775 | Logout and token invalidation | Access-token blacklist, refresh-token revocation, token versioning |
| #1776 | Role-based access control (RBAC) | `roles` / `user_roles` tables, `@Roles()` decorator, `RolesGuard`, role management API |
| #1781 | Wallet address normalization utility | `normalizeWalletAddress()` in `src/common/utils/wallet.utils.ts` |
| #1783 | Revoke all sessions endpoint | `POST /auth/revoke-all`, admin override, rate limiting, audit logging |

The features share the same token model: every access token carries a `jti`,
a `tv` (token version) claim, and the user's roles. A token is valid only when:

1. its signature and `exp` are valid;
2. its `jti` is not present in the Redis blacklist; and
3. its `tv` claim matches the current `tokenVersion` stored on the user record.

---

## 1. Logout and token invalidation (#1775)

### Endpoints

#### `POST /auth/logout`

- **Auth:** `JwtAuthGuard` (requires a valid `Authorization: Bearer <accessToken>`).
- **Request body:** none.
- **Success:** `204 No Content`.
- **Errors:** `401` when the token is missing, expired, malformed, or is a
  refresh token.

#### `POST /auth/logout-all` (optional companion to #1783)

- **Auth:** `JwtAuthGuard`.
- **Behavior:** revokes every active session for the authenticated user by
  deleting all refresh tokens and incrementing `users.tokenVersion`.
- **Success:** `200 OK` with `{ "revokedSessions": number }`.

### Logout flow

1. Extract `sub` (user id), `jti`, `exp`, and `iat` from the verified access
   token.
2. Add the access token to the Redis blacklist under
   `auth:blacklist:<jti>` with a TTL of `max(1, exp - now)` seconds, matching
   the token's remaining natural lifetime. The value can be `"1"`; the TTL
   guarantees automatic cleanup after expiry.
3. Delete the user's refresh token records from the database. The refresh
   token payload includes its own `jti`; store refresh tokens (or their `jti`)
   in a `refresh_tokens` table so the exact token presented at login can be
   removed. If a refresh token is provided in the logout body, delete that
   record; otherwise delete all refresh tokens belonging to the user.
4. Record an audit entry with action `auth.logout`, actor id, timestamp, and
   the request IP. Also include the IP in the logout response audit metadata.
5. Return `204 No Content`. The endpoint is idempotent from the client's point
   of view: a blacklisted token is rejected by the guard before the handler
   runs.

### JWT guard enforcement

`JwtAuthGuard` / `JwtStrategy` must enforce invalidation in this order:

1. Extract the bearer token from `Authorization`.
2. Decode the payload without trusting it and read `jti`. If `jti` exists,
   check `TokenBlacklistService.isRevoked(jti)` **before** performing full
   token validation. A hit immediately throws `AppUnauthorizedException` with
   `ErrorCode.TokenRevoked` (`401`).
3. Verify signature, algorithm, expiry, and token type (`access`).
4. Compare `payload.tv` with the persisted `users.tokenVersion` (default `0`).
   A mismatch throws `401 TokenRevoked`. This invalidates all tokens for a user
   without needing to blacklist each `jti`.
5. Attach the authenticated user (including roles) to the request.

Because the blacklist is checked first, a logged-out or revoked token is
rejected with `401` even if the rest of validation is skipped; blacklist
entries expire naturally with the token.

### Token versioning

- Add `tokenVersion` (integer, default `0`, non-null) to the `users` table.
- Include `tv: user.tokenVersion` in both access and refresh JWTs.
- Incrementing `tokenVersion` invalidates every outstanding access and refresh
  token for that user, which is required for account-compromise scenarios and
  for #1783.

### Redis keys

| Key | Purpose | TTL |
| --- | --- | --- |
| `auth:blacklist:<jti>` | Revoked access token marker | Remaining token lifetime (`exp - now`, minimum 1s) |

### Audit events

- `auth.logout` — actor: user id, metadata: `{ ip }`, timestamp.
- `auth.logout.all` (optional) — actor: user id, metadata: `{ ip, revokedSessions }`.

### Acceptance criteria mapping

- [x] Authenticated `POST /auth/logout` works with a Bearer token.
- [x] Access token is written to the Redis blacklist with TTL matching its expiry.
- [x] Associated refresh token(s) are deleted from the database.
- [x] Blacklisted access tokens are rejected with `401` by `JwtAuthGuard`.
- [x] The Redis blacklist is consulted before full token validation in the guard.
- [x] Optional `logoutAll` invalidates all user sessions via token version increment.
- [x] Logout event is recorded in the audit log with timestamp and IP.
- [x] Logged-out users are immediately denied access to protected endpoints.

---

## 2. Role-based access control (RBAC) (#1776)

### Roles and persistence

Predefined roles: `admin`, `mentor`, and `mentee`. Additional roles can be
created dynamically through the roles API.

#### `roles` table

| Column | Type | Constraints |
| --- | --- | --- |
| `id` | uuid | primary key, default generated |
| `name` | varchar(50) | unique, not null |
| `description` | text | nullable |
| `created_at` | timestamptz | default `now()` |

#### `user_roles` junction table

| Column | Type | Constraints |
| --- | --- | --- |
| `user_id` | uuid | FK → `users.id` on delete cascade |
| `role_id` | uuid | FK → `roles.id` on delete cascade |
| `assigned_at` | timestamptz | default `now()` |
| — | — | composite primary key `(user_id, role_id)` |

A user can hold multiple roles through this many-to-many relationship.

### Default role assignment

New users receive the `mentee` role by default at creation time (inside the
same transaction that creates the user). The seed migration inserts the three
predefined roles idempotently (`ON CONFLICT (name) DO NOTHING`).

### `@Roles()` decorator and `RolesGuard`

- `@Roles('admin', 'mentor')` sets metadata (`ROLES_KEY`) on controllers or
  route handlers.
- `RolesGuard` reads metadata with `Reflector.getAllAndOverride`, and:
  - allows the request when no roles are required;
  - compares the authenticated user's role names against the required list;
  - throws `AppForbiddenException` (`403`, message
    `"Insufficient role for this resource"`) when the user lacks a required
    role;
  - requires `JwtAuthGuard` to run first so `request.user.roles` is populated.
- Combine guards as `@UseGuards(JwtAuthGuard, RolesGuard)` on protected routes.

### Role hierarchy

`admin` inherits all permissions. The guard checks direct role matches first,
then expands the user's roles through a hierarchy map
(`admin → mentor → mentee`) so an `admin` satisfies `@Roles('mentor')` and
`@Roles('mentee')` requirements. The hierarchy is defined in one place (e.g.
`src/auth/rbac/role-hierarchy.ts`) and used by `RolesGuard`.

### Role management API (admin only)

- `GET /admin/roles` — list roles.
- `POST /admin/roles` — create a dynamic role (`name`, `description`).
- `POST /admin/users/:userId/roles` — assign a role; body `{ "role": "mentor" }`.
- `DELETE /admin/users/:userId/roles/:roleName` — revoke a role.

All routes require `@UseGuards(JwtAuthGuard, RolesGuard)` and `@Roles('admin')`.
Every assignment or revocation increments the target user's `tokenVersion`
so existing tokens cannot retain stale role claims. Audit events:
`rbac.role.assigned`, `rbac.role.revoked`.

### Migration

Create `1730000000000-CreateRolesAndUserRoles.ts` (or the next timestamp in
sequence) that:

1. creates `roles` and `user_roles` with indexes on `user_roles(user_id)` and
   `user_roles(role_id)`;
2. seeds `admin`, `mentor`, `mentee`;
3. adds `tokenVersion` to `users` (default `0`, not null);
4. backfills existing users with the `mentee` role.

### Acceptance criteria mapping

- [x] `roles` table stores `id`, `name`, `description`, `createdAt`.
- [x] User–role many-to-many relationship via `user_roles`.
- [x] Guard compares user roles with required roles.
- [x] `@Roles('admin', 'mentor')` decorator available for controllers and methods.
- [x] Unauthorized role access returns `403 Forbidden` with a clear message.
- [x] New users receive the `mentee` role by default.
- [x] Admins can assign/revoke roles via API.
- [x] Role changes increment the affected user's token version.

---

## 3. Wallet address normalization utility (#1781)

### Location and API

Create `src/common/utils/wallet.utils.ts` exporting:

```ts
export function normalizeWalletAddress(address: string): string;
```

### Behavior

1. Reject non-string or empty/whitespace-only input with
   `BadRequestException('Wallet address is required')`.
2. `trim()` leading and trailing whitespace.
3. Validate the trimmed value with the Stellar SDK:
   `StrKey.isValidEd25519PublicKey(trimmed)`. If invalid, throw
   `BadRequestException('Invalid Stellar wallet address')`.
4. Return the canonical form in lowercase: `trimmed.toLowerCase()`. Stellar
   StrKey base32 values are validated case-sensitively by the SDK, but
   SkillSync standardizes storage and comparison to lowercase so addresses
   compare case-insensitively.
5. Provide a companion `walletAddressesEqual(a: string, b: string): boolean`
   that normalizes both inputs and compares them.
6. Normalization is a trim, a constant-time StrKey validation, and a
   lowercase conversion, so it runs well under the 1 ms per-address budget.

### Usage

Use the utility at every wallet boundary:

- **Nonce generation** (`AuthService.createNonce`, `nonceKey`): normalize
  before building the Redis key `auth:nonce:<normalizedWallet>`.
- **Login** (`AuthService.login`, nonce consumption, user lookup):
  normalize before reading/deleting the nonce and before querying users.
- **User creation**: store only the normalized address and enforce a unique
  index on the normalized column.
- **Database queries**: all lookups by wallet address pass through
  `normalizeWalletAddress` or `walletAddressesEqual`; never compare raw input
  directly.

A migration should normalize any existing stored wallet addresses to lowercase
before the unique constraint is relied upon.

### Unit tests

Add `src/common/utils/wallet.utils.spec.ts` covering:

- leading/trailing spaces around a valid address are removed;
- mixed-case valid address is returned lowercase;
- already-normalized address is unchanged (idempotent);
- empty string, whitespace-only, and `undefined`/`null`-like inputs throw
  `BadRequestException`;
- malformed strings, wrong-length strings, and valid StrKey values for other
  key types (e.g. secret keys) are rejected;
- `walletAddressesEqual` returns true for differently-cased/spaced variants of
  the same address;
- repeated calls stay under 1 ms per address (sanity performance assertion).

### Acceptance criteria mapping

- [x] `normalizeWalletAddress(address: string): string` implemented.
- [x] Comparison is case-safe through canonical lowercase output.
- [x] Invalid addresses throw `BadRequestException` with a clear message.
- [x] Utility lives in `src/common/utils/wallet.utils.ts`.
- [x] Used by nonce generation, login, user creation, and database queries.
- [x] Unit tests cover whitespace, mixed case, and invalid formats.
- [x] Performance under 1 ms per address.

---

## 4. Revoke all sessions endpoint (#1783)

### Endpoints

#### `POST /auth/revoke-all`

- **Auth:** `JwtAuthGuard` (a user revokes their own sessions).
- **Rate limit:** 3 requests per hour per user (Redis counter keyed by user id
  with a 1-hour TTL; return `429 Too Many Requests` when exceeded).
- **Behavior:**
  1. Delete all refresh token rows for the authenticated user
     (`refresh_tokens WHERE user_id = :id`) and count them.
  2. Increment `users.tokenVersion` for the user, thereby invalidating all
     existing access tokens because their `tv` claim no longer matches.
  3. Optionally blacklist the current access token's `jti` for its remaining
     lifetime so the response is effective immediately even for guard paths
     that check the blacklist first.
  4. Record audit event `sessions_revoked` with actor id, target id, metadata
     `{ ip, revokedRefreshTokens }`, timestamp.
  5. Enqueue an email notification placeholder (no-op/logging implementation
     until the email provider is wired up).
- **Success:** `200 OK`:

```json
{ "revokedSessions": 4 }
```

where `revokedSessions` is the number of refresh token records deleted.

#### `POST /admin/users/:userId/revoke-all`

- **Auth:** `JwtAuthGuard` + `RolesGuard` + `@Roles('admin')`.
- **Behavior:** same revocation logic executed by an admin against the target
  user; audit event `sessions_revoked` records both the admin actor and the
  target user id.
- **Success:** `200 OK` with `{ "revokedSessions": number }`; `404` when the
  target user does not exist.

### Rate limiting

Use the existing throttler/Redis infrastructure (or a dedicated Redis counter
`auth:revoke-all:<userId>` with `INCR` + `EXPIRE 3600`) so each user can call
`POST /auth/revoke-all` at most 3 times per hour. The admin endpoint is not
subject to the per-end-user limit.

### Token version propagation

`JwtAuthGuard` compares the `tv` claim against the current user
`tokenVersion` on every authenticated request. After a successful revoke-all,
every previously issued access token fails that comparison with `401`, and
every previously issued refresh token is rejected because its database record
has been deleted (refresh flow also verifies `tv`).

### Email notification placeholder

Introduce a `NotificationsService.sendSessionsRevokedEmail(user)` stub that
logs the intended message in development and is marked with a `TODO` for the
real provider integration. The endpoint must not fail if the placeholder
throws; errors are logged.

### Acceptance criteria mapping

- [x] All refresh tokens for the user are deleted from the database.
- [x] The user's token version is incremented, invalidating all existing JWTs.
- [x] Endpoint requires authentication; users revoke their own sessions.
- [x] Separate admin endpoint allows an admin to revoke any user's sessions.
- [x] Action logged in the audit log with `eventType: 'sessions_revoked'`.
- [x] Response includes the count of revoked sessions.
- [x] Rate limited to 3 requests per hour per user.
- [x] Optional email notification placeholder provided for future integration.

---

## Shared changes summary

| Area | Files / artifacts |
| --- | --- |
| Migrations | add `users.tokenVersion`, `roles`, `user_roles`, `refresh_tokens`; seed roles; backfill default role and normalized wallets |
| Auth guards | update `JwtAuthGuard`/`JwtStrategy` to check Redis blacklist before validation and enforce token version; keep `RolesGuard` |
| Auth endpoints | `POST /auth/logout`, `POST /auth/logout-all`, `POST /auth/revoke-all`, admin revoke-all |
| Utilities | `src/common/utils/wallet.utils.ts` and tests |
| Audit | `auth.logout`, `sessions_revoked`, `rbac.role.assigned`, `rbac.role.revoked` |
| Redis keys | `auth:blacklist:<jti>`, `auth:revoke-all:<userId>`, existing nonce keys using normalized wallets |

## Testing strategy

- **Unit tests:** wallet utility edge cases and performance; `JwtAuthGuard`
  blacklist-first rejection; `RolesGuard` hierarchy and 403 messages; logout
  TTL calculation; revoke-all rate limit and count.
- **Integration/e2e tests:** login → access protected route → logout → same
  token gets `401`; refresh after logout fails; revoke-all invalidates access
  and refresh tokens on all devices; admin revokes another user's sessions;
  role assignment increments token version and takes effect only after
  re-authentication; wallet normalization applied consistently in nonce/login.
