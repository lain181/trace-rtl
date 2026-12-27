#!/usr/bin/env bash
# Builds ONLY a separate instrumentation package. Never bundled in the user APK.
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")"&&pwd); sdk="${ANDROID_HOME:?}"; bt="$sdk/build-tools/${ANDROID_BUILD_TOOLS:-35.0.0}"; plat="$sdk/platforms/android-35/android.jar"; tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
out="${1:?Usage: build-test.sh /path/to/trace-smoke.apk}"; mkdir -p "$(dirname "$out")" "$tmp/c" "$tmp/d"; out=$(realpath -m "$out")
key="${TRACE_KEYSTORE:-${XDG_STATE_HOME:-$HOME/.local/state}/rtl-trace/android-debug.p12}"; pass="${TRACE_PASSFILE:-$key.pass}"
test -r "$key" && test -r "$pass" || { echo 'Build the real app first, using same signing key.' >&2; exit 1; }
"$bt/aapt2" link -I "$plat" --manifest "$here/AndroidManifest.xml" -o "$tmp/base.apk"
if command -v javac >/dev/null;then cc=(javac);else cc=(java -m jdk.compiler/com.sun.tools.javac.Main);fi
"${cc[@]}" -encoding UTF-8 -source 8 -target 8 -Xlint:-options -bootclasspath "$plat:$bt/core-lambda-stubs.jar" -d "$tmp/c" "$here/TraceSmoke.java"
(cd "$tmp/c";zip -qr "$tmp/c.jar" .)
"$bt/d8" --min-api 29 --lib "$plat" --output "$tmp/d" "$tmp/c.jar"
(cd "$tmp/d";zip -q -0 "$tmp/base.apk" classes.dex)
"$bt/zipalign" -f -p 4 "$tmp/base.apk" "$tmp/aligned.apk"
"$bt/apksigner" sign --ks "$key" --ks-key-alias trace-debug --ks-pass "file:$pass" --v4-signing-enabled false --out "$out" "$tmp/aligned.apk"
"$bt/apksigner" verify "$out"; echo "$out"
