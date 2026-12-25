#!/bin/sh
# Production smoke test, isolated from the dev server: copies the app into a temp folder, builds it with
# adapter-node and checks what dev cannot show (CSRF origin check, Secure cookie, HSTS, fail-closed boot).
# Usage: sh scripts/smoke-prod.sh   (uses port 4317 and its own SQLite file; the dev server is untouched)
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
COPY=$(mktemp -d "${TMPDIR:-/tmp}/japa-prodcopy.XXXXXX")
PORT=4317
echo "building in $COPY"
cp "$ROOT/package.json" "$ROOT/vite.config.ts" "$ROOT/tsconfig.json" "$COPY/"
cp -R "$ROOT/src" "$ROOT/static" "$COPY/"
ln -s "$ROOT/node_modules" "$COPY/node_modules"
cd "$COPY"
export DATABASE_URL=./data/smoke.db RATE_LIMIT=on TIME_SCALE=1
npx vite build > build.log 2>&1 || { echo "BUILD FAILED"; tail -20 build.log; exit 1; }
echo "== boot with placeholder config must refuse:"
ORIGIN= BET_SALT=change-me PORT=$PORT node build > boot-bad.log 2>&1 &
BP=$!; sleep 4
if kill -0 $BP 2>/dev/null; then echo "FAIL: server started"; kill $BP; else grep -m3 "Refusing\|BET_SALT\|ORIGIN" boot-bad.log; fi
echo "== boot with real config:"
ORIGIN=http://localhost:$PORT BET_SALT=smoke-test-salt-0123456789 PORT=$PORT node build > boot.log 2>&1 &
SP=$!; sleep 4
B=http://localhost:$PORT
# adapter-node 6 takes the scheme from PROTOCOL_HEADER, default https (TLS at the proxy): the real self-origin is https://
SELF=https://localhost:$PORT
echo "cross-origin form POST /login: $(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Origin: https://evil.example' -H 'Content-Type: application/x-www-form-urlencoded' --data 'who=a&password=b' $B/login) (want 403)"
echo "same-origin form POST /login:  $(curl -s -o /dev/null -w '%{http_code}' -X POST -H "Origin: $SELF" -H 'Content-Type: application/x-www-form-urlencoded' --data 'who=a&password=b' $B/login) (want not 403)"
echo "no-Origin form POST /login:   $(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/x-www-form-urlencoded' --data 'who=a&password=b' $B/login) (want 403)"
echo "cross-origin POST /logout:     $(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Origin: https://evil.example' -H 'Content-Type: application/x-www-form-urlencoded' --data 'everywhere=1' $B/logout) (want 403)"
echo "headers on /:"; curl -sI $B/ | grep -i "strict-transport\|x-frame\|content-security\|nosniff" | cut -c1-90
H=smk$(date +%s | tail -c 7)
TRAITS=$(cd "$ROOT" && node --import tsx -e "import('./src/lib/game/config.ts').then(m => console.log(Object.keys(m.TRAITS).slice(0, m.TRAIT_COUNT).map(t => 'trait=' + t).join('&')))")
echo "/advertise on a fresh database: $(curl -s -o /dev/null -w '%{http_code}' $B/advertise) (want 200)"
FORM="password=smoke-pass-1&city=lagos&$TRAITS"
echo "signup with no birth year:    $(curl -s -o /dev/null -w '%{http_code}' -X POST -H "Origin: $SELF" -H 'Content-Type: application/x-www-form-urlencoded' --data "handle=${H}n&email=${H}n@example.test&$FORM" $B/signup) (want 400: production asks the age question)"
echo "signup at 13:                 $(curl -s -X POST -H "Origin: $SELF" -H 'Content-Type: application/x-www-form-urlencoded' --data "handle=${H}k&email=${H}k@example.test&$FORM&birthYear=$(( $(date -u +%Y) - 13 ))" $B/signup | grep -c '18 and over') (want 1)"
echo "signup Set-Cookie:"; curl -s -D - -o /dev/null -X POST -H "Origin: $SELF" -H 'Content-Type: application/x-www-form-urlencoded' --data "handle=$H&email=$H@example.test&$FORM&birthYear=1990" $B/signup | grep -i "set-cookie\|location" | sed 's/japa_sid=[^;]*/japa_sid=<redacted>/'
T0=$(date +%s)
kill $SP
wait $SP 2>/dev/null
echo "stopped $(( $(date +%s) - T0 )) s after SIGTERM (want a few seconds at most: the alert timer stops and the database closes)"
