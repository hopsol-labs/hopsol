#!/bin/zsh
# Updates hopSOL on mainnet with the command that names the token, then names it. Without --live it sends nothing.
# Safe to run again: steps that are done are skipped.
export NO_COLOR=1; unset FORCE_COLOR
set -e; cd "$(dirname "$0")/.."
WANT=bb73913bdebc5af417e210443c8bf2966866a2eccd8841b913afe7a33aa6d4c2
export RPC_URL="${RPC_URL:-$(sed -n 's/^RPC_UPSTREAM=//p' web/.env.local | tr -d '\"')}" ADMIN_KEY=.keys/mainnet-admin.json PROGRAM_KEY=.keys/program.json SO=target/launch/named.so
[ "$(shasum -a 256 $SO | cut -c1-64)" = $WANT ] || { echo "This is not the file that was tested. Stopping."; exit 1; }
curl -sf -m 15 https://hopsol.app/token.json | grep -q '"hopSOL"' || { echo "The name file is not on the site yet. Stopping."; exit 1; }
bun scripts/name.ts $1
