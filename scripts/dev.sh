#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

state=tmp/dev
names=(api web mailpit)
mailpit_url=http://localhost:8025

port() {
  case $1 in
    api) echo 8787 ;;
    web) echo 5173 ;;
  esac
}

url() {
  case $1 in
    api) echo http://localhost:8787/api/health ;;
    web) echo http://localhost:5173/ ;;
    mailpit) echo "$mailpit_url/api/v1/info" ;;
  esac
}

group() {
  local pid
  pid=$(cat "$state/$1.pid" 2>/dev/null) || return 1
  [[ -n $pid && $(ps -o command= -p "$pid") == *"dev-server-$1"* ]] && echo "$pid"
}

stop() {
  local name pid
  for name in "${names[@]}"; do
    if pid=$(group "$name"); then
      kill -TERM -- "-$pid" 2>/dev/null || true
      for _ in {1..20}; do
        kill -0 -- "-$pid" 2>/dev/null || break
        sleep 0.25
      done
      kill -KILL -- "-$pid" 2>/dev/null || true
      echo "Stopped $name"
    elif [[ $name != mailpit ]]; then
      echo "$name is not running"
    fi
    rm -f "$state/$name.pid"
  done
}

# Job control gives each server its own process group, so stop also reaches workerd.
launch() {
  local name=$1 dir=$1
  shift
  [[ -d $dir ]] || dir=.
  set -m
  (cd "$dir" && exec bash -c '"$@"; exit $?' "dev-server-$name" "$@") \
    </dev/null >"$state/$name.log" 2>&1 &
  echo $! >"$state/$name.pid"
  set +m
}

wait_for() {
  local name=$1
  for _ in {1..120}; do
    group "$name" >/dev/null || break
    curl --fail --silent --max-time 5 --output /dev/null "$(url "$name")" && return
    sleep 0.5
  done
  echo "$name did not start. Last lines of $state/$name.log:" >&2
  tail -n 20 "$state/$name.log" >&2
  stop
  exit 1
}

prepare() {
  local name
  for name in "${names[@]}"; do
    if group "$name" >/dev/null; then
      echo "$name is already running. Run make stop first." >&2
      exit 1
    fi
  done
  for name in "$@"; do
    if lsof -nP -iTCP:"$(port "$name")" -sTCP:LISTEN >/dev/null; then
      echo "Port $(port "$name") is already in use, so $name cannot start." >&2
      exit 1
    fi
  done

  mkdir -p "$state"
  rm -f "$state"/*.log
}

mailpit_answers() {
  curl --fail --silent --max-time 2 "$(url mailpit)" 2>/dev/null | grep -q '"Version"'
}

start_mailpit() {
  if mailpit_answers; then
    echo "Using the Mailpit that is already running"
  elif ! command -v mailpit >/dev/null; then
    echo "Mailpit is not installed, so emails are only logged. To see them: brew install mailpit"
    return 1
  elif lsof -nP -iTCP:8025 -sTCP:LISTEN >/dev/null; then
    echo "Port 8025 is in use, so Mailpit cannot start and emails are only logged."
    return 1
  else
    launch mailpit mailpit --listen localhost:8025 --smtp localhost:0 --disable-version-check
    for _ in {1..20}; do
      mailpit_answers && return
      sleep 0.25
    done
    echo "Mailpit did not start, so emails are only logged. See $state/mailpit.log."
    return 1
  fi
}

start() {
  local api_options=() inbox=
  prepare api web
  (cd api && uv sync --quiet && pnpm install --silent)
  (cd web && pnpm install --silent)
  [[ -d web/dist ]] || (cd web && pnpm build)
  (cd api && CI=true pnpm exec wrangler d1 migrations apply DB --local)

  if start_mailpit; then
    inbox=$mailpit_url
    api_options=(--var "MAILPIT_URL:$mailpit_url")
  fi
  # macOS has Bash 3.2, where an empty array counts as unset.
  launch api uv run pywrangler dev ${api_options[@]+"${api_options[@]}"}
  launch web pnpm dev
  wait_for api
  wait_for web
  echo "App: http://localhost:5173"
  echo "API: http://localhost:8787/api/docs"
  [[ -z $inbox ]] || echo "Emails: $inbox"
  echo "Follow the logs with make logs. Stop everything with make stop."
}

start_mock() {
  prepare web
  (cd web && pnpm install --silent)

  launch web pnpm dev:mock
  wait_for web
  echo "App with mocked API responses: http://localhost:5173"
  echo "Follow the log with make logs. Stop it with make stop."
}

case ${1:-} in
  start) start ;;
  start-mock) start_mock ;;
  stop) stop ;;
  logs) tail -n 20 -F "$state"/*.log ;;
  *)
    echo "Usage: dev.sh start|start-mock|stop|logs" >&2
    exit 2
    ;;
esac
