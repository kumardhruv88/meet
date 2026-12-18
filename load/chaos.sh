#!/usr/bin/env bash
# Chaos drills through Toxiproxy (docs/14 §5): slow and cut Redis and Postgres
# under the running API, check /ready reports it, then check it recovers.
# Expects proxies named "redis" and "postgres" on $TOXIPROXY (CI sets them up).
set -euo pipefail

TOXIPROXY=${TOXIPROXY:-http://localhost:8474}
API=${API_URL:-http://localhost:4000}

ready() { curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$API/ready" || echo 000; }

wait_for() { # wait_for <code> <seconds> <label>
  for _ in $(seq 1 "$2"); do
    [ "$(ready)" = "$1" ] && { echo "ok   $3 → /ready $1"; return 0; }
    sleep 1
  done
  echo "FAIL $3: /ready never returned $1 (last $(ready))"
  exit 1
}

toxic() { # toxic <proxy> <json>
  curl -sf -X POST "$TOXIPROXY/proxies/$1/toxics" -H 'content-type: application/json' -d "$2" > /dev/null
}
clear_toxics() {
  for name in $(curl -sf "$TOXIPROXY/proxies/$1/toxics" | jq -r '.[].name'); do
    curl -sf -X DELETE "$TOXIPROXY/proxies/$1/toxics/$name" > /dev/null
  done
}
enable() { curl -sf -X POST "$TOXIPROXY/proxies/$1" -H 'content-type: application/json' -d "{\"enabled\":$2}" > /dev/null; }

wait_for 200 30 'baseline'

for dep in redis postgres; do
  # 200 ms ± 50 ms each way: slower, but still ready.
  toxic "$dep" '{"name":"lag","type":"latency","stream":"downstream","attributes":{"latency":200,"jitter":50}}'
  wait_for 200 15 "$dep +200ms latency"
  start=$(date +%s%3N); curl -sf -o /dev/null "$API/ready"; echo "     /ready took $(( $(date +%s%3N) - start )) ms"
  clear_toxics "$dep"

  # Cut it: readiness must fail so the load balancer stops sending traffic…
  enable "$dep" false
  wait_for 503 30 "$dep down"
  # …and come back on its own once the dependency returns, without a restart.
  enable "$dep" true
  wait_for 200 60 "$dep restored"
done

# Half-open connection: data stops but the socket stays up (the nastiest case).
toxic redis '{"name":"stall","type":"timeout","stream":"downstream","attributes":{"timeout":0}}'
wait_for 503 30 'redis stalled'
clear_toxics redis
wait_for 200 60 'redis unstalled'

echo 'chaos drills passed'
