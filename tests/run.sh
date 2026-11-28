#!/usr/bin/env bash
# Runs tests/test.html in headless Edge (or Chrome) and prints the results.
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
BROWSER="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
[ -x "$BROWSER" ] || BROWSER="/c/Program Files/Google/Chrome/Application/chrome.exe"
WINPATH="$(cygpath -m "$DIR/test.html" 2>/dev/null || echo "$DIR/test.html")"
OUT="$("$BROWSER" --headless=new --disable-gpu --allow-file-access-from-files --dump-dom "file:///$WINPATH" 2>/dev/null)"
echo "$OUT" | sed -n '/<pre/,/<\/pre>/p' | sed -e 's/<[^>]*>//g'
echo "$OUT" | grep -q "<title>PASS</title>"
