# SkillSync Soroban contract

This folder contains the Rust smart-contract crate for Stellar Soroban.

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
