#!/usr/bin/env bash
# Smoke checks against a deployed stack (staging or prod), run after each deploy.
#   API_URL=https://api.example WEB_URL=https://example bash scripts/smoke.sh
set -euo pipefail
: "${API_URL:?set API_URL}" "${WEB_URL:?set WEB_URL}"

fail() { echo "::error::$1"; exit 1; }
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$@"; }

# The API is up and its dependencies answer (retry while a deploy settles).
for i in $(seq 1 30); do
  [ "$(code "$API_URL/ready")" = 200 ] && break
  [ "$i" = 30 ] && fail "API /ready never returned 200"
  sleep 10
done
echo "ok  api ready"

[ "$(code "$API_URL/v1/me")" = 401 ] || fail 'protected route did not answer 401'
echo "ok  auth guard"
[ "$(code "$API_URL/metrics")" = 404 ] || fail '/metrics is reachable without a token'
echo "ok  metrics closed"

# A guest can sign in and gets a token back.
token=$(curl -sf -X POST "$API_URL/v1/auth/guest" -H 'content-type: application/json' \
  -d '{"displayName":"Smoke test"}' | jq -r .accessToken)
[ -n "$token" ] && [ "$token" != null ] || fail 'guest sign-in failed'
echo "ok  guest sign-in"

# The web app renders and carries its security headers.
headers=$(curl -sI --max-time 15 "$WEB_URL/en")
grep -qE '^HTTP/[0-9.]+ 200' <<< "$headers" || fail "web /en did not return 200"
for h in content-security-policy strict-transport-security x-frame-options; do
  grep -qi "^$h:" <<< "$headers" || fail "web is missing $h"
done
echo "ok  web up with security headers"
echo 'smoke passed'
