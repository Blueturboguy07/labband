#!/bin/sh
# Checks that each native library in an APK works with 16 KB memory pages. Usage: android-check-apk.sh app.apk
set -eu
sdk="${ANDROID_HOME:?}"
tools="$sdk/build-tools/$(ls "$sdk/build-tools" | sort -V | tail -1)"
"$tools/zipalign" -c -P 16 4 "$1"
dir=$(mktemp -d)
unzip -q "$1" 'lib/*' -d "$dir"
bad=0
for lib in "$dir"/lib/*/*.so; do
  align=$(readelf -lW "$lib" | awk '$1 == "LOAD" { print $NF }' | sort -u | tr '\n' ' ')
  echo "${lib#"$dir"/} load alignment: $align"
  for a in $align; do [ $((a)) -ge 16384 ] || bad=1; done
done
rm -rf "$dir"
[ "$bad" = 0 ] || { echo "A library is not aligned to 16 KB"; exit 1; }
