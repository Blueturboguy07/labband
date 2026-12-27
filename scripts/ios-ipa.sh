#!/bin/bash
# Makes an .ipa. Build the web side first (npm run build). DERIVED_DATA changes the build folder.
#   ios-ipa.sh            build/LabBand.ipa, development-signed, for the phones that are registered with the team
#   ios-ipa.sh --release  build/LabBand-<version>.ipa without a profile: the installer (Iris, AltStore) signs it with the person's Apple ID
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
derived="${DERIVED_DATA:-$root/ios/build-core/derived}"
cd "$root"
[ -f dist/index.html ] || { echo "No dist/index.html. Run: npm run build" >&2; exit 1; }
version="$(node -p 'require("./package.json").version')"
scripts/ios-core.sh
npx cap copy ios
mkdir -p build "$derived"
log="$derived/ipa.log"
out="build/LabBand.ipa"
# Automatic signing through the Xcode account. An App Store Connect key does not work here.
sign=(-allowProvisioningUpdates)
if [ "${1:-}" = --release ]; then out="build/LabBand-$version.ipa"; sign=(CODE_SIGNING_ALLOWED=NO); fi
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' \
  -derivedDataPath "$derived" "${sign[@]}" MARKETING_VERSION="$version" COMPILER_INDEX_STORE_ENABLE=NO build >"$log" 2>&1 \
  || { grep -E 'error: ' "$log" | sort -u >&2; echo "Build failed. Log: $log" >&2; exit 1; }
stage="$(mktemp -d "$derived/ipa.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/Payload"
cp -R "$derived/Build/Products/Release-iphoneos/App.app" "$stage/Payload/"
app="$stage/Payload/App.app"
if [ "${1:-}" = --release ]; then
  rm -rf "$app/embedded.mobileprovision" "$app/_CodeSignature"
  for part in "$app"/Frameworks/*; do [ -e "$part" ] && codesign --force --sign - "$part"; done
  codesign --force --sign - "$app"
fi
codesign --verify --strict "$app"
# iOS 16 and 17 do not have SwiftUICore. An app that needs it closes at its start there.
! otool -L "$app/App" | grep SwiftUICore || { echo "The app needs SwiftUICore, so it does not start on iOS 16 and 17. See SceneDelegate.swift." >&2; exit 1; }
rm -f "$out"
(cd "$stage" && zip -qry "$root/$out" Payload)
ls -lh "$out"
