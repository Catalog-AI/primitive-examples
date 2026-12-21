#!/bin/sh
set -eu
cd "$(dirname "$0")"
mode=${1:-measure}
case "$mode" in measure|smoke) ;; *) echo "Use sh run.sh [measure|smoke]" >&2; exit 2 ;; esac
case "${DOCKER_HOST:-}" in ""|unix://*|npipe://*) ;; *) echo "Use local Docker." >&2; exit 1 ;; esac
case "$(docker context inspect --format '{{.Endpoints.docker.Host}}')" in unix://*|npipe://*) ;; *) echo "Use local Docker." >&2; exit 1 ;; esac
umask 077
random_hex() { od -An -N16 -tx1 /dev/urandom | tr -d ' \n'; }
project="idle-$(random_hex)"
export LAB_ADMIN="$(random_hex)" LAB_PASSWORD="$(random_hex)"
test "${#LAB_ADMIN}" = 32
test "${#LAB_PASSWORD}" = 32
compose() { docker compose --progress quiet --env-file /dev/null -f compose.yaml -p "$project" "$@"; }
tmp=$(mktemp -d)
cleanup() {
  rm -f "$tmp/events" "$tmp/sql"
  rmdir "$tmp"
  compose down --timeout 3 --volumes --rmi local >&2
}
trap cleanup EXIT
trap 'exit 130' INT TERM
compose build --quiet >&2
compose up -d --wait db >&2
admin() { compose exec -T -e LAB_PASSWORD db psql -qX -v ON_ERROR_STOP=1 -U postgres; }
admin <<'SQL'
\getenv pass LAB_PASSWORD
CREATE ROLE queue_demo LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'pass';
SELECT format('CREATE DATABASE %I OWNER queue_demo', name)
FROM unnest(ARRAY['empty','original','future','longwait','slowscan','ondemand',
                  'scheduled','timedscheduled','coldscheduled','normalclaim','slowclaim']) AS name \gexec
SQL
compose run --rm -T proof node lab.mjs init >&2
# Enable logging only after creating the schema and the disposable role.
admin <<'SQL'
SELECT format('ALTER DATABASE %I SET log_statement TO %L', datname, 'all')
FROM pg_database WHERE datdba = 'queue_demo'::regrole \gexec
SQL
echo "Running the $mode comparison on loopback." >&2
compose run --rm -T proof node lab.mjs "$mode" >"$tmp/events"
compose logs --no-color --no-log-prefix db >"$tmp/sql"
cat "$tmp/events" "$tmp/sql" | compose run --rm -T proof node summarize.mjs
