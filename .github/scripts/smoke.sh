#!/usr/bin/env bash
# smoke.sh <origin> <environment>: waits up to about 90 seconds for a healthy answer.
set -euo pipefail

origin=$1
environment=$2

for _ in $(seq "${SMOKE_TRIES:-18}"); do
  if body=$(curl --fail --silent --show-error --max-time 10 "$origin/api/health") &&
    jq --exit-status --arg env "$environment" '.status == "ok" and .environment == $env' <<<"$body"; then
    echo "$origin is healthy"
    exit 0
  fi
  sleep 5
done

echo "::error::$origin/api/health did not report a healthy $environment"
exit 1
