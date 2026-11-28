#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export PATH="$PWD/.local/node-v22.23.5-darwin-arm64/bin:$PATH"
export XDG_CACHE_HOME="$PWD/.local/cache"
exec node scripts/local-services.mjs "$@"
