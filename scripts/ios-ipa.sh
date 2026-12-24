#!/bin/bash
# Makes a development-signed build/SoundTest.ipa for the phones that are registered with the team.
# Build the web side first (npm run build). DERIVED_DATA changes the build folder.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
derived="${DERIVED_DATA:-$root/ios/build-core/derived}"
cd "$root"
[ -f dist/index.html ] || { echo "No dist/index.html. Run: npm run build" >&2; exit 1; }
scripts/ios-core.sh
npx cap copy ios
mkdir -p build "$derived"
log="$derived/ipa.log"
# Automatic signing through the Xcode account. An App Store Connect key does not work here.
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' \
  -derivedDataPath "$derived" -allowProvisioningUpdates COMPILER_INDEX_STORE_ENABLE=NO build >"$log" 2>&1 \
  || { grep -E 'error: ' "$log" | sort -u >&2; echo "Build failed. Log: $log" >&2; exit 1; }
app="$derived/Build/Products/Release-iphoneos/App.app"
codesign --verify --strict "$app"
stage="$(mktemp -d "$derived/ipa.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/Payload"
cp -R "$app" "$stage/Payload/"
rm -f build/SoundTest.ipa
(cd "$stage" && zip -qry "$root/build/SoundTest.ipa" Payload)
ls -lh build/SoundTest.ipa
