#!/bin/bash
# Runs the debug app on an iPhone simulator: first the self test of the sound part, then the first page.
# Build the web side first (npm run build). Text and pictures go to build/simulator.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
derived="${DERIVED_DATA:-$root/ios/build-core/derived-sim}"
out="$root/build/simulator"
cd "$root"
mkdir -p "$out" "$derived"
# APP=<App.app>: tests this ready app and builds nothing. IOS=<16>: a simulator with this version, not the newest one.
app="${APP:-}"
if [ -z "$app" ]; then
  [ -f dist/index.html ] || { echo "No dist/index.html. Run: npm run build" >&2; exit 1; }
  scripts/ios-core.sh aarch64-apple-ios-sim
  npx cap copy ios
  # Signed without an account ("-"). Without a signature the Keychain refuses the app (-34018), and the first page shows only that.
  xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath "$derived" CODE_SIGN_IDENTITY=- COMPILER_INDEX_STORE_ENABLE=NO build >"$out/build.log" 2>&1 \
    || { grep -E 'error: ' "$out/build.log" | sort -u >&2; exit 1; }
  app="$derived/Build/Products/Debug-iphonesimulator/App.app"
fi
bundle="$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Info.plist")"
phone="$(xcrun simctl list devices available -j | python3 -c '
import json, re, sys
found = [(tuple(map(int, re.findall(r"\d+", r.split("iOS-")[1]))), d["udid"]) for r, ds in json.load(sys.stdin)["devices"].items() if "iOS-" in r for d in ds if d["name"].startswith("iPhone")]
print(next(u for v, u in sorted(found, reverse=True, key=lambda f: f[0]) if sys.argv[1] in ("", str(v[0]))))' "${IOS:-}")"
xcrun simctl boot "$phone" 2>/dev/null || true
xcrun simctl bootstatus "$phone" -b
xcrun simctl install "$phone" "$app"
xcrun simctl privacy "$phone" grant photos-add "$bundle"
# A test ends the app by itself. The timer stops a test that hangs. $1 = the file for its text, then the launch arguments.
test_app() {
  local text="$out/$1" taken=" " trips=0 test timer name
  shift
  # The app writes pictures of its films to $PICTURES and reads two small films from $FILMS: an app of the simulator can use the disk of the Mac.
  SIMCTL_CHILD_PICTURES="$out" SIMCTL_CHILD_FILMS="$root/ios/test-films" xcrun simctl launch --console "$phone" "$bundle" "$@" >"$text" 2>&1 & test=$!
  ( sleep 1200; kill "$test" 2>/dev/null ) & timer=$!
  # The test waits at each line "PICTURE <name>".
  while kill -0 "$test" 2>/dev/null; do
    # LC_ALL=C: a line of the system can hold bytes that are no text.
    for name in $(LC_ALL=C sed -n 's/^PICTURE //p' "$text"); do
      case "$taken" in *" $name "*) ;; *) taken="$taken$name "; xcrun simctl io "$phone" screenshot "$out/$name.png" 2>/dev/null || true ;; esac
    done
    # The test waits at a line "AWAY": another app comes to the front, then this one again. It does not start new.
    if [ "$(LC_ALL=C grep -ac '^AWAY' "$text")" -gt "$trips" ]; then
      trips=$((trips + 1))
      xcrun simctl launch "$phone" com.apple.Preferences >/dev/null || true
      sleep 8
      xcrun simctl launch "$phone" "$bundle" >/dev/null || true
    fi
    sleep 0.5
  done
  wait "$test" || true
  kill "$timer" 2>/dev/null || true
}
test_app selftest.txt -selftest -photos
cat "$out/selftest.txt"
grep -q 'SELFTEST PASS' "$out/selftest.txt"
# The saved video is in the photos of the simulator.
size="$(LC_ALL=C sed -n 's/^SAVED //p' "$out/selftest.txt")"
photos="$HOME/Library/Developer/CoreSimulator/Devices/$phone/data/Media/DCIM"
find "$photos" -type f -exec stat -f '%z %N' {} \; | tee "$out/photos.txt" | grep -i "^$size .*\.mp4$" || { echo "The video is not in the photos" >&2; exit 1; }
# Video Mix on the real page. It opens Settings at a line AWAY, and the first start of Settings takes minutes on iOS 16: so that start is here.
xcrun simctl launch "$phone" com.apple.Preferences >/dev/null || true
sleep 8
test_app pagetest.txt -page-test
LC_ALL=C grep -av '^⚡️' "$out/pagetest.txt" | LC_ALL=C grep -aE '^(ok|FAIL|PAGETEST|PICTURE|AWAY)|error|Error' | head -200 || true
LC_ALL=C grep -aq 'PAGETEST PASS' "$out/pagetest.txt"
xcrun simctl launch "$phone" "$bundle"
sleep 25 # a cold simulator is slow
xcrun simctl io "$phone" screenshot "$out/first-page.png"
# The app must still run after it opened.
xcrun simctl spawn "$phone" launchctl list | grep "$bundle"
