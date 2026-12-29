#!/usr/bin/env bash
# smoke.sh <origin> <environment>: waits up to about 90 seconds for a healthy API and the home page.
set -euo pipefail

origin=$1
environment=$2

for _ in $(seq "${SMOKE_TRIES:-18}"); do
  if body=$(curl --fail --silent --show-error --max-time 10 "$origin/api/health") &&
    jq --exit-status --arg env "$environment" '.status == "ok" and .environment == $env' <<<"$body" &&
    page=$(curl --fail --silent --show-error --max-time 10 "$origin/") &&
    grep --quiet 'id="root"' <<<"$page"; then
    echo "$origin is healthy"
    exit 0
  fi
  sleep 5
done

echo "::error::$origin did not serve the home page and a healthy $environment API"
exit 1
