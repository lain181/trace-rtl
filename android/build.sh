#!/usr/bin/env bash
# Build exactly the sibling, offline dashboard. No remote dependencies at compile time.
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
web="${TRACE_WEB_DIR:-$here/../web/dist}"
out="${TRACE_OUT:-$here/release}"
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
: "${sdk:?Set ANDROID_HOME to an Android SDK containing platform android-35 and build-tools/35.0.0}"
bt="$sdk/build-tools/${ANDROID_BUILD_TOOLS:-35.0.0}"
platform="$sdk/platforms/android-35/android.jar"
for path in "$platform" "$bt/aapt2" "$bt/d8" "$bt/zipalign" "$bt/apksigner" "$bt/core-lambda-stubs.jar" "$here/app/src/main/AndroidManifest.xml" "$web/index.html" "$web/app.js" "$web/catalog.js" "$web/core.js"; do
  [[ -f "$path" ]] || { echo "Missing required file: $path" >&2; exit 1; }
done
mkdir -p "$out"
out=$(cd "$out" && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/trace-apk.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/assets/ui" "$work/class" "$work/dex"
# No developer configs, temp files, symlinks or hidden data is staged into the APK.
python3 - "$web" "$work/assets/ui" <<'PY'
from pathlib import Path
import sys,shutil
src,dst=map(Path,sys.argv[1:])
for p in src.rglob('*'):
    rel=p.relative_to(src)
    if any(n.startswith('.') for n in rel.parts): continue
    if p.is_symlink(): raise SystemExit('Refusing to bundle symlink '+str(rel))
    if p.is_file():
        to=dst/rel; to.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,to)
PY
"$bt/aapt2" compile --dir "$here/app/src/main/res" -o "$work/res.zip"
"$bt/aapt2" link -I "$platform" --manifest "$here/app/src/main/AndroidManifest.xml" \
   --min-sdk-version 26 --target-sdk-version 35 \
   -A "$work/assets" "$work/res.zip" -o "$work/base.apk"
mapfile -t sources < <(find "$here/app/src/main/java" -name '*.java' -print | sort)
if command -v javac >/dev/null; then javac_cmd=(javac); else javac_cmd=(java -m jdk.compiler/com.sun.tools.javac.Main); fi
"${javac_cmd[@]}" -encoding UTF-8 -source 8 -target 8 -Xlint:-options \
   -bootclasspath "$platform:$bt/core-lambda-stubs.jar" -d "$work/class" "${sources[@]}"
(cd "$work/class"; zip -q -r "$work/class.jar" .)
"$bt/d8" --min-api 26 --lib "$platform" --output "$work/dex" "$work/class.jar"
(cd "$work/dex"; zip -q -0 "$work/base.apk" classes.dex)
"$bt/zipalign" -f -p 4 "$work/base.apk" "$work/aligned.apk"
# Installer is signed with a local development certificate (not Play production).
# The keystore is NEVER bundled. Use a private, persistent path to support updates.
user_state="${XDG_STATE_HOME:-$HOME/.local/state}"
ks="${TRACE_KEYSTORE:-$user_state/rtl-trace/android-debug.p12}"
passfile="${TRACE_PASSFILE:-$ks.pass}"
if [[ ! -e "$ks" ]]; then
   if [[ -n "${TRACE_EXPECTED_CERT_SHA256:-}" || -n "${TRACE_PREVIOUS_APK:-}" ]]; then
      echo 'Update needs the existing signing identity; refusing to generate replacement key.' >&2; exit 1
   fi
   mkdir -p "$(dirname "$ks")"
   [[ ! -e "$passfile" ]] || { echo 'Passfile exists without matching keystore; refusing to overwrite.' >&2; exit 1; }
   (umask 077; python3 -c 'import secrets; print(secrets.token_urlsafe(36))' > "$passfile")
   keytool -genkeypair -storetype PKCS12 -keyalg RSA -keysize 3072 -validity 3650 -alias trace-debug \
     -dname 'CN=TRACE RTL Local Debug, O=Personal Android Build' -keystore "$ks" \
     -storepass:file "$passfile" -keypass:file "$passfile" >/dev/null
   chmod 600 "$ks"
fi
[[ -r "$passfile" ]] || { echo 'Missing signing password file' >&2; exit 1; }
apk="$out/TRACE-RTL-Android.apk"
"$bt/apksigner" sign --ks "$ks" --ks-key-alias trace-debug --ks-pass "file:$passfile" --v4-signing-enabled false \
    --out "$work/TRACE-RTL-Android.apk" "$work/aligned.apk"
verify_args=()
[[ -z "${TRACE_EXPECTED_CERT_SHA256:-}" ]] || verify_args+=(--expected-signer "$TRACE_EXPECTED_CERT_SHA256")
[[ -z "${TRACE_PREVIOUS_APK:-}" ]] || verify_args+=(--previous-apk "$TRACE_PREVIOUS_APK")
python3 "$here/scripts/verify.py" "$work/TRACE-RTL-Android.apk" "$web" "$bt" --report "$work/apk-verification.json" "${verify_args[@]}"
# Promote only after full package/asset and signing verification succeeds.
# Bad input or a wrong key leaves the existing release untouched.
mv -f "$work/TRACE-RTL-Android.apk" "$apk"
mv -f "$work/apk-verification.json" "$out/apk-verification.json"
(cd "$out"; sha256sum TRACE-RTL-Android.apk > SHA256SUMS)
