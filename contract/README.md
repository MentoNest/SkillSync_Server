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

## Test

```sh
cargo test
```

## Build the contract

Install the WebAssembly target if needed, then build:

```sh
rustup target add wasm32v1-none
cargo build --target wasm32v1-none --release
```

The compiled Wasm contract is written to `target/wasm32v1-none/release/skillsync_contract.wasm`.
