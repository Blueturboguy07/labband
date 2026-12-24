#!/bin/bash
# Builds the Rust sound core as a static library for the Xcode project.
#   scripts/ios-core.sh                        iPhone
#   scripts/ios-core.sh aarch64-apple-ios-sim  simulator on an Apple silicon Mac
# Result: ios/build-core/<iphoneos|iphonesimulator>/libstudio_core.a (not in git).
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
target="${1:-aarch64-apple-ios}"
case "$target" in
  aarch64-apple-ios) platform=iphoneos ;;
  aarch64-apple-ios-sim) platform=iphonesimulator ;;
  *) echo "Unknown target: $target" >&2; exit 2 ;;
esac
export IPHONEOS_DEPLOYMENT_TARGET=16.0
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$root/ios/build-core/target}"
cargo rustc --manifest-path "$root/native/core/Cargo.toml" --lib --release --locked --target "$target" --crate-type staticlib
mkdir -p "$root/ios/build-core/$platform"
cp "$CARGO_TARGET_DIR/$target/release/libstudio_core.a" "$root/ios/build-core/$platform/"
ls -lh "$root/ios/build-core/$platform/libstudio_core.a"
