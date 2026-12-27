#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
if command -v javac >/dev/null; then c=(javac);else c=(java -m jdk.compiler/com.sun.tools.javac.Main);fi
"${c[@]}" -encoding UTF-8 -d "$tmp" "$here/app/src/main/java/dev/rtlpath/tracker/LinkPolicy.java" "$here/tests/LinkPolicyTest.java"
java -cp "$tmp" dev.rtlpath.tracker.LinkPolicyTest
