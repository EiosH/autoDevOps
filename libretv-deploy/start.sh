#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ ! -f runtime/server.js ] || [ ! -f .env ]; then
    echo "Run sh install.sh first." >&2
    exit 1
fi
bind_address=${LIBRETV_BIND:-127.0.0.1}
set -a
. ./.env
set +a
export HOSTNAME="$bind_address" PORT="${PORT:-8899}"
cd runtime
exec node server.js
