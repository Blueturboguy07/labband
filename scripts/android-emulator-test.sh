#!/bin/sh
# Installs the two debug APKs on the running emulator and runs the instrumentation tests.
# Usage: android-emulator-test.sh app-debug.apk app-debug-androidTest.apk
set -eu
adb install -r -t "$1"
adb install -r -t "$2"
adb logcat -c
adb shell am instrument -w -r com.publikhq.soundtest.test/androidx.test.runner.AndroidJUnitRunner > instrument.txt 2>&1 || true
adb logcat -d > logcat.txt
cat instrument.txt
echo "---- values from the tests"
grep -E "StudioTest|Studio  |FATAL|F DEBUG" logcat.txt || true
# `am instrument` ends with 0 even when a test fails.
grep -q "^OK (" instrument.txt
