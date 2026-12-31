#!/bin/sh
# Never merged. eval.sh app-debug.apk app-debug-androidTest.apk OUT MODE
set -u
out=$3; mkdir -p "$out"; run() { adb shell am instrument -w -r -e class com.publikhq.soundtest.$1 com.publikhq.soundtest.test/androidx.test.runner.AndroidJUnitRunner > "$out/instrument-$(echo $1 | tr '#' '-').txt" 2>&1; }
adb shell getprop ro.product.cpu.abilist
adb install ${ABI:+--abi "$ABI"} -r -t "$1"; adb install -r -t "$2"
adb shell dumpsys package com.publikhq.soundtest > "$out/package.txt"; grep -E "primaryCpuAbi|legacyNativeLibraryDir|firstInstall" "$out/package.txt"
adb shell "run-as com.publikhq.soundtest ls -l /data/data/com.publikhq.soundtest/lib/" ; adb shell "du -sk \$(dirname \$(pm path com.publikhq.soundtest | cut -d: -f2))"
adb logcat -c
run EvalTest#readsAll
adb pull /sdcard/Android/data/com.publikhq.soundtest/files/shots "$out/shots"
run ShotsTest#readsAPicture
[ -n "${ABI:-}" ] && run StudioTest#recordsPlaysAndExports
[ -z "${ABI:-}" ] && run ShotsTest
adb logcat -d > "$out/logcat.txt"
if [ -z "${ABI:-}" ]; then
  node scripts/person.mjs "$1" "$out/person" android/app/src/androidTest/assets/own/p1080-03a.png android/app/src/androidTest/assets/own/p1080-04a.png android/app/src/androidTest/assets/own/p1080-00a.png
  adb root; sleep 3; adb wait-for-device; adb shell 'rm $(dirname $(pm path com.publikhq.soundtest | cut -d: -f2))/lib/x86_64/libmlkit_google_ocr_pipeline.so; ls $(dirname $(pm path com.publikhq.soundtest | cut -d: -f2))/lib/x86_64'
  run EvalTest#withoutTheReader
fi
grep -E "eval:|screenshot:" "$out/logcat.txt"; grep -E "FATAL|F DEBUG|BackendRegistry|TransportRuntime|DynamiteModule|GmsClient|GoogleApi|mlkit" "$out/logcat.txt" | head -60
tail -n 30 "$out"/instrument-*.txt
exit 0
