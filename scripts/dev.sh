#!/usr/bin/env bash
# dev.sh start|start-mock|stop|logs: runs the local API and web servers in the background.
set -euo pipefail
cd "$(dirname "$0")/.."

state=tmp/dev
names=(api web)

port() { [[ $1 == api ]] && echo 8787 || echo 5173; }
url() { [[ $1 == api ]] && echo http://localhost:8787/api/health || echo http://localhost:5173/; }

# Prints the server's process group, but only if it is still the one we started.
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
    else
      echo "$name is not running"
    fi
    rm -f "$state/$name.pid"
  done
}

# Job control gives each server its own process group, so stop also reaches workerd.
launch() {
  local name=$1
  shift
  set -m
  (cd "$name" && exec bash -c '"$@"; exit $?' "dev-server-$name" "$@") \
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

start() {
  prepare api web
  (cd api && uv sync --quiet && pnpm install --silent)
  (cd web && pnpm install --silent)
  [[ -d web/dist ]] || (cd web && pnpm build)

  launch api uv run pywrangler dev
  launch web pnpm dev
  wait_for api
  wait_for web
  echo "App: http://localhost:5173"
  echo "API: http://localhost:8787/api/docs"
  echo "Follow the logs with make logs. Stop both with make stop."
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
