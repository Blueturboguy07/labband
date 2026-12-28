#!/bin/sh
# Builds the Rust core as a static library for each Rust target in the arguments.
# A static library needs no Android linker. The C compiler of the NDK builds LAME and libvorbis (native/core/build.rs).
set -eu
cd "$(dirname "$0")/../native/core"
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
# The version of android/app/build.gradle, else the newest one: Gradle can fetch its own only after this step.
ndk="$sdk/ndk/29.0.14206865"
[ -d "$ndk" ] || ndk="$(ls -d "$sdk"/ndk/* 2>/dev/null | sort -V | tail -1)"
[ -d "$ndk" ] || { echo "No Android NDK in $sdk/ndk" >&2; exit 1; }
bin="$(ls -d "$ndk"/toolchains/llvm/prebuilt/*/bin | head -1)"
export AR="$bin/llvm-ar"
export CC_aarch64_linux_android="$bin/aarch64-linux-android26-clang"
export CC_thumbv7neon_linux_androideabi="$bin/armv7a-linux-androideabi26-clang"
export CC_x86_64_linux_android="$bin/x86_64-linux-android26-clang"
for target in "$@"; do
  rustup target list --installed | grep -qx "$target" || rustup target add "$target"
  CARGO_TARGET_DIR=target cargo build --release --locked --lib --target "$target"
done
