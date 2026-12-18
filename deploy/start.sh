#!/bin/sh
set -eu

if [ -z "${CLIENT_ORIGIN:-}" ] && [ -n "${RENDER_EXTERNAL_URL:-}" ]; then
  export CLIENT_ORIGIN="$RENDER_EXTERNAL_URL"
fi
if [ -z "${CLIENT_ORIGIN:-}" ] && [ -n "${FLY_APP_NAME:-}" ]; then
  export CLIENT_ORIGIN="https://${FLY_APP_NAME}.fly.dev"
fi
if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL is required." >&2
  exit 1
fi
if [ -z "${CLIENT_ORIGIN:-}" ]; then
  echo "CLIENT_ORIGIN is required." >&2
  exit 1
fi

export API_PORT="${API_PORT:-4000}"
export WEB_PORT="${WEB_PORT:-3000}"
export PORT="${PORT:-8080}"

node apps/server/dist/server.js &
api=$!
npm run start -w @chameleon/web -- -H 127.0.0.1 -p "$WEB_PORT" &
web=$!

cleanup() {
  kill "$api" "$web" 2>/dev/null || true
}
trap cleanup INT TERM

node deploy/proxy.mjs &
proxy=$!
wait "$proxy"
status=$?
cleanup
exit "$status"
