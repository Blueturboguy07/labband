#!/bin/sh
# Installs the two debug APKs on the running emulator and runs the instrumentation tests.
# Then it opens the release APK and checks that the first screen shows.
# Usage: android-emulator-test.sh app-debug.apk app-debug-androidTest.apk [app-release.apk]
set -eu
# CLASSES="SoundTest" = only these tests.
CLASSES=${CLASSES:-StudioTest BadPhoneTest SoundTest}
adb install -r -t "$1"
adb install -r -t "$2"
adb logcat -c
if command -v parecord > /dev/null; then parecord -d phone.monitor --file-format=wav phone.wav & LISTEN=$!; fi
# Each class in its own process: the bad-phone tests leave the sound switched on, and then the next test misses its first start.
for class in $CLASSES; do
  adb shell am instrument -w -r -e class com.publikhq.soundtest.$class com.publikhq.soundtest.test/androidx.test.runner.AndroidJUnitRunner > instrument-$class.txt 2>&1 || true
done
cat instrument-*.txt > instrument.txt
adb logcat -d > logcat.txt
# The sound that the computer of the emulator got: the fast way of Android 9 does not pass the meter of the phone.
if [ -n "${LISTEN:-}" ]; then
  kill -INT $LISTEN; sleep 1
  ffmpeg -hide_banner -nostats -i phone.wav -af silencedetect=n=-45dB:d=0.4,volumedetect -f null - 2>&1 | grep -E "Duration|silence_(start|end)|_volume" | tee phone.txt
fi
cat instrument.txt
echo "---- values from the tests"
grep -E "StudioTest|Studio  |FATAL|F DEBUG" logcat.txt || true
# `am instrument` ends with 0 even when a test fails.
for class in $CLASSES; do grep -q "^OK (" instrument-$class.txt; done
[ -f "${3:-}" ] || exit 0
adb uninstall com.publikhq.soundtest
adb install "$3"
adb logcat -c
adb shell am start -W -n com.publikhq.soundtest/.MainActivity
sleep 15
adb exec-out screencap -p > release.png
# The first reading of a web page can be empty, and a slow computer can stop the reading.
for i in 1 2 3 4 5; do
  adb shell uiautomator dump /sdcard/w.xml >/dev/null || true; adb shell cat /sdcard/w.xml > release.txt || true; echo
  grep -q "Sign in with publik" release.txt && break
  sleep 3
done
adb logcat -d | grep -E "FATAL|AndroidRuntime|Capacitor/Console" | tail -20 || true
adb shell pidof com.publikhq.soundtest
grep -q "LabBand" release.txt
# The sign-in page of publik opens inside the app.
at=$(grep -o 'text="Sign in with publik"[^>]*' release.txt | grep -o 'bounds="[^"]*"' | tail -1 | tr -c '0-9' ' ' | awk '{ print int(($1 + $3) / 2), int(($2 + $4) / 2) }')
[ -n "$at" ] || exit 1
adb shell input tap $at
sleep 12
adb exec-out screencap -p > signin.png
adb shell pidof com.publikhq.soundtest
