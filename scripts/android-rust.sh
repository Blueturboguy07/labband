#!/bin/sh
# Builds the Rust core as a static library for each Rust target in the arguments.
# A static library needs no Android linker, so the NDK is not used here.
set -eu
cd "$(dirname "$0")/../native/core"
for target in "$@"; do
  rustup target list --installed | grep -qx "$target" || rustup target add "$target"
  CARGO_TARGET_DIR=target cargo build --release --locked --lib --target "$target"
done
