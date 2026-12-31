#!/bin/sh
# Installs the two debug APKs on the running emulator and runs the instrumentation tests.
# Then it opens the release APK and checks that the first screen shows. At last it brings a film with the photo picker (pick-film-check.mjs) and goes through Video Mix (video-mix-check.mjs).
# Usage: android-emulator-test.sh app-debug.apk app-debug-androidTest.apk [app-release.apk]
set -eu
# ABI=armeabi-v7a = the library for phones with 32 bits. The emulator must be able to translate it.
[ -z "${ABI:-}" ] || adb shell getprop ro.product.cpu.abilist
# CLASSES="SoundTest" = only these tests.
CLASSES=${CLASSES:-StudioTest BadPhoneTest ImportTest SoundTest SilentTest CameraTest FilmTest MidiTest ShotsTest}
adb install ${ABI:+--abi "$ABI"} -r -t "$1"
adb shell dumpsys package com.publikhq.soundtest | grep primaryCpuAbi
adb install -r -t "$2"
adb logcat -c
# Each class in its own process: the bad-phone tests leave the sound switched on, and then the next test misses its first start.
for class in $CLASSES; do
  adb shell am instrument -w -r -e class com.publikhq.soundtest.$class com.publikhq.soundtest.test/androidx.test.runner.AndroidJUnitRunner > instrument-$class.txt 2>&1 || true
done
cat instrument-*.txt > instrument.txt
# The pictures and the video of CameraTest.
adb pull /sdcard/Android/data/com.publikhq.soundtest/files/shots shots || true
adb logcat -d > logcat.txt
cat instrument.txt
echo "---- values from the tests"
grep -E "StudioTest|MidiTest|Studio  |FATAL|F DEBUG" logcat.txt || true
# `am instrument` ends with 0 even when a test fails.
for class in $CLASSES; do grep -q "^OK (" instrument-$class.txt; done
[ -f "${3:-}" ] || exit 0
adb uninstall com.publikhq.soundtest
adb install ${ABI:+--abi "$ABI"} "$3"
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
adb uninstall com.publikhq.soundtest
picked=0
node scripts/pick-film-check.mjs "$1" android/app/src/androidTest/assets/import/film-bframes.mp4 video-mix || picked=1
adb uninstall com.publikhq.soundtest
node scripts/video-mix-check.mjs "$1" video-mix
exit $picked
