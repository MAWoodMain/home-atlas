#!/usr/bin/env sh
set -eu

OPTIONS_FILE="/data/options.json"
DATA_DIR="${DATA_DIR:-/homeassistant/home-atlas}"
SEED_DEMO_IF_EMPTY="${SEED_DEMO_IF_EMPTY:-true}"

if [ -f "$OPTIONS_FILE" ]; then
  PARSED_DATA_DIR="$(node -e "const o=JSON.parse(require('fs').readFileSync('$OPTIONS_FILE','utf8')); if (o.data_dir) process.stdout.write(String(o.data_dir));")"
  PARSED_SEED="$(node -e "const o=JSON.parse(require('fs').readFileSync('$OPTIONS_FILE','utf8')); if (typeof o.seed_demo_if_empty === 'boolean') process.stdout.write(String(o.seed_demo_if_empty));")"
  if [ -n "$PARSED_DATA_DIR" ]; then
    DATA_DIR="$PARSED_DATA_DIR"
  fi
  if [ -n "$PARSED_SEED" ]; then
    SEED_DEMO_IF_EMPTY="$PARSED_SEED"
  fi
fi

export DATA_DIR
export SEED_DEMO_IF_EMPTY
export PORT="${PORT:-8099}"
export DEMO_DATA_DIR="${DEMO_DATA_DIR:-/app/demo-data}"
export WEB_DIST_DIR="${WEB_DIST_DIR:-/app/packages/web/dist}"

mkdir -p "$DATA_DIR"

exec node /app/packages/server/dist/index.js
