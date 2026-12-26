#!/bin/bash
# Runs the debug app on an iPhone simulator: first the self test of the sound part, then the first page.
# Build the web side first (npm run build). Text and pictures go to build/simulator.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
derived="${DERIVED_DATA:-$root/ios/build-core/derived-sim}"
out="$root/build/simulator"
cd "$root"
mkdir -p "$out" "$derived"
[ -f dist/index.html ] || { echo "No dist/index.html. Run: npm run build" >&2; exit 1; }
scripts/ios-core.sh aarch64-apple-ios-sim
npx cap copy ios
# Signed without an account ("-"). Without a signature the Keychain refuses the app (-34018), and the first page shows only that.
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$derived" CODE_SIGN_IDENTITY=- COMPILER_INDEX_STORE_ENABLE=NO build >"$out/build.log" 2>&1 \
  || { grep -E 'error: ' "$out/build.log" | sort -u >&2; exit 1; }
app="$derived/Build/Products/Debug-iphonesimulator/App.app"
bundle="$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Info.plist")"
phone="$(xcrun simctl list devices available -j | python3 -c '
import json, sys
print(next(d["udid"] for r, ds in sorted(json.load(sys.stdin)["devices"].items(), reverse=True) if "iOS" in r for d in ds if d["name"].startswith("iPhone")))')"
xcrun simctl boot "$phone" 2>/dev/null || true
xcrun simctl bootstatus "$phone" -b
xcrun simctl install "$phone" "$app"
# The self test ends the app by itself. The timer stops a test that hangs.
xcrun simctl launch --console "$phone" "$bundle" -selftest >"$out/selftest.txt" 2>&1 & test=$!
( sleep 300; kill "$test" 2>/dev/null ) & timer=$!
wait "$test" || true
kill "$timer" 2>/dev/null || true
cat "$out/selftest.txt"
grep -q 'SELFTEST PASS' "$out/selftest.txt"
xcrun simctl launch "$phone" "$bundle"
sleep 25 # a cold simulator is slow
xcrun simctl io "$phone" screenshot "$out/first-page.png"
# The app must still run after it opened.
xcrun simctl spawn "$phone" launchctl list | grep "$bundle"
