#!/bin/sh
set -eu
cd "$(dirname "$0")"
endpoint="${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}')}"
case "$endpoint" in
  unix://*|npipe://*) ;;
  *) echo "Use a local Docker engine." >&2; exit 1 ;;
esac
random_hex() { od -An -N16 -tx1 /dev/urandom | tr -d ' \n'; }
project="graphile-order-$(random_hex)"
export LAB_ADMIN="$(random_hex)" LAB_PASSWORD="$(random_hex)"
compose() { docker compose --progress quiet --env-file /dev/null -f compose.yaml -p "$project" "$@"; }
cleanup() { compose down --timeout 3 --volumes --rmi local >&2; }
trap cleanup EXIT
trap 'exit 130' INT TERM
compose build --quiet >&2
compose up -d --wait db >&2
compose exec -T -e LAB_PASSWORD db psql -qX -v ON_ERROR_STOP=1 -U postgres <<'SQL'
\getenv pass LAB_PASSWORD
CREATE ROLE graphile_demo LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'pass';
CREATE DATABASE graphile_demo OWNER graphile_demo;
SQL
compose run --rm -T proof
