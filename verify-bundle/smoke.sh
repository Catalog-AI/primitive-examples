#!/bin/sh
# macOS, trusted total example only. Start at the app root after verifying both installations.
set -eu
umask 077
tmp=$(mktemp -d "${TMPDIR:-/tmp}/total.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
home=$(cd "$tmp" && pwd -P)
bin=$(dirname "$(command -v node)")
env -i PATH="$bin:/usr/bin:/bin" HOME="$home" TMPDIR="$home" TZ=UTC \
  /usr/bin/sandbox-exec -D "SCRATCH=$home" -p '(version 1) (allow default) (deny network*) (deny file-write*) (allow file-write* (subpath (param "SCRATCH")) (literal "/dev/null"))' \
  /bin/sh -eu -c '
    ../tool/node_modules/.bin/primitivectl validate jobs/total.ts --json > "$HOME/preview.json"
    node check-bundle.mjs < "$HOME/preview.json"
  '
