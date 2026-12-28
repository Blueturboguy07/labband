#!/bin/sh
# Checks that an APK has the same native libraries for each kind of processor, and that those with 64 bits work with 16 KB memory pages
# (no phone with 32 bits has such pages). Usage: android-check-apk.sh app.apk
set -eu
sdk="${ANDROID_HOME:?}"
tools="$sdk/build-tools/$(ls "$sdk/build-tools" | sort -V | tail -1)"
"$tools/zipalign" -c -P 16 4 "$1"
dir=$(mktemp -d)
unzip -q "$1" 'lib/*' -d "$dir"
for abi in armeabi-v7a x86_64; do
  [ "$(ls "$dir/lib/$abi")" = "$(ls "$dir/lib/arm64-v8a")" ] || { echo "The libraries for $abi are not complete"; exit 1; }
done
bad=0
for lib in "$dir"/lib/*64*/*.so; do
  align=$(readelf -lW "$lib" | awk '$1 == "LOAD" { print $NF }' | sort -u | tr '\n' ' ')
  echo "${lib#"$dir"/} load alignment: $align"
  for a in $align; do [ $((a)) -ge 16384 ] || bad=1; done
done
rm -rf "$dir"
[ "$bad" = 0 ] || { echo "A library is not aligned to 16 KB"; exit 1; }
