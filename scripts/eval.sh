#!/bin/sh
# Never merged. eval.sh app-debug.apk app-debug-androidTest.apk OUT MODE
set -u
out=$3; mkdir -p "$out"; run() { timeout "${2:-300}" adb shell am instrument -w -r -e class com.publikhq.soundtest.$1 com.publikhq.soundtest.test/androidx.test.runner.AndroidJUnitRunner > "$out/instrument-$(echo $1 | tr '#' '-').txt" 2>&1; }
adb shell getprop ro.product.cpu.abilist
adb install ${ABI:+--abi "$ABI"} -r -t "$1"; adb install -r -t "$2"
adb shell dumpsys package com.publikhq.soundtest > "$out/package.txt"; grep -E "primaryCpuAbi|legacyNativeLibraryDir|firstInstall" "$out/package.txt"
adb logcat -c
if [ -n "${ABI:-}" ]; then
  run ShotsTest#readsAPicture; run StudioTest#recordsPlaysAndExports; run EvalTest#readsAll 900
  adb pull /sdcard/Android/data/com.publikhq.soundtest/files/shots "$out/shots"
else
  node scripts/person.mjs "$1" "$out/person" android/app/src/androidTest/assets/own/p1080-03a.png android/app/src/androidTest/assets/own/p1080-04a.png android/app/src/androidTest/assets/own/p1080-00a.png
fi
adb logcat -d > "$out/logcat.txt"
grep -E "eval:|screenshot:" "$out/logcat.txt"; grep -E "FATAL|F DEBUG|ndk_translation|berberis" "$out/logcat.txt" | head -40
tail -n 30 "$out"/instrument-*.txt
exit 0
