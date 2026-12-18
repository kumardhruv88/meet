#!/usr/bin/env bash
# report.sh <label> <command…>: runs the command, and on failure turns the end
# of its output (and the API log) into a GitHub annotation, readable without
# downloading logs.
set -uo pipefail
label=$1; shift
"$@" 2>&1 | tee "$label.log"
code=${PIPESTATUS[0]}
if [ "$code" -ne 0 ]; then
  # Crossed thresholds and custom metrics first, then the end of the output.
  key=$(grep -E '✗|chat_|ws_connected|http_req_duration\{' "$label.log" | head -n 15 | tr '\n' ' ')
  tail_out="$key | $(grep -v '^\s*$' "$label.log" | tail -n 12 | tr '\n' ' ')"
  tail_out=${tail_out:0:3500}
  echo "::error title=$label failed ($code)::$tail_out"
  [ -f api.log ] && echo "::warning title=api.log::$(grep -iE 'error|warn' api.log | tail -n 10 | tr '\n' ' ' | cut -c1-2000)"
fi
exit "$code"
