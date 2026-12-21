# Backend foundation: PostgreSQL, Redis, nonce and JWT

This document specifies the implementation plan and runtime contracts for four
foundational backend issues in SkillSync Server. It is intentionally written
against the code that already exists in `backend/src`, so each section states
what is in place, what is missing, and what the acceptance criteria from the
issue require.

| Issue | Feature | Primary modules |
| --- | --- | --- |
| #1766 | PostgreSQL connection with TypeORM | `src/database`, `src/config`, `src/migrations` |
| #1767 | Redis caching and session support | `src/redis`, `src/health`, `src/sessions` |
| #1771 | Nonce generation endpoint for wallet login | `src/auth`, `src/redis` |
| #1773 | JWT access token issuance | `src/auth`, `src/config` |

The four features share one bootstrap sequence and one configuration surface:
the API must not start until PostgreSQL and Redis are reachable and validated,
every auth challenge and token is namespaced in Redis, and all tunables are
read from environment variables that are validated before Nest is created.

---

## 1. Bootstrap order

```
validateEnvironment()
  -> NestFactory.create(AppModule)
       -> DatabaseModule   (TypeORM connection + retries + migration check)
       -> RedisModule      (ioredis connection + retry strategy)
       -> AuthModule       (JwtModule registered from validated config)
  -> global prefix /api, URI versioning
  -> listen on PORT
```

Rules:

1. `validateEnvironment()` runs first and exits non-zero on invalid or weak
   configuration, so the process never listens with a half-valid setup.
2. `DatabaseModule` and `RedisModule` are both `@Global()`-consumable; nothing
   in `AuthModule`, `SessionsModule`, `HealthModule` or future queue modules
   creates its own raw client.
3. Startup fails fast when the database cannot be reached after the configured
   retries, or when migrations are enabled and a pending migration cannot be
   applied.
4. Readiness (`GET /api/v1/health/ready`) stays the source of truth for
   orchestrators: it reports database and Redis latency independently and
   returns `503` when either dependency is down.

---

## 2. PostgreSQL with TypeORM (#1766)

### 2.1 Current state

- `src/database/database.module.ts` registers `TypeOrmModule.forRootAsync` with
  `type: 'postgres'`, `DATABASE_URL`, `autoLoadEntities`, optional
  `synchronize`, and a migrations glob.
- `src/migrations/*.ts` already contains ten hand-written migrations.
- `src/config/environment.ts` validates `DATABASE_URL` (must be
  `postgres://` or `postgresql://`), `DB_SYNCHRONIZE` and `DB_MIGRATIONS_RUN`.
- `.env.example` documents `DATABASE_URL`, `DB_SYNCHRONIZE` and
  `DB_MIGRATIONS_RUN`.
- `docker-compose.yml` provides a local PostgreSQL service.

### 2.2 Gaps against the issue

| Acceptance criterion | Status | Work required |
| --- | --- | --- |
| PostgreSQL connected with retry logic (max 5) | Missing | Add explicit `retryAttempts`/`retryDelay` and startup assertion |
| Entities auto-loaded from `src/**/*.entity.ts` | Partial | `autoLoadEntities` covers `forFeature`; add a glob fallback for tooling |
| `.env` host/port/user/password/database | Partial | `DATABASE_URL` only; add discrete variables and compose a URL |
| Migration generate/run/revert commands | Missing | Add a TypeORM CLI data source and npm scripts |
| Verify connection before listening | Missing | Resolve `DataSource` in `main.ts` before `app.listen` |
| Pool configured and tested | Missing | Pool env vars + smoke test |
| SSL configurable per environment | Missing | `DB_SSL`, `DB_SSL_REJECT_UNAUTHORIZED` |
| Slow query logging in development | Missing | Logging driver + `DB_SLOW_QUERY_MS` |

### 2.3 Configuration contract

Prefer discrete variables for managed platforms and keep `DATABASE_URL` as an
override:

| Variable | Default | Notes |
| --- | --- | --- |
| `DATABASE_URL` | — | Wins over discrete variables when set |
| `DB_HOST` | `localhost` | |
| `DB_PORT` | `5432` | Validated 1-65535 |
| `DB_USERNAME` | `skillsync` | |
| `DB_PASSWORD` | — | Required unless `DATABASE_URL` is set |
| `DB_NAME` | `skillsync` | |
| `DB_SSL` | `false` | `true` adds `ssl: {}` |
| `DB_SSL_REJECT_UNAUTHORIZED` | `true` | Never disable in production |
| `DB_POOL_SIZE` | `10` | Validated 1-50 |
| `DB_CONNECT_TIMEOUT_MS` | `10000` | |
| `DB_RETRY_ATTEMPTS` | `5` | Cap at 5 on startup |
| `DB_RETRY_DELAY_MS` | `3000` | Linear or exponential backoff |
| `DB_SLOW_QUERY_MS` | `200` | Development logging only |
| `DB_SYNCHRONIZE` | `false` | Forbidden in production |
| `DB_MIGRATIONS_RUN` | `false` | `true` in deployed environments |
| `DB_LOGGING` | `false` | Overrides slow-query logging |

`validateEnvironment()` must reject:

- `DB_SYNCHRONIZE=true` when `NODE_ENV=production`;
- `DB_SSL=false` plus a managed-host `DATABASE_URL` in production (warn, not
  hard-fail, to avoid blocking private-network deployments);
- a `DB_POOL_SIZE` outside 1-50.

### 2.4 Module shape

```ts
TypeOrmModule.forRootAsync({
  useFactory: (config: AppConfigService) => ({
    type: 'postgres',
    url: config.databaseUrl,
    entities: [join(__dirname, '..', '**', '*.entity{.ts,.js}')],
    autoLoadEntities: true,
    synchronize: config.dbSynchronize,
    migrations: [join(__dirname, '..', 'migrations', '*{.ts,.js}')],
    migrationsRun: config.dbMigrationsRun,
    migrationsTransactionMode: 'each',
    retryAttempts: 5,
    retryDelay: config.dbRetryDelayMs,
    connectTimeoutMS: config.dbConnectTimeoutMs,
    extra: {
      max: config.dbPoolSize,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: config.dbConnectTimeoutMs,
      ssl: config.dbSsl ? { rejectUnauthorized: config.dbSslRejectUnauthorized } : undefined,
    },
    logging: config.dbLogging ? ['query', 'error', 'warn'] : ['error', 'warn'],
    maxQueryExecutionTime: config.dbSlowQueryMs,
  }),
});
```

Notes:

- `synchronize` must default to `false`; migrations are the only schema path.
- `maxQueryExecutionTime` produces slow-query log lines using the existing
  Nest `Logger`, tagged `SlowQuery`, including duration and SQL.
- Keep `migrationsTransactionMode: 'each'` so a failing migration rolls back
  independently instead of poisoning the whole run.
- `retryAttempts` counts initial connection attempts; use the TypeORM built-in
  first and only add a manual loop if the driver returns before retrying.

### 2.5 Boot verification

In `main.ts`, after `NestFactory.create()` and before `app.listen()`:

```ts
const dataSource = app.get(DataSource);
await dataSource.query('SELECT 1');
```

The query proves a pooled connection exists, not just that the module was
constructed. On failure, log the sanitized host/database (never the password)
and exit with code 1. `setupGracefulShutdown` already closes the pool via
`app.close()`.

### 2.6 Migrations

Add `src/database/data-source.ts` exporting a `DataSource` built from the same
configuration helper used by `DatabaseModule`, and wire npm scripts:

```json
"typeorm": "typeorm-ts-node-commonjs -d src/database/data-source.ts",
"migration:generate": "npm run typeorm -- migration:generate src/migrations/%npm_config_name%",
"migration:run": "npm run typeorm -- migration:run",
"migration:revert": "npm run typeorm -- migration:revert",
"migration:show": "npm run typeorm -- migration:show"
```

Conventions:

- File name `<epoch-ms>-<PascalCaseDescription>.ts`, class
  `<PascalCaseDescription><epoch-ms>`.
- Every migration implements `up` and `down`; `down` must be tested locally.
- Never edit an applied migration; add a follow-up migration instead.
- CI runs `migration:run` against a disposable PostgreSQL service and then
  `migration:revert` for the newest migration before the test suite.

### 2.7 Acceptance checklist

- [ ] Connection retries up to 5 times with a logged delay between attempts.
- [ ] Entities resolved from `src/**/*.entity.ts` and `forFeature` registrations.
- [ ] Host, port, username, password and database configurable via `.env`.
- [ ] `migration:generate`, `migration:run`, `migration:revert`, `migration:show` work.
- [ ] `main.ts` runs `SELECT 1` before listening.
- [ ] Pool size configurable and covered by an integration smoke test.
- [ ] `DB_SSL` toggles TLS; production validation prevents unsafe settings.
- [ ] Slow queries above `DB_SLOW_QUERY_MS` are logged outside production.

---

## 3. Redis caching and sessions (#1767)

### 3.1 Current state

- `RedisModule` is `@Global()` and exports `RedisService`.
- `RedisService` wraps `ioredis`, supports `get`, `set` (optional TTL),
  `del`, `getdel`, `incr` and `expire`, and quits on module destroy.
- `HealthService` probes Redis with a 2 s timeout and reports latency.
- Redis is already used for nonces, login attempts and the access-token
  blacklist.

### 3.2 Gaps against the issue

| Acceptance criterion | Status | Work required |
| --- | --- | --- |
| Reconnection strategy | Partial | Configure retry/backoff and reconnect cap explicitly |
| Env config (host, port, password, DB index) | Partial | `REDIS_URL` only; add discrete variables |
| Injectable service with get/set/del/expire | Done | Add `exists`, `ttl`, `incr` TTL guard and typed JSON helpers |
| Reusable module | Done | Keep `@Global()`; document import/export contract |
| Health check verifies connectivity | Done | Ensure readiness covers Redis and never hangs |
| Key prefix strategy | Missing | Central `RedisKeys` helper and `REDIS_KEY_PREFIX` |
| Connection timeout (default 10 s) | Missing | `REDIS_CONNECT_TIMEOUT_MS` |

### 3.3 Configuration contract

| Variable | Default | Notes |
| --- | --- | --- |
| `REDIS_URL` | `redis://localhost:6379` | Wins over discrete variables |
| `REDIS_HOST` | `localhost` | |
| `REDIS_PORT` | `6379` | |
| `REDIS_PASSWORD` | — | Optional |
| `REDIS_DB` | `0` | 0-15 |
| `REDIS_KEY_PREFIX` | `skillsync` | Prepended by the key helper |
| `REDIS_CONNECT_TIMEOUT_MS` | `10000` | |
| `REDIS_MAX_RETRIES_PER_REQUEST` | `3` | Fail fast on request retries |
| `REDIS_COMMAND_TIMEOUT_MS` | `2000` | Health probes use this timeout |
| `REDIS_CACHE_TTL_SECONDS` | `60` | Default response-cache TTL |
| `REDIS_SESSION_TTL_SECONDS` | `604800` | Matches refresh token TTL |
| `REDIS_RATE_LIMIT_TTL_SECONDS` | `60` | Rate-limit window |

`rediss://` URLs enable TLS automatically through ioredis. Production
validation requires a password or a private-network `REDIS_URL`.

### 3.4 Client options

```ts
new Redis(config.redisUrl, {
  connectTimeout: 10_000,
  commandTimeout: 2_000,
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  enableOfflineQueue: true,
  retryStrategy: (times) => Math.min(times * 200, 5_000),
  reconnectOnError: (err) => /READONLY|ETIMEDOUT/.test(err.message),
  keyPrefix: '', // prefixes are explicit, see below
  lazyConnect: false,
});
```

`RedisService` exposes:

| Method | Contract |
| --- | --- |
| `get(key)` | `string \| null` |
| `getJson<T>(key)` | Parsed value or `null`; logs malformed payloads and deletes |
| `set(key, value, ttlSeconds?)` | Uses `SET ... EX`; TTL from caller |
| `setJson<T>(key, value, ttlSeconds?)` | Serializes and delegates |
| `del(key)` | `void`; missing keys are not errors |
| `exists(key)` | `boolean` |
| `expire(key, ttlSeconds)` | `boolean` |
| `incr(key, ttlSeconds?)` | Increments and sets the TTL only on the first increment |
| `ttl(key)` | Seconds, `-1` without TTL, `-2` missing |
| `ping()` | Used by readiness; rejects after command timeout |
| `onModuleDestroy()` | `quit()` with a `disconnect()` fallback |

### 3.5 Key namespace

All keys go through one helper so the prefix can be changed without touching
call sites:

```ts
const p = (ns: string, ...parts: string[]) => [prefix, ns, ...parts].join(':');

export const RedisKeys = {
  nonce: (wallet: string) => p('auth', 'nonce', wallet),
  loginAttempts: (wallet: string) => p('auth', 'login-attempts', wallet),
  accessBlacklist: (jti: string) => p('auth', 'blacklist', jti),
  tokenVersion: (userId: string) => p('auth', 'token-version', userId),
  session: (sessionId: string) => p('session', sessionId),
  cache: (scope: string, key: string) => p('cache', scope, key),
  rateLimit: (bucket: string, identifier: string) => p('rate', bucket, identifier),
  queue: (name: string) => p('queue', name),
};
```

Namespaces reserved for future work: `cache:*` (response caching), `rate:*`
(rate limiting), `queue:*` (Bull/BullMQ, when introduced). Because `@nestjs/throttler`
already guards HTTP traffic in memory, Redis-backed rate limiting is applied
selectively where counters must be shared across replicas: auth challenges,
login attempts and logout.

### 3.6 Health and reconnection

- `GET /api/v1/health/ready` calls `ping()` behind the existing 2 s probe
  timeout and reports `{ status, latencyMs }` for `redis`.
- `GET /api/v1/health/live` never touches Redis, so a Redis outage does not
  restart healthy pods.
- Reconnection uses capped exponential backoff with jitter (200 ms base, 5 s
  ceiling). Connection state transitions are logged once per change to avoid
  log flooding.
- When Redis is down, auth endpoints fail closed with `503` and a
  `Retry-After` header rather than allowing nonce reuse.

### 3.7 Acceptance checklist

- [ ] Redis connects with a documented reconnection strategy.
- [ ] Host, port, password and DB index configurable, with `REDIS_URL` override.
- [ ] `RedisService` exposes get/set/del/expire plus JSON and counter helpers.
- [ ] `RedisModule` is importable (global) and documented.
- [ ] Readiness endpoint reports Redis connectivity and latency.
- [ ] Key prefixes are centralized and collision-free across concerns.
- [ ] Connect timeout defaults to 10 s and is configurable.

---

## 4. Nonce generation endpoint (#1771)

### 4.1 Current state

- `POST /api/v1/auth/nonce` accepts `{ walletAddress, network? }`, validates
  the Stellar public key with `/^G[A-Z2-7]{55}$/`, and stores
  `{ nonce, network, expiresAt }` under `auth:nonce:<wallet>` for
  `NONCE_TTL_SECONDS` (default 300).
- `createNonce` uses `randomBytes(32).toString('hex')` (256 bits of entropy).
- `login` consumes the nonce with `GETDEL`, so it is single use even on
  failure, and records login attempts under `auth:login-attempts:<wallet>`.
- There is no path-parameter route and no per-wallet nonce rate limit.

### 4.2 Target contract

`GET /api/v1/auth/nonce/:walletAddress`

| Aspect | Contract |
| --- | --- |
| Path parameter | `walletAddress` matching `^G[A-Z2-7]{55}$` |
| Query parameter | `network=testnet\|mainnet` (optional, default from `STELLAR_NETWORK`) |
| Rate limit | 5 requests per 60 s per wallet address |
| Success | `200 { "nonce": string, "expiresAt": ISO8601 }` |
| Validation failure | `400` with `ErrorCode.InvalidWalletAddress` |
| Rate limited | `429` with `Retry-After` and `ErrorCode.RateLimitExceeded` |
| Redis unavailable | `503` with `Retry-After: 5` |

Response mapping: `expiresAt` is `new Date(Date.now() + NONCE_TTL_SECONDS * 1000).toISOString()`.
The internal record keeps the numeric `expiresAt` for signature-time checks,
so a single source of truth exists and the ISO string is derived on output.

The existing `POST /auth/nonce` remains for backwards compatibility and is
documented as deprecated in Swagger (`@ApiDeprecated`), scheduled for removal
after one release. Both routes call the same service method, so validation,
TTL and rate limiting cannot diverge.

### 4.3 Flow

1. Normalize the wallet address (trim, reject mixed case) and validate the
   Stellar pattern; reject with `400` before touching Redis.
2. Increment `rate:nonce:<wallet>` via `RedisService.incr(key, 60)`. If the
   result exceeds 5, respond `429` and keep the existing TTL.
3. Generate `randomBytes(32).toString('hex')`.
4. Overwrite `auth:nonce:<wallet>` with
   `{ nonce, network, expiresAt }` and `EX 300`. Overwriting invalidates any
   previous unused nonce, as required by the issue.
5. Return `{ nonce, expiresAt }`.

On login, `GETDEL` returns and deletes the record atomically, so a replayed
nonce fails with `NonceExpired` whether the first attempt succeeded or not.

### 4.4 Validation details

- Path parameter validation uses the same regex as `NonceDto`; invalid
  characters, lowercase keys and contract addresses (`C...`) are rejected.
- The optional `network` query value is validated against
  `['testnet', 'mainnet']`; unknown values return `400`.
- Rate-limit counters live in Redis, not in the in-memory throttler, so limits
  hold across replicas. `THROTTLE_TRUSTED_IPS` does not bypass the per-wallet
  limit; the limit is keyed by wallet, not IP.

### 4.5 Tests

- Unit: valid key returns 64-char hex nonce and ISO `expiresAt`; malformed key
  returns 400; a second request replaces the first nonce; a sixth request in a
  window returns 429; Redis error returns 503.
- Integration: nonce is stored with `TTL <= 300`; login with the stored nonce
  succeeds once and the second attempt returns `NonceExpired`; login after TTL
  expiry fails.

### 4.6 Acceptance checklist

- [ ] `GET /auth/nonce/:walletAddress` returns `{ nonce, expiresAt }`.
- [ ] Nonce stored as `auth:nonce:<walletAddress>` with the configured prefix.
- [ ] TTL of 5 minutes and automatic Redis expiry.
- [ ] Stellar wallet address validation on the path parameter.
- [ ] New nonce overwrites the previous one.
- [ ] 5 requests per minute per wallet, enforced in Redis.
- [ ] `crypto.randomBytes(32)` provides at least 128 bits of entropy.

---

## 5. JWT access token issuance (#1773)

### 5.1 Current state

- `AuthModule` registers `JwtModule` with `JWT_SECRET` and signs both access
  and refresh tokens; `issueTokens` emits `{ sub, wallet, roles, status,
  type, jti }`.
- `JwtStrategy` verifies tokens, distinguishes `TokenExpired` from
  `InvalidToken`, enforces the `type` claim, and `JwtAuthGuard` checks the
  Redis blacklist.
- Access TTL is `JWT_ACCESS_TTL_SECONDS` (default 900); refresh TTL is
  `JWT_REFRESH_TTL_SECONDS` (default 604800).
- There is no `permissions` claim, no `iss`/`aud`, no token version, and no
  RS256 option.

### 5.2 Target payload

```json
{
  "sub": "user-uuid",
  "wallet": "G...",
  "roles": ["mentor"],
  "permissions": ["profile:read", "profile:update"],
  "tv": 3,
  "jti": "018f...",
  "type": "access",
  "iss": "https://api.skillsync.example",
  "aud": "skillsync-api",
  "iat": 1766300000,
  "exp": 1766300900
}
```

- `sub` — user id; `wallet` — normalized Stellar address.
- `roles` — role names; `permissions` — flattened permissions derived from
  roles through the existing RBAC tables.
- `tv` — token version copied from `users.token_version`.
- `jti` — `randomUUID()` for blacklisting; `type` — `access` or `refresh`.
- `iss`/`aud` — validated on every verify, not only signed.

### 5.3 Signing strategy

| Variable | Default | Notes |
| --- | --- | --- |
| `JWT_ALGORITHM` | `HS256` | `HS256` or `RS256` |
| `JWT_SECRET` | — | Required for HS256, min 32 chars |
| `JWT_PRIVATE_KEY` | — | PEM, `\n` escaped; required for RS256 |
| `JWT_PUBLIC_KEY` | — | PEM, `\n` escaped; required for RS256 |
| `JWT_ACCESS_EXPIRATION` | `15m` | Duration string accepted by `@nestjs/jwt` |
| `JWT_REFRESH_EXPIRATION` | `7d` | |
| `JWT_ISSUER` | `skillsync-api` | `iss` |
| `JWT_AUDIENCE` | `skillsync-client` | `aud` |
| `JWT_CLOCK_TOLERANCE_SECONDS` | `5` | |

Keep `JWT_ACCESS_TTL_SECONDS` as a deprecated alias; if both are set, the
duration string wins and a startup warning is logged. RS256 keys come from the
secret manager, never from the repository, and are validated as PEM at boot.
`validateEnvironment()` rejects production startup when HS256 uses the weak
secret patterns already detected by `WEAK_SECRET`.

### 5.4 Token lifecycle

1. **Issue** — `AuthService.issueTokens(user)` computes roles and permissions,
   reads `tokenVersion`, and signs access and refresh tokens with the shared
   `jti` family and `type` discriminator.
2. **Verify** — `JwtStrategy.verify()` calls `verifyAsync` with
   `{ algorithms, issuer, audience, clockTolerance }`, then rejects a missing
   or mismatched `type`.
3. **Guard** — `JwtAuthGuard` extracts the bearer token, rejects a blacklisted
   `jti`, and loads the user's current token version; a token whose `tv` is
   lower than the stored value is rejected with
   `ErrorCode.TokenVersionMismatch` (401). Cache the version in Redis under
   `auth:token-version:<userId>` with a short TTL (30 s) and invalidate it on
   increment to avoid a database read per request.
4. **Revoke** — logout blacklists the access `jti` until natural expiry as it
   does today; logout-all and role changes increment `users.token_version`,
   delete cached values, and revoke refresh tokens.

Token version must increment on every password-equivalent change: role grant
or revoke, wallet re-link, account suspension, and explicit revoke-all. The
increment and the refresh-token revocation happen in the same database
transaction; the Redis cache is deleted after commit.

### 5.5 Errors

| Condition | Status | Code |
| --- | --- | --- |
| Missing or malformed header | 401 | `InvalidToken` |
| Expired access token | 401 | `TokenExpired` |
| Bad signature / algorithm / issuer / audience | 401 | `InvalidToken` |
| Blacklisted `jti` | 401 | `TokenRevoked` |
| `tv` below stored version | 401 | `TokenVersionMismatch` |
| Wrong token type | 401 | `InvalidToken` |
| Redis unavailable during guard check | 503 | `ServiceUnavailable` |

### 5.6 Acceptance checklist

- [ ] Secret and algorithm loaded from environment, validated at boot.
- [ ] Payload contains `sub`, `wallet`, `roles`, `permissions`, `jti`.
- [ ] `JWT_ACCESS_EXPIRATION` configurable, default 15 minutes.
- [ ] `JwtAuthGuard` protects routes and verifies on every request.
- [ ] Signature, `iss`, `aud` and `exp` verified with clock tolerance.
- [ ] Token version increments on role changes and forced logout.
- [ ] `iat` plus `tv` reject tokens issued before a version bump.

---

## 6. Cross-cutting configuration

Add the following to `.env.example` with safe development defaults and a note
that production values belong in the platform secret manager:

```dotenv
# PostgreSQL
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=skillsync
DB_PASSWORD=skillsync
DB_NAME=skillsync
DB_SSL=false
DB_SSL_REJECT_UNAUTHORIZED=true
DB_POOL_SIZE=10
DB_CONNECT_TIMEOUT_MS=10000
DB_RETRY_ATTEMPTS=5
DB_RETRY_DELAY_MS=3000
DB_SLOW_QUERY_MS=200

# Redis
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_DB=0
REDIS_KEY_PREFIX=skillsync
REDIS_CONNECT_TIMEOUT_MS=10000
REDIS_CACHE_TTL_SECONDS=60
REDIS_SESSION_TTL_SECONDS=604800

# JWT
JWT_ALGORITHM=HS256
JWT_ACCESS_EXPIRATION=15m
JWT_REFRESH_EXPIRATION=7d
JWT_ISSUER=skillsync-api
JWT_AUDIENCE=skillsync-client
```

`validateEnvironment()` gains typed fields for every value above and is
covered by table-driven tests in `src/config/environment.spec.ts`.

---

## 7. Test plan

| Layer | Coverage |
| --- | --- |
| Unit | Config validation, key helper, `RedisService` helpers, nonce generation and rate limit, JWT payload shape and version check |
| Integration | `SELECT 1` boot probe, migration run/revert, readiness with Redis up/down, nonce overwrite and TTL, token rejection after version bump |
| Contract | OpenAPI snapshot for `/auth/nonce/:walletAddress`, `/auth/login`, `/auth/refresh`, `/health/ready` |
| Load | 5 rps per wallet for 60 s confirms 429 boundary; 50 concurrent logins confirm pool sizing |

CI uses service containers for PostgreSQL and Redis. Tests that need a live
dependency are skipped when `DATABASE_URL`/`REDIS_URL` are absent, so unit
tests stay fast and hermetic.

---

## 8. Rollout and rollback

1. Land the configuration and module changes behind the existing env flags;
   defaults preserve current behaviour.
2. Deploy with `DB_MIGRATIONS_RUN=true` and `DB_SSL=true` in staging; verify
   readiness and a login round trip.
3. Release the `GET /auth/nonce/:walletAddress` route and keep the POST route
   deprecated for one release.
4. Enable `JWT_ALGORITHM=RS256` in staging, confirm key rotation by adding the
   new `kid` to the verifier before switching the signer.
5. Production: run migrations first, then roll out the API; token version
   starts at the existing default, so no forced logout occurs.

Rollback: revert the application deployment; migrations use `down` only when
no newer migration depends on them, otherwise roll forward with a fix.
Redis keys are namespaced, so a rollback leaves cached nonces harmless until
their TTL expires.

---

## 9. Security notes

- Never log secrets, `DATABASE_URL`, `REDIS_URL`, PEM keys or raw tokens.
- Nonces are bearer-equivalent for one login: keep them single use and never
  expose them in logs or error messages.
- Do not enable `DB_SYNCHRONIZE` in shared or production environments.
- Prefer `rediss://` and `DB_SSL=true` for managed services.
- Rate limiting for auth must be Redis-backed so horizontal scaling does not
  multiply the allowed attempts.
- Rotate JWT signing keys with an overlap window; publish the public key and
  `kid` before switching the signer.
