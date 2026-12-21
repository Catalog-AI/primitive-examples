#!/bin/sh
set -eu
cd "$(dirname "$0")"
random_hex() { od -An -N16 -tx1 /dev/urandom | tr -d ' \n'; }
project="pgboss-receipts-$(random_hex)"
export LAB_PASSWORD="$(random_hex)"
compose() { docker compose --progress quiet --env-file /dev/null -f compose.yaml -p "$project" "$@"; }
cleanup() { compose down --timeout 3 --volumes --rmi local >&2; }
trap cleanup EXIT
trap 'exit 130' INT TERM
compose build --quiet >&2
compose run --rm -T lab
