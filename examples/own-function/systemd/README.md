# Keep a report worker running on a Linux VPS

Use a systemd user session and Node 24.24+ on the 24.x line. Run the web app
and **one worker** as the same unprivileged user on the same machine.
Keep the app root, code and `first-job/requests.sqlite` on private persistent local
disk, outside the web root and any directory replaced on deploy. The app queues
work through `first-job/client.mjs` and can exit while the worker finishes.
The [web handler](../requests.mts) shows how to return 202 and serve the
saved file to the same user later.

If you already have an app and `first-job/worker.mjs` supports `serve`, copy
[unit.mjs](unit.mjs) into `systemd/` in your app. Preview with `node systemd/unit.mjs`
from the app root. Stop any other worker for this queue and use your own
request ID in [Start and check](#start-and-check).

## Try the existing report

Start in a fresh copy of [examples/own-function](../). Review the
[calculation](../src/report.ts) first. Use pure, quiet functions that start no
processes. They run with the user's privileges and an empty environment.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.5.0 --init --from ./src/report.ts#buildReport
node first-job/worker.mjs request vps-1 < sample.json
node systemd/unit.mjs
```

Expect `pending`. The last command prints the unit using this directory and the
actual Node executable. Check that both paths will still exist after logout and
upgrades. Regenerate the unit if either path changes.

## Start and check

From the app root, choose an unused unit name. The commands below use
`report-worker.service` and refuse to overwrite an existing file.

```sh
dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
unit="$dir/report-worker.service"
text=$(node systemd/unit.mjs) &&
  mkdir -p "$dir" &&
  (umask 077; set -C; printf '%s\n' "$text" > "$unit") &&
  systemd-analyze --user verify "$unit" &&
  systemctl --user daemon-reload &&
  systemctl --user start report-worker.service
```

A successful start tells you systemd launched Node. Check the saved job.
If it's still pending, recheck in a few seconds. Use the same ID and original
input bytes if you need to repeat the request.

```sh
node first-job/worker.mjs status vps-1
node first-job/worker.mjs result vps-1
```

Expect `succeeded` and `{"region":"São Paulo","requests":20,"p95Ms":260,"overBudget":2}`.
After the check, run `systemctl --user enable report-worker.service` to
start the worker with your user session. If `loginctl show-user "$(id -un)" -p Linger`
says `no`, ask the VPS administrator about
[lingering](https://www.freedesktop.org/software/systemd/man/latest/loginctl.html)
to keep it running after logout and start it at boot.

## Stop and recover

- `systemctl --user stop report-worker.service` lets an active call finish.
  [KillMode=mixed](https://www.freedesktop.org/software/systemd/man/latest/systemd.kill.html)
  sends SIGTERM to the loop first. Keep the 45-second stop window longer than
  the 30-second call limit, which includes startup. Finish pending jobs before
  replacing their code.
- A failed or noisy calculation can stop the loop. `Restart=no` avoids a retry
  loop on the oldest failing input. Check `journalctl --user -u report-worker.service -n 20`,
  `node first-job/worker.mjs pending` and the original ID's status. A result
  may already be saved. A crash can cause a calculation to run again.
- After resolving the blocker, use `systemctl --user start report-worker.service`.
  Never run another loop or `work-next` on this queue while the service runs.
- An enabled worker can try again at boot. To stop it and remove automatic
  startup, run `systemctl --user disable --now report-worker.service`.
  The queue stays on disk.
