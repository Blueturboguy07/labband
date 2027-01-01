#!/bin/bash
# Test only: the build part of ios-simulator-test.sh.
set -euo pipefail
derived=ios/build-core/derived-sim; mkdir -p "$derived" build/probe
scripts/ios-core.sh aarch64-apple-ios-sim
npx cap copy ios
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$derived" CODE_SIGN_IDENTITY=- COMPILER_INDEX_STORE_ENABLE=NO build >build/probe/build.log 2>&1 || { grep -E 'error: ' build/probe/build.log | sort -u >&2; exit 1; }
