#!/bin/sh
# Never merged. eval.sh app-debug.apk app-debug-androidTest.apk OUT
set -u
out=$3; mkdir -p "$out"; run() { timeout 300 adb shell am instrument -w -r -e class com.publikhq.soundtest.$1 com.publikhq.soundtest.test/androidx.test.runner.AndroidJUnitRunner > "$out/instrument-${2:-x86}-$(echo $1 | tr '#' '-').txt" 2>&1; }
adb shell getprop ro.product.cpu.abilist; adb shell getconf PAGE_SIZE
adb logcat -G 16M; adb logcat -c
if [ -n "${ARM:-}" ]; then
  adb install --abi "$ARM" -r -t "$1"; adb install -r -t "$2"; adb shell dumpsys package com.publikhq.soundtest | grep primaryCpuAbi
  run ShotsTest#readsAPicture arm; run StudioTest#recordsPlaysAndExports arm
  adb uninstall com.publikhq.soundtest
fi
adb install -r -t "$1"; adb install -r -t "$2"
run ShotsTest
adb logcat -d | grep -v StudioPlugin | grep -vE 'Console.*(live|callbacks)' > "$out/logcat-tests.txt"; adb logcat -c
[ -n "${ARM:-}" ] || timeout 900 node scripts/person.mjs "$1" "$out/person" android/app/src/androidTest/assets/own/p1080-03a.png android/app/src/androidTest/assets/own/p1080-04a.png android/app/src/androidTest/assets/own/p1080-00a.png
adb logcat -d | grep -v StudioPlugin | grep -vE 'Console.*(live|callbacks)' > "$out/logcat.txt"
grep -hE "screenshot:" "$out"/logcat*.txt; grep -hE "FATAL|F DEBUG|16 ?KB" "$out"/logcat*.txt | head -40
tail -n 12 "$out"/instrument-*.txt
exit 0
