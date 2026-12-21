#!/bin/sh
set -eu
cd "$(dirname "$0")"
case "${1:-short}" in
  short) rotations=0 ;;
  all) rotations="0 1 2 3 4" ;;
  *) echo "Usage: ./run.sh [all]" >&2; exit 2 ;;
esac
endpoint="${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}')}"
case "$endpoint" in
  unix://*|npipe://*) ;;
  *) echo "Use a local Docker engine." >&2; exit 1 ;;
esac
random_hex() { od -An -N16 -tx1 /dev/urandom | tr -d ' \n'; }
project="pool-check-$(random_hex)"
export LAB_PASSWORD="$(random_hex)"
compose() { docker compose --progress quiet --env-file /dev/null -f compose.yaml -p "$project" "$@"; }
cleanup() { compose down --timeout 3 --volumes --rmi local >&2; }
trap cleanup EXIT
trap 'exit 130' INT TERM
compose build --quiet >&2
compose up -d --wait redis >&2
for rotation in $rotations; do
  compose run --rm -T comparison timeout -k 4 110 node compare.mjs "$rotation"
done
compose run --rm -T comparison timeout -k 4 110 node rollout.mjs
