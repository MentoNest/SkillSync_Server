# SkillSync Soroban contract

This folder contains the Rust smart-contract crate for Stellar Soroban.

## Settlement events

Subscribe to the named event topic and filter on the second topic for the
session ID. IDs retain the contract's existing Bytes encoding. Use 32-byte
IDs for new sessions. Times are ledger close timestamps in Unix seconds.

- `SessionCompleted` records the seller and completion time.
- `SessionApproved` reports the buyer, seller, gross amount, fee, net
  seller amount and approval time.
- `SessionRefunded` reports the buyer, full amount and refund time.
- `AutoRefundExecuted` follows the refund event when a completed session
  times out. It includes both completion and refund times.

The completion ledger is stored separately from the timestamp. A caller
can trigger a full refund starting 1,001 ledgers after completion.
Older completed sessions without this metadata cannot be timed out by
guessing a completion date. They retain the approval and dispute paths.

## Multi-signature administration

Initialize the admin set with `set_admins(admins, threshold)`. At least two
distinct admins and a threshold of at least two are required, and every listed
admin must authorize initialization. `initialize(admins, threshold, treasury)`
is also available when the treasury should be set during initialization.
`set_admins` leaves the treasury unset until an approved treasury proposal is
executed. The admin set is immutable after initialization.

An admin submits a proposal with
`submit_admin_proposal(caller, proposal_id, payload)`; the proposer counts as
the first approval. Other admins call
`approve_admin_proposal(caller, proposal_id)`. Proposal IDs must be the SHA-256
hash of the payload and can be obtained with `get_admin_proposal_id(payload)`.
The critical operation executes only after the configured threshold has
approved its exact payload, and each proposal can execute once.

Action payloads are bytes with these canonical formats (`||` means
concatenation):

- Fee: `fee:` || `bps` as a 4-byte big-endian unsigned integer.
- Treasury: `treasury:` || the address's Soroban string bytes.
- Upgrade: `upgrade:` || the 32-byte Wasm hash.
- Dispute resolution: `dispute:` || session ID bytes || buyer share || seller
  share, with each share encoded as a 16-byte big-endian signed integer.
- Maximum session duration: `duration:` || the duration as a 4-byte
  big-endian unsigned integer.

The contract library exposes Rust payload helpers for these formats. The
fee-manager role cannot bypass multisig approval for fee changes; treasury
changes, upgrades, duration changes and dispute resolutions are likewise
threshold-gated.

## Deadline extensions

Either buyer or seller can call
Either party can call
`propose_extension(session_id, caller, additional_ledgers)` while a session is
locked and unexpired. Only the other party can call
`accept_extension(session_id, caller)`; the new expiry is applied only after
acceptance. A proposal can be replaced only by the party who made it, and
zero-length or overflowing extensions are rejected.

## Off-chain relay webhook

The admin configures where the off-chain indexer should POST relayed events
with `set_webhook(url)`. It requires the stored admin to authorize the call.
An empty URL clears the endpoint and stops relaying. `get_webhook` returns
the current URL, and every change emits a `WebhookUpdated` event
(`url`, `updated_by`, `timestamp`) so the indexer can pick it up.

Each relayed event carries the session ID as its second topic and the
event-specific fields as structured data, which the indexer maps to a
`{ sessionId, eventType, data }` payload. The relayed event types are:

- `FundsLocked` — funds escrowed for a session.
- `SessionCompleted` — the seller marked the session complete.
- `SessionApproved` — the buyer released payment.
- `SessionRefunded` — the buyer was refunded.
- `AutoRefundExecuted` — a timed-out session was refunded automatically.
- `DisputeOpened` — a dispute was opened.
- `DisputeResolved` — a dispute was resolved by a split.

## Test

```sh
cargo test
```

## Build the contract

Use Stellar CLI 30 or newer with SDK 30. Build before running the Wasm upgrade test:

```sh
rustup target add wasm32v1-none
stellar contract build
cargo test --locked --test access upgrade_preserves -- --ignored
```

The compiled Wasm contract is written to `target/wasm32v1-none/release/skillsync_contract.wasm`.

The upgrade test appends a custom section to create a second Wasm hash
with the same interface. It checks the executable, session and configuration
at the original address and settles the existing escrow through the new code.
It does not exercise migration to an incompatible schema.

Only the buyer or seller can open a dispute. Any caller can trigger a refund
after the 1,000-ledger completion window, with funds always returned to the
recorded buyer. Code replacements, fee changes, treasury updates, duration
changes and dispute resolutions require threshold-approved admin proposals.
