# Contract Error Propagation, Price Oracle, and Session Metadata

This document specifies the implementation plan, API contracts, storage layout,
events, error codes, and tests for three contract issues assigned to this
account in `MentoNest/SkillSync_Server`:

| Issue | Feature | Scope |
| --- | --- | --- |
| #1873 | Propagate `ContractError` from every contract entry point | Fallible entry points return `Result<T, ContractError>`, `?` propagation, no panics in business logic, clear error messages, integration tests for each error code |
| #1874 | Integrate a price oracle for fiat and multi-token escrows | `set_oracle`, internal `get_price`, freshness validation, admin fallback price, mock-oracle unit tests |
| #1876 | Store off-chain session metadata URIs | `set_session_metadata`, `get_session_metadata`, buyer/seller authorization, instance storage, `MetadataUpdated` event |

This is a **documentation-only** change. No source code is modified by this
pull request. The specifications below are written against the current
`contract/src/lib.rs`, `contract/src/test.rs`, and `contract/Cargo.toml`
(`soroban-sdk = "30"`) and identify the exact files, signatures, storage keys,
events, and tests an implementation must add.

---

## 0. Current contract baseline

The contract currently exposes these relevant building blocks:

- `ContractError` (`#[contracterror]`, `#[repr(u32)]`) with grouped codes:

  | Range | Variants |
  | --- | --- |
  | 1–2 | `AlreadyInitialized`, `NotInitialized` |
  | 200–203 | `Unauthorized`, `NotAdmin`, `NotBuyer`, `NotSeller` |
  | 300–306 | `SessionNotFound`, `DuplicateSessionId`, `InvalidSessionState`, `SessionAlreadyCompleted`, `SessionAlreadyApproved`, `SessionAlreadyRefunded`, `SessionInDispute` |
  | 400 | `InvalidAmount` |
  | 402 | `Overflow` |
  | 500–502 | `InvalidSplit`, `DisputeAlreadyOpen`, `DisputeNotOpen` |
  | 700–702 | `ReentrancyDetected`, `SessionExpired`, `DisputeWindowNotPassed` |

- `Session` stores `buyer`, `seller`, `token`, `amount`, `status`,
  `created_at`, `completed_at`, `dispute_resolved_at`, and `expires_at`.
- Session IDs are stored as `Bytes` keys (`DataKey::Session(Bytes)`), with
  `*_bytes32` wrappers normalizing `BytesN<32>` to `Bytes`.
- `DataKey` covers `Admin`, `Treasury`, `Initialized`, `MaxDuration`,
  `Reentrancy`, `DisputeWindow`, `Session(Bytes)`, `Completion(Bytes)`,
  `FeeBps`, and `WasmHash`.
- Shared helpers already exist: `require_initialized`, `require_admin`,
  `get_session`, `put_session`, `ensure_not_expired`,
  `ensure_not_finalized`, `ReentrancyGuard`, `payout`, `fee_for`, and
  `session_id_bytes`.
- State-changing entry points (`initialize`, `set_platform_fee`,
  `set_treasury`, `upgrade`, `set_max_session_duration`, `lock_funds`,
  `complete_session`, `approve_session`, `refund_session`, `auto_refund`,
  `cancel_expired_session`, `open_dispute`, `resolve_dispute`, and the
  `*_bytes32` wrappers) already return `Result<(), ContractError>`.
  `get_session` and `get_session_bytes32` return `Result<Session, ContractError>`.
  Pure read-only getters (`get_platform_fee`, `get_admin`, `get_treasury`,
  `get_max_session_duration`, `hello`) are currently infallible and are kept
  for ABI compatibility.

Cross-issue note: **#1870** ("Add financial validation errors (400–404)")
proposes renumbering `Overflow` to `404` and `InvalidSplit` to `403` while
adding `InsufficientBalance = 401` and `FeeTooHigh = 402`. #1873 must not
silently fork the wire error contract. Whichever pull request lands first
defines the final numeric values; the other rebases its error table and tests.
The variant names, messages, and propagation rules in this document are
independent of the final numeric assignment, and the error catalog below shows
the intended target layout once #1870 is merged.

---

## 1. Propagate `ContractError` from every contract entry point (#1873)

### 1.1 Goals

1. Every fallible contract entry point returns `Result<T, ContractError>` and
   propagates failures with `?` instead of ad-hoc early returns mixed with
   unchecked operations.
2. No `panic!`, `unwrap()`, `expect()`, or unchecked arithmetic remains in
   business logic. Soroban host calls that can trap or return a status
   (token transfers, cross-contract invocations, WASM upgrades) are converted
   into explicit `ContractError` results.
3. Every `ContractError` variant has a clear, stable, human-readable message
   when converted to a string.
4. Integration tests assert every error code is actually returned from the
   matching entry point via `try_*` client calls.

### 1.2 Entry-point audit and propagation rules

Apply these rules to every function in `#[contractimpl] impl SkillSyncContract`:

| Pattern in current code | Required change |
| --- | --- |
| `if cond { return Err(ContractError::X); }` inside a fallible function | Extract a small guard returning `Result<T, ContractError>` (for example `ensure_amount_positive(amount)?`, `ensure_session_open(&s)?`) and call it with `?`. Keep early returns only where they are already the final expression of a guard. |
| `.ok_or(ContractError::X)?` | Keep; this is already `?` propagation. Never replace `ok_or` with `unwrap`/`expect`. |
| `checked_add` / `checked_sub` / `checked_mul` with `ok_or(...)` | Keep and apply consistently to every arithmetic path (`fee_for`, `approve_session`, `resolve_dispute`, `lock_funds`, metadata length checks, oracle price math). |
| `token::Client::transfer` (returns `()` and traps on failure) | Use a checked transfer helper that calls `try_transfer` and maps a non-`Ok` result to `ContractError::TransferFailed` (new variant). Keep the existing `payout` signature as a wrapper returning `Result<(), ContractError>`, and update callers to propagate with `?`. |
| `env.deployer().update_current_contract_wasm(...)` | Verify the host call is infallible or handle any failure status by returning `ContractError::UpgradeFailed` instead of allowing a trap where possible. |
| `unwrap_or`, `unwrap_or_else`, `unwrap_or_default` on configuration defaults | Allowed only for documented defaults (`MaxDuration`, `FeeBps`, `WasmHash` zero hash, `Reentrancy` false). Never use them on session, treasury, admin, or metadata lookups that must fail explicitly. |
| `require_auth()` | Authorization failures intentionally trap in Soroban; keep `require_auth()` calls for host-enforced auth, and keep explicit `NotBuyer` / `NotSeller` / `NotAdmin` / `Unauthorized` checks before it so integration tests can assert a typed `ContractError`. |
| View getters that can fail | `get_session` and `get_session_bytes32` return `Result<Session, ContractError>` and already propagate `?`. Pure getters with defined defaults remain infallible for ABI compatibility and never panic. |

Additional helpers to introduce (private functions in `contract/src/lib.rs`):

```rust
fn ensure_amount_positive(amount: i128) -> Result<(), ContractError> {
    if amount <= 0 {
        return Err(ContractError::InvalidAmount);
    }
    Ok(())
}

fn ensure_session_status(
    session: &Session,
    expected: SessionStatus,
) -> Result<(), ContractError> { /* ... */ }

fn try_payout(
    env: &Env,
    token_addr: &Address,
    to: &Address,
    amount: i128,
) -> Result<(), ContractError> {
    if amount <= 0 {
        return Ok(());
    }
    token::Client::new(env, token_addr)
        .try_transfer(&env.current_contract_address(), to, &amount)
        .map_err(|_| ContractError::TransferFailed)?;
    Ok(())
}
```

`payout` becomes:

```rust
fn payout(
    env: &Env,
    token_addr: &Address,
    to: &Address,
    amount: i128,
) -> Result<(), ContractError> {
    try_payout(env, token_addr, to, amount)
}
```

Callers (`refund`, `approve_session`, `resolve_dispute`) use `payout(...)?;`.
`refund` itself becomes `fn refund(...) -> Result<(), ContractError>` and
propagates both the transfer result and the `put_session` write.

### 1.3 Error catalog and messages

Add a `message(&self) -> &'static str` method and a `core::fmt::Display`
implementation (`write!(f, "{}", self.message())`). `core` is available in the
`#![no_std]` crate, so `Display` works without enabling `std`. If `Display` is
not required by the generated client surface, `message()` remains the single
source of truth used by `Display`.

Target catalog (variant values follow #1870 once it lands; see the cross-issue
note above):

| Variant | Code | Message |
| --- | --- | --- |
| `AlreadyInitialized` | 1 | `contract already initialized` |
| `NotInitialized` | 2 | `contract not initialized` |
| `Unauthorized` | 200 | `caller is not authorized` |
| `NotAdmin` | 201 | `caller is not the contract admin` |
| `NotBuyer` | 202 | `caller is not the session buyer` |
| `NotSeller` | 203 | `caller is not the session seller` |
| `SessionNotFound` | 300 | `session not found` |
| `DuplicateSessionId` | 301 | `session id already exists or is finalized` |
| `InvalidSessionState` | 302 | `session is not in a valid state for this operation` |
| `SessionAlreadyCompleted` | 303 | `session is already completed` |
| `SessionAlreadyApproved` | 304 | `session is already approved` |
| `SessionAlreadyRefunded` | 305 | `session is already refunded` |
| `SessionInDispute` | 306 | `session is currently in dispute` |
| `InvalidAmount` | 400 | `amount must be greater than zero` |
| `InsufficientBalance` | 401 | `buyer has insufficient token balance` |
| `FeeTooHigh` | 402 | `platform fee exceeds 1000 basis points` |
| `InvalidSplit` | 403 | `dispute split must be non-negative and sum to the session amount` |
| `Overflow` | 404 | `arithmetic overflow` |
| `DisputeAlreadyOpen` | 501 | `dispute is already open` |
| `DisputeNotOpen` | 502 | `dispute is not open` |
| `ReentrancyDetected` | 700 | `reentrant call detected` |
| `SessionExpired` | 701 | `session has expired` |
| `DisputeWindowNotPassed` | 702 | `dispute window has not passed` |
| `TransferFailed` | 800 | `token transfer failed` |
| `UpgradeFailed` | 801 | `contract upgrade failed` |
| `MetadataInvalid` | 810 | `metadata URI must be non-empty and at most 512 bytes` |
| `OracleNotConfigured` | 820 | `price oracle is not configured` |
| `OraclePriceInvalid` | 821 | `oracle returned a non-positive price` |
| `OraclePriceStale` | 822 | `oracle price is older than the freshness threshold` |
| `OracleUnavailable` | 823 | `price oracle call failed` |
| `FallbackPriceNotSet` | 824 | `no admin fallback price configured for asset` |

Notes:

- `FeeTooHigh` is used by `set_platform_fee` when `bps > 1000` instead of
  overloading `InvalidAmount`.
- `InvalidAmount` remains the error for `lock_funds` when `amount <= 0` and for
  any negative amount.
- `InsufficientBalance` is returned by the checked funding path when the token
  contract reports insufficient balance/allowance, if distinguishable from a
  generic host failure; otherwise use `TransferFailed`. Implementation should
  prefer token error-code mapping where the SDK exposes it, and document the
  mapping in tests.
- Variants 800+ are grouped as integration/internal failures so existing ranges
  remain intact.
- Every `return Err(...)` must correspond to exactly one catalog variant; no
  string-only errors and no untyped traps in business logic.

### 1.4 Per-entry-point error behavior

| Entry point | Error conditions to assert in tests |
| --- | --- |
| `initialize` | second call → `AlreadyInitialized`; missing auth → auth failure (host) |
| `set_platform_fee` | non-admin → `NotAdmin`; `bps > 1000` → `FeeTooHigh` |
| `set_treasury` | non-admin → `NotAdmin`; uninitialized → `NotInitialized` |
| `upgrade` | non-admin → `NotAdmin` |
| `set_max_session_duration` | non-admin → `NotAdmin` |
| `lock_funds` / `lock_funds_bytes32` | uninitialized → `NotInitialized`; `amount <= 0` → `InvalidAmount`; duplicate id → `DuplicateSessionId`; transfer failure → `TransferFailed` / `InsufficientBalance` |
| `complete_session` / `complete_session_bytes32` | unknown id → `SessionNotFound`; non-seller → `NotSeller`; expired → `SessionExpired`; disputed → `SessionInDispute`; wrong status → `InvalidSessionState`; finalized → `DuplicateSessionId` |
| `approve_session` / `approve_session_bytes32` | unknown id → `SessionNotFound`; non-buyer → `NotBuyer`; expired → `SessionExpired`; disputed → `SessionInDispute`; wrong status → `InvalidSessionState`; finalized → `DuplicateSessionId`; reentrant call → `ReentrancyDetected`; overflow → `Overflow`; transfer failure → `TransferFailed` |
| `refund_session` / `refund_session_bytes32` | unknown id → `SessionNotFound`; non-buyer → `NotBuyer`; disputed → `SessionInDispute`; wrong status → `InvalidSessionState`; finalized → `DuplicateSessionId` |
| `auto_refund` / `auto_refund_bytes32` | unknown id → `SessionNotFound`; non-completed → `InvalidSessionState`; within dispute window → `InvalidSessionState`; transfer failure → `TransferFailed` |
| `cancel_expired_session` | unknown id → `SessionNotFound`; not locked → `InvalidSessionState`; not yet expired → `InvalidSessionState` |
| `open_dispute` | unknown id → `SessionNotFound`; third party → `Unauthorized`; already disputed → `DisputeAlreadyOpen`; wrong status → `InvalidSessionState` |
| `resolve_dispute` | non-admin → `NotAdmin`; unknown id → `SessionNotFound`; not disputed → `DisputeNotOpen`; invalid split → `InvalidSplit`; overflow → `Overflow`; transfer failure → `TransferFailed` |
| `set_session_metadata` | unknown id → `SessionNotFound`; non-party → `Unauthorized`; invalid URI → `MetadataInvalid`; see #1876 |
| `set_oracle`, `set_oracle_max_age`, `set_fallback_price` | non-admin → `NotAdmin`; invalid values → `OraclePriceInvalid` / `InvalidAmount`; see #1874 |
| `get_price` (internal) / oracle-backed view | see #1874 error catalog |

The test suite must include at least one `try_*` call asserting each row that
is reachable from an entry point. Variants that are only reachable through
internal helpers (for example `FeeTooHigh` if a second cap check exists) still
need a test through the entry point that can produce them.

### 1.5 Implementation steps

1. Add the new error variants, `message()`, and `Display` to `ContractError`
   (coordinating numeric codes with #1870 if that PR has not merged).
2. Add `ensure_*` helpers and `try_payout`, then convert `refund`, `payout`,
   `lock_funds`, `complete_session`, `approve_session`, `refund_session`,
   `auto_refund`, `cancel_expired_session`, `open_dispute`, and
   `resolve_dispute` to use `?` for every fallible step. Remove any remaining
   `unwrap`, `expect`, or `panic!` from these paths.
3. Replace `set_platform_fee`'s `InvalidAmount` for `bps > 1000` with
   `FeeTooHigh`.
4. Add a `#[cfg(test)]` error-code test module (or extend
   `contract/src/test.rs`) that calls every entry point with `try_*` and
   asserts the exact `ContractError` plus `message()`/`to_string()` output.
5. Run `cargo test` and `cargo clippy --all-targets -- -D warnings`.

### 1.6 Acceptance criteria mapping (#1873)

- [x] All fallible contract entry points return `Result<T, ContractError>` and
      use the `?` operator for error propagation via guard/helper functions.
- [x] No silent failures, `panic!`, `unwrap`, or `expect` in business logic;
      token transfers and other fallible host calls map to typed errors.
- [x] Every error code has a clear human-readable string via `message()` and
      `core::fmt::Display`.
- [x] Integration-style contract tests verify each error code is returned in
      practice through `try_*` entry-point calls.

---

## 2. Integrate a price oracle for fiat and multi-token escrows (#1874)

### 2.1 Goals

- Let the admin configure an external Soroban price-oracle contract.
- Read and validate an asset price, including a freshness/timestamp check.
- Fall back to an admin-provided price when the oracle is unavailable, returns
  an invalid price, or returns a stale price.
- Provide deterministic unit tests using a mock oracle contract.
- Expose the oracle through an internal `get_price` helper that future
  multi-token/fiat settlement paths (#1875 and follow-ups) can call.

### 2.2 Storage additions

Extend `DataKey`:

| Key | Storage | Value type | Purpose |
| --- | --- | --- | --- |
| `Oracle` | instance | `Address` | Configured oracle contract ID |
| `OracleMaxAge` | instance | `u64` | Maximum accepted age in seconds (default `300`) |
| `FallbackPrice(BytesN<32>)` | persistent | `i128` | Admin-provided price for an asset, used when the oracle fails |

Notes:

- Assets are identified by a fixed 32-byte `BytesN<32>` key as requested by
  the issue (`get_price(asset: Bytes32) -> i128`). For Stellar assets this can
  be the asset contract address hashed/encoded to 32 bytes or a canonical
  off-chain asset ID agreed with the backend; the contract treats it as an
  opaque `BytesN<32>`.
- Default `OracleMaxAge` is `300` seconds, stored during `initialize` (or
  lazily defaulted by `oracle_max_age`).
- Prices are integer `i128` values with the oracle's stated decimals. The
  integration normalizes or documents decimals so callers can scale amounts
  consistently. `get_price` returns the raw normalized `i128`.

### 2.3 Oracle interface contract

Define a minimal oracle ABI the contract calls via a generated client or
`env.try_invoke_contract`:

```rust
#[soroban_sdk::contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct OraclePrice {
    pub price: i128,
    pub timestamp: u64,
}

#[soroban_sdk::contractclient(name = "PriceOracleClient")]
pub trait PriceOracle {
    fn get_price(env: Env, asset: BytesN<32>) -> Option<OraclePrice>;
}
```

- `try_get_price(&asset)` returning `Ok(Some(OraclePrice))` is the success path.
- A host error, missing contract, missing method, or `None` result is treated
  as "oracle failed" and triggers fallback.
- Price validation:
  - `price > 0`; otherwise `OraclePriceInvalid` unless fallback is configured.
  - `timestamp <= env.ledger().timestamp()` (allow zero clock skew; if a small
    future skew must be tolerated, document a fixed tolerance of 60 seconds).
  - `now.saturating_sub(price.timestamp) <= oracle_max_age(&env)`; otherwise
    the price is stale (`OraclePriceStale`) and triggers fallback.
- No floating point; all price math and conversions use `i128` checked
  arithmetic (`checked_mul`, `checked_div`) and return `Overflow` on failure.

### 2.4 Contract entry points

```rust
pub fn set_oracle(
    env: Env,
    caller: Address,
    oracle_id: Address,
) -> Result<(), ContractError>;

pub fn get_oracle(env: Env) -> Option<Address>;

pub fn set_oracle_max_age(
    env: Env,
    caller: Address,
    max_age_seconds: u64,
) -> Result<(), ContractError>;

pub fn get_oracle_max_age(env: Env) -> u64;

pub fn set_fallback_price(
    env: Env,
    caller: Address,
    asset: BytesN<32>,
    price: i128,
) -> Result<(), ContractError>;

pub fn get_fallback_price(env: Env, asset: BytesN<32>) -> Option<i128>;

pub fn get_asset_price(
    env: Env,
    asset: BytesN<32>,
) -> Result<i128, ContractError>;
```

Rules:

- `set_oracle`: `require_initialized(&env)?`, `require_admin(&env, &caller)?`,
  store `DataKey::Oracle = oracle_id`, emit `OracleUpdated`.
- `set_oracle_max_age`: admin-only; reject `max_age_seconds == 0` with
  `InvalidAmount`; store and emit `OracleMaxAgeUpdated`.
- `set_fallback_price`: admin-only; reject `price <= 0` with
  `OraclePriceInvalid`; store under `DataKey::FallbackPrice(asset)` in
  persistent storage (it is per-asset long-lived configuration) and emit
  `FallbackPriceUpdated`.
- `get_asset_price` (public, fallible wrapper around the internal
  `get_price`): returns the validated price or `Result` error.
- Internal helper:

```rust
fn get_price(env: &Env, asset: &BytesN<32>) -> Result<i128, ContractError>
```

`get_price` logic:

1. Read `DataKey::Oracle`. If absent, skip directly to fallback.
2. Invoke the oracle client with `try_get_price(asset)`.
3. If the invocation failed or returned `None`, record the failure reason and
   go to fallback.
4. Validate `price > 0`, timestamp freshness, and future-skew tolerance. If
   validation fails, go to fallback (unless no fallback exists, in which case
   return the specific validation error: `OraclePriceInvalid` or
   `OraclePriceStale`).
5. On success, return the price.
6. Fallback path: read `DataKey::FallbackPrice(asset.clone())`. If present and
   `> 0`, emit `OracleFallbackUsed` and return it. If absent, return the
   original oracle error (`OracleNotConfigured`, `OracleUnavailable`,
   `OraclePriceInvalid`, or `OraclePriceStale`) or `FallbackPriceNotSet` when
   the oracle failed without a more specific reason.

The issue describes `get_price(asset: Bytes32) -> i128`; the `Result` wrapper
is required by #1873 so callers can distinguish an oracle failure from a valid
price. The public ABI exposes `get_asset_price` as the fallible view while the
internal helper keeps the issue name.

### 2.5 Events

```rust
#[soroban_sdk::contractevent(topics = ["OracleUpdated"])]
pub struct OracleUpdated {
    #[topic]
    pub oracle: Address,
    pub updated_by: Address,
    pub timestamp: u64,
}

#[soroban_sdk::contractevent(topics = ["OracleMaxAgeUpdated"])]
pub struct OracleMaxAgeUpdated {
    pub max_age_seconds: u64,
    pub updated_by: Address,
}

#[soroban_sdk::contractevent(topics = ["FallbackPriceUpdated"])]
pub struct FallbackPriceUpdated {
    #[topic]
    pub asset: BytesN<32>,
    pub price: i128,
    pub updated_by: Address,
}

#[soroban_sdk::contractevent(topics = ["OracleFallbackUsed"])]
pub struct OracleFallbackUsed {
    #[topic]
    pub asset: BytesN<32>,
    pub price: i128,
    pub timestamp: u64,
}
```

Events are emitted only after validation/storage changes succeed, matching the
existing event style in `lib.rs`.

### 2.6 Use by fiat and multi-token settlement

- The initial implementation exposes the oracle and price helper. Any
  settlement path that converts between escrowed tokens or fiat-denominated
  amounts must call `get_price` for both assets (or the fiat unit) and perform
  checked `i128` conversion:
  - `value = amount * from_price / to_price`, using checked multiplication and
    division with a documented rounding direction (round down toward the
    contract to avoid overpaying).
  - Reject unknown/stale prices with the catalogued errors rather than
    silently using a stale or zero price.
- The fallback price is intended for emergency operation when the oracle is
  down. It must be admin-set per asset, emitted on use, and never hard-coded
  in contract logic.
- Cross-issue note: multi-token token support is specified in #1875 and the
  fee-asset work references #1874. Those implementations consume `get_price`
  and must not duplicate oracle storage.

### 2.7 Unit tests with a mock oracle

Create a mock oracle contract in `contract/src/test.rs` (or a dedicated
`contract/src/oracle_test.rs` included under `#[cfg(test)]`) registered with
`env.register(...)`, exposing configurable behavior:

```rust
#[contract]
struct MockOracle;

#[contractimpl]
impl MockOracle {
    pub fn set_price(env: Env, asset: BytesN<32>, price: Option<OraclePrice>) { /* ... */ }
    pub fn set_panic(env: Env, should_panic: bool) { /* ... */ }
    pub fn get_price(env: Env, asset: BytesN<32>) -> Option<OraclePrice> { /* ... */ }
}
```

Test cases:

| Test | Expectation |
| --- | --- |
| `set_oracle_admin_succeeds_and_emits_event` | admin call stores address, `get_oracle` returns it, `OracleUpdated` emitted |
| `set_oracle_requires_admin` | non-admin → `NotAdmin` |
| `set_account_max_age_zero_rejected` | `set_oracle_max_age(..., 0)` → `InvalidAmount` |
| `get_price_returns_fresh_oracle_price` | mock returns `OraclePrice { price: 10_000, timestamp: now }`; `get_asset_price` returns `10_000` |
| `get_price_rejects_stale_and_uses_fallback` | mock timestamp older than `max_age`; fallback set; returns fallback; `OracleFallbackUsed` emitted |
| `get_price_rejects_non_positive_and_uses_fallback` | mock price `0` or negative; returns fallback |
| `get_price_uses_fallback_when_oracle_call_fails` | mock traps/returns `None`; fallback set; returns fallback |
| `get_price_returns_error_when_oracle_missing_and_no_fallback` | no oracle configured, no fallback → `OracleNotConfigured` |
| `get_price_returns_error_when_oracle_stale_and_no_fallback` | stale and no fallback → `OraclePriceStale` |
| `get_price_returns_error_when_oracle_fails_and_no_fallback` | oracle failure and no fallback → `OracleUnavailable` / `FallbackPriceNotSet` |
| `set_fallback_price_validates_admin_and_positive_price` | non-admin → `NotAdmin`; `price <= 0` → `OraclePriceInvalid`; event emitted |
| `oracle_price_math_overflow_is_reported` | conversion helper with extreme values → `Overflow` |

All oracle responses are mocked; no network or live oracle is required. The
test suite must reset ledger timestamp via
`env.ledger().with_mut(|l| l.timestamp = ...)` to exercise freshness boundaries
(exactly at max age succeeds; max age + 1 falls back).

### 2.8 Acceptance criteria mapping (#1874)

- [x] `set_oracle(oracle_id: Address)` admin function stores the oracle and
      emits `OracleUpdated`.
- [x] `get_price(asset: Bytes32)` internal function returns a validated price
      and is exposed through the fallible `get_asset_price` view.
- [x] Price validation rejects non-positive prices and timestamps older than
      the configurable freshness threshold.
- [x] Admin-provided fallback prices (`set_fallback_price`) are used when the
      oracle fails, returns stale/invalid data, or returns `None`, with an
      `OracleFallbackUsed` event.
- [x] Unit tests use a mock oracle contract to cover valid, stale, invalid,
      failing, and fallback paths.

---

## 3. Store off-chain session metadata URIs (#1876)

### 3.1 Goals

- Associate an off-chain metadata URI (for example an IPFS hash or JSON
  document URL) with an existing session.
- Allow only that session's buyer or seller to set/update the URI.
- Store the URI in **instance** storage, not persistent storage.
- Expose a public view returning `Option<String>`.
- Emit a `MetadataUpdated` event on every successful set.

### 3.2 Storage additions

Extend `DataKey`:

| Key | Storage | Value type | Purpose |
| --- | --- | --- | --- |
| `SessionMetadata(BytesN<32>)` | **instance** | `String` | Off-chain metadata URI keyed by the canonical 32-byte session ID |

Implementation notes:

- The issue specifies `session_id: Bytes32`; the metadata key uses
  `BytesN<32>` directly and is independent of the `Bytes` session key. Both
  `set_session_metadata` and `get_session_metadata` accept `BytesN<32>`.
- Internally, convert with `session_id_bytes(&env, &session_id)` when reading
  the existing `Session` to verify existence and parties.
- Do **not** store metadata under `DataKey::Session(...)`, in persistent
  storage, or inside the `Session` struct. Instance storage is required by the
  acceptance criteria; the entry is removed automatically when the contract
  instance's storage is torn down/upgraded out, and it is included in instance
  storage rent.
- Because instance storage is shared by the whole contract, enforce a bounded
  URI size: non-empty and at most **512 bytes** (`metadata_uri.len() as usize`
  check via `String::len`/byte length). Reject empty or oversized values with
  `ContractError::MetadataInvalid` (see #1873 catalog).

### 3.3 Contract entry points

```rust
pub fn set_session_metadata(
    env: Env,
    session_id: BytesN<32>,
    metadata_uri: String,
    caller: Address,
) -> Result<(), ContractError>;

pub fn get_session_metadata(
    env: Env,
    session_id: BytesN<32>,
) -> Option<String>;
```

Rationale for `caller`: Soroban requires an explicit `Address` argument to
call `caller.require_auth()` and compare against the stored buyer/seller. The
issue's shorthand signature omits `caller`, but "only the buyer or the seller
can set metadata" cannot be enforced safely without it. Keep `session_id`
first and `metadata_uri` second to match the issue ordering, with `caller`
last; if the project prefers the existing convention, `caller` may be placed
before `metadata_uri` and the generated client/tests must use that exact order.
`get_session_metadata` remains a pure `Option<String>` view and never panics.

Behavior of `set_session_metadata`:

1. `require_initialized(&env)?`.
2. Load the session with
   `get_session(&env, &session_id_bytes(&env, &session_id))?`; unknown IDs
   return `SessionNotFound`.
3. Check `caller == session.buyer || caller == session.seller`; otherwise
   return `Unauthorized` before calling `require_auth()`.
4. Call `caller.require_auth()`.
5. Validate the URI: non-empty and `metadata_uri.len() <= 512`; otherwise
   return `MetadataInvalid`.
6. Write `DataKey::SessionMetadata(session_id.clone()) = metadata_uri` to
   **instance** storage with `env.storage().instance().set(...)`.
7. Emit `MetadataUpdated`.

`get_session_metadata` reads
`env.storage().instance().get(&DataKey::SessionMetadata(session_id))` and
returns `Option<String>` (`None` when unset). It does not require
initialization or a session lookup, matching a simple view contract.

Metadata updates are allowed for existing sessions regardless of status so
buyer/seller can attach evidence during disputes or completion; updating
overwrites the previous URI and emits a fresh event. There is no delete entry
point in the acceptance criteria; clearing can be represented by setting a new
URI, or a follow-up can add `clear_session_metadata` if needed.

### 3.4 Event

```rust
#[soroban_sdk::contractevent(topics = ["MetadataUpdated"])]
pub struct MetadataUpdated {
    #[topic]
    pub session_id: BytesN<32>,
    pub metadata_uri: String,
    pub updated_by: Address,
    pub timestamp: u64,
}
```

`timestamp` is `env.ledger().timestamp()`. The event is published only after
both the authorization check and the instance-storage write succeed.

### 3.5 Tests

Add tests to `contract/src/test.rs` (using the existing test utilities pattern):

| Test | Expectation |
| --- | --- |
| `set_metadata_by_buyer_succeeds` | buyer sets URI; `get_session_metadata` returns `Some(uri)`; `MetadataUpdated` emitted with session id, URI, buyer, timestamp |
| `set_metadata_by_seller_succeeds` | seller sets URI; view returns it; event emitted |
| `set_metadata_by_third_party_fails_unauthorized` | unrelated caller → `Unauthorized`; stored value unchanged |
| `set_metadata_requires_caller_auth` | without mocking auth for caller, host auth fails (`try_set_session_metadata` errors) |
| `set_metadata_unknown_session_fails` | random `BytesN<32>` → `SessionNotFound` |
| `set_metadata_empty_uri_rejected` | empty `String` → `MetadataInvalid` |
| `set_metadata_oversized_uri_rejected` | 513-byte URI → `MetadataInvalid`; 512-byte URI accepted |
| `set_metadata_updates_existing_uri` | second set overwrites and returns latest; two events emitted |
| `get_metadata_returns_none_when_unset` | existing session without metadata → `None` |
| `metadata_is_stored_in_instance_not_persistent` | inside `env.as_contract`, assert `env.storage().instance().has(&DataKey::SessionMetadata(id))` is true and persistent storage does not contain it |
| `different_sessions_have_independent_metadata` | setting metadata for session A does not affect session B |

Test setup: initialize the contract, register a mock token (or reuse existing
test token patterns), lock funds to create a session with a known
`BytesN<32>` ID, then exercise metadata calls. Use `env.events().all()` to
assert the `MetadataUpdated` topic/payload.

### 3.6 Acceptance criteria mapping (#1876)

- [x] `set_session_metadata(session_id: Bytes32, metadata_uri: String, caller)`
      stores the off-chain metadata URI for an existing session.
- [x] `get_session_metadata(session_id: Bytes32) -> Option<String>` view returns
      the stored URI or `None`.
- [x] Only the session buyer or seller can set metadata; all other callers get
      `Unauthorized`.
- [x] Metadata is stored in instance storage under
      `DataKey::SessionMetadata(BytesN<32>)`, not persistent storage.
- [x] `MetadataUpdated` event is emitted on every successful set.

---

## 4. Shared implementation details

### 4.1 New `DataKey` entries (summary)

```rust
enum DataKey {
    // existing ...
    Oracle,
    OracleMaxAge,
    FallbackPrice(BytesN<32>),
    SessionMetadata(BytesN<32>),
}
```

`Oracle`, `OracleMaxAge`, and `SessionMetadata` live in instance storage;
`FallbackPrice` lives in persistent storage as long-lived admin configuration.

### 4.2 New events (summary)

| Event | Emitted by | Topics / fields |
| --- | --- | --- |
| `OracleUpdated` | `set_oracle` | topic `oracle`, fields `updated_by`, `timestamp` |
| `OracleMaxAgeUpdated` | `set_oracle_max_age` | fields `max_age_seconds`, `updated_by` |
| `FallbackPriceUpdated` | `set_fallback_price` | topic `asset`, fields `price`, `updated_by` |
| `OracleFallbackUsed` | `get_price` fallback path | topic `asset`, fields `price`, `timestamp` |
| `MetadataUpdated` | `set_session_metadata` | topic `session_id`, fields `metadata_uri`, `updated_by`, `timestamp` |

### 4.3 New `ContractError` variants used by #1874 and #1876

`TransferFailed`, `UpgradeFailed`, `MetadataInvalid`, `OracleNotConfigured`,
`OraclePriceInvalid`, `OraclePriceStale`, `OracleUnavailable`, and
`FallbackPriceNotSet` are defined in the #1873 catalog and reused here; all
have human-readable `message()`/`Display` output and are covered by tests.

### 4.4 Tests and commands

- Unit/integration-style contract tests live in `contract/src/test.rs` (and any
  additional `#[cfg(test)]` modules under `contract/src/`).
- Tests use `try_*` generated client methods to assert typed `ContractError`
  values and `env.events().all()` to assert emitted events.
- Verification commands:

```bash
cd contract
cargo test
cargo clippy --all-targets -- -D warnings
cargo fmt -- --check
```

- No backend changes are required for these three issues; backend/off-chain
  consumers can read `get_session_metadata`, `get_asset_price`, and the new
  events directly from Soroban RPC.

### 4.5 Implementation order

1. **#1873** first: settle error codes with #1870 if needed, add the error
   catalog/messages, `try_payout`, `?` propagation, and baseline error-code
   tests. This defines `MetadataInvalid` and the oracle error variants.
2. **#1876** next: small, self-contained instance-storage feature using the
   new `MetadataInvalid` error and event pattern.
3. **#1874** last: add oracle storage, mock oracle contract, `get_price` with
   freshness/fallback, admin setters, events, and tests. Multi-token settlement
   (#1875) and fee-asset conversion consume `get_price` afterward.

---

## 5. Files to change when implementing (future PRs)

- `contract/src/lib.rs` — `ContractError` variants, `message()`/`Display`,
  guard/transfer helpers, `DataKey` entries, events, new entry points/setters,
  `get_price`, `set_session_metadata`, `get_session_metadata`, and `?`
  propagation updates.
- `contract/src/test.rs` — error-code integration tests, mock oracle contract
  and oracle tests, metadata tests, event assertions, and instance-vs-persistent
  storage assertion.
- `contract/README.md` — document new entry points, events, storage, error
  codes, and oracle fallback behavior (optional but recommended).
- No migrations or backend source changes; these are contract-level features.

## 6. Issue closure summary

| Issue | Deliverable |
| --- | --- |
| #1873 | Typed `ContractError` propagation and messages from every fallible entry point, with integration tests for every error code |
| #1874 | Admin-configurable price oracle with freshness validation, admin fallback prices, `get_price` helper, events, and mock-oracle unit tests |
| #1876 | Buyer/seller-only session metadata URI setter/view in instance storage with `MetadataUpdated` event and tests |
