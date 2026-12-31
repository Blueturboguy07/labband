#!/bin/sh
# The tests that go to real phones, on the running emulator, in one process as in Test Lab.
# Usage: phone-tests.sh app-debug.apk app-debug-androidTest.apk
set -eu
P=com.publikhq.soundtest
adb install -r -t "$1"
adb install -r -t "$2"
adb logcat -c
adb shell am instrument -w -r -e class "$P.PhoneTimeTest,$P.SoundTest#everySoundLeavesThePhone,$P.StudioTest#recordsPlaysAndExports,$P.BadPhoneTest#safeModeOpensThePlainWay" $P.test/androidx.test.runner.AndroidJUnitRunner > instrument.txt 2>&1 || true
adb pull /data/local/tmp/takes takes || true
adb logcat -d > logcat.txt
cat instrument.txt
grep -E "PhoneTime|FATAL" logcat.txt || true
grep -q "^OK (" instrument.txt
