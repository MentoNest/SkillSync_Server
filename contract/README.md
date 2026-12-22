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

Only the buyer or seller can open a dispute. Any caller can trigger
a refund after the 1,000-ledger completion window, with funds always
returned to the recorded buyer. The admin must authorize code replacements,
fee changes, treasury updates, duration changes and dispute resolution.
