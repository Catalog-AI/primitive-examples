#!/bin/sh
# Trusted total example only. Run from the disposable app/ directory.
set -eu
umask 077
fail() { printf '%s\n' "$1" >&2; exit 1; }

image=${1:-}
usage='Usage: sh smoke-linux.sh sha256:<full local Node image ID>'
[ "$#" -eq 1 ] && [ "${#image}" -eq 71 ] || fail "$usage"
case "$image" in sha256:*) ;; *) fail "$usage" ;; esac
case "${image#sha256:}" in *[!0123456789abcdef]*) fail "$usage" ;; esac

CDPATH='' cd -P .
app=$PWD
case "$app" in *','*|*'"'*|*[[:cntrl:]]*) fail 'Unsupported bind path' ;; esac
[ "${app##*/}" = app ] && [ -f check-bundle.mjs ] || fail 'Start in app/ with check-bundle.mjs'
tool=${app%/*}/tool
[ -d "$tool" ] && [ ! -L "$tool" ] || fail 'Expected a real sibling tool/ directory'

endpoint=$(docker context inspect --format '{{.Endpoints.docker.Host}}')
case "$endpoint" in unix:///*) ;; *) fail 'Use a trusted local Docker Unix socket' ;; esac
[ -S "${endpoint#unix://}" ] || fail 'Local Docker socket unavailable'
uid=$(id -u)
gid=$(id -g)
[ "$uid" != 0 ] || uid=65534
[ "$gid" != 0 ] || gid=65534

exec docker --host "$endpoint" run --rm --pull=never --no-healthcheck --network=none --ipc=none \
  --pids-limit=128 --memory=512m --user "$uid:$gid" --cap-drop=ALL --security-opt=no-new-privileges --read-only \
  --mount "type=bind,src=$app,dst=/work/app,readonly,bind-recursive=disabled" \
  --mount "type=bind,src=$tool,dst=/work/tool,readonly,bind-recursive=disabled" \
  --tmpfs /scratch:rw,nosuid,nodev,noexec,size=64m,mode=1777 \
  --workdir /work/app --entrypoint /usr/bin/env "$image" \
  -i PATH=/usr/local/bin:/usr/bin:/bin TZ=UTC /bin/sh -eu -c '
    umask 077
    HOME=$(mktemp -d /scratch/total.XXXXXXXX)
    export HOME TMPDIR="$HOME"
    [ "$(id -u)" != 0 ] && [ "$(node -v)" = v24.20.0 ] || exit 1
    ../tool/node_modules/.bin/primitivectl validate jobs/total.ts --json > "$HOME/preview.json"
    node check-bundle.mjs < "$HOME/preview.json"
  '
