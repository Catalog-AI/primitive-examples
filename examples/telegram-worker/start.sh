#!/usr/bin/env bash
set +x
set -eu
cd -- "$(dirname -- "$0")"
project=primitive-lunch-reports
echo "This starts the live bot and worker in Compose project $project."
echo "Cancel with Ctrl-C if another app uses that project."
if [[ ! -t 0 ]]; then
  echo "Run from a terminal, or try docker compose run --rm --build demo." >&2
  exit 1
fi
read -rsp "Dedicated bot token (hidden) " BOT_TOKEN
printf '\n'
[[ -n "$BOT_TOKEN" ]] || exit 1
export BOT_TOKEN
exec docker compose -f compose.yaml -p "$project" up --build -d worker bot
