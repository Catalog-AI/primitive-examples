# How do I run a background worker with Docker Compose?

Put the code in an image and mount a named volume at just `first-job/state/`. Mounting the whole worker directory can leave you running old code after a deploy. Keeping the queue inside a container loses the requests when you replace it.

Here, `docker compose run` starts a caller for one command. `docker compose up` keeps a separate worker running. You'll stop it, save a second invoice, remove the container and check both results from its replacement. To send a real HTTP request instead, [try the HTTP walkthrough](HTTP.md) after setup.

Use one machine with private persistent storage, Docker with Compose v2 or later and a Bash or Zsh shell. No local Node installation or exposed ports. The build downloads Node and the [first-worker package](../../first-worker-package/README.md). At runtime the containers run as the `node` user with read-only code, no network and one shared writable volume. Use test data.

## Set up a new job once

These files build a **new** 0.12.0 project. To resume an older project, keep its original files, image and volume. [Check the existing queue](#stop-and-come-back-later) before restarting. Never prepare it again.

Copy [Dockerfile](Dockerfile) and [compose.yaml](compose.yaml) into an empty private folder. Work in that folder in a fresh shell. Check `docker context show` before creating anything. Stop on errors.

Choose a unique name for the project, image and volume. Keep the name file. The command refuses to overwrite it. Keep this file private.

```sh
(umask 077 && set -C && node_id=$(od -An -N 10 -tx1 /dev/urandom | tr -d ' \n') &&
  test "${#node_id}" -eq 20 && printf 'invoice-%s\n' "$node_id" > invoice-job.txt)
```

Read the name in each new shell. Keep using the same directory and Docker context. The function fixes the Compose file and project for every command.

```sh
export INVOICE_JOB=$(cat invoice-job.txt)
invoice_compose() {
  docker compose --env-file /dev/null --file ./compose.yaml --project-name "${INVOICE_JOB:?Read invoice-job.txt}" "$@"
}
invoice_compose config --images
```

Build only from the Dockerfile. Use the new name for an external volume. Stop if either name is taken. Never reuse these setup commands to recover a missing job.

```sh
if docker image inspect "${INVOICE_JOB}:0.12.0" >/dev/null 2>&1 ||
   docker volume inspect "${INVOICE_JOB}-state" >/dev/null 2>&1
then
  echo "This name is in use. Check the image and volume before continuing." >&2
  false
else
  docker build --tag "${INVOICE_JOB}:0.12.0" - < Dockerfile &&
  docker volume create "${INVOICE_JOB}-state"
fi
```

Confirm that the new volume is the one listed under `volumes` by `invoice_compose config`. Prepare it **once**. You'll get `{"status":"prepared"}`. On restart, skip this step.

```sh
invoice_compose run --rm -T caller prepare-state
```

## Save an invoice, then run the worker

```sh
printf '[50,75,125]\n' | invoice_compose run --rm -T caller request demo-1 &&
invoice_compose run --rm -T caller status demo-1
```

Both commands should print `{"id":"demo-1","status":"pending"}`. Each caller exited. Start the worker.

```sh
invoice_compose up --detach worker &&
invoice_compose logs worker
```

When the log shows `Completed 1.`, check the first total. Expect `{"count":3,"total":250}` in cents.

```sh
invoice_compose run --rm -T caller result demo-1
```

## Replace the worker while a job is waiting

```sh
invoice_compose stop worker &&
invoice_compose ps --all worker
```

Check that it exited with code 0. Queue a second invoice while the worker is stopped. Remove only that stopped container and start a replacement.

```sh
printf '[10,20]\n' | invoice_compose run --rm -T caller request demo-2 &&
invoice_compose rm --force worker &&
invoice_compose up --detach worker &&
invoice_compose logs worker
```

Once the replacement reports `Completed 1.`, check both results and the queue. Expect totals of 250 and 30, zero pending and two completed.

```sh
invoice_compose run --rm -T caller result demo-1 &&
invoice_compose run --rm -T caller result demo-2 &&
invoice_compose run --rm -T caller summary
```

Repeating a request with the same ID and bytes finds its original receipt. Changing the bytes with that ID fails. A crash during processing can repeat the calculation, so keep it free of outside effects.

## Stop and come back later

```sh
invoice_compose down
```

This removes the project containers. The external volume stays. Exclude it from cleanup even if Docker lists it as unused. Back it up before storing real data.

To resume, read the saved name and define `invoice_compose` again. Check the volume, counts and a known ID before restarting the worker.

```sh
docker volume inspect "${INVOICE_JOB}-state" &&
invoice_compose run --rm -T caller summary &&
invoice_compose run --rm -T caller result demo-1
```

If those match, run `invoice_compose up --detach worker`. If the volume is missing or looks wrong, stop and restore the original. A different volume prepared for the same function and name can pass the worker's checks. Don't prepare a replacement or mount the queue on a different host.

Finished with this demo for good? After `invoice_compose down`, find the image and volume in Docker Desktop by the name in `invoice-job.txt`. Remove only your demo resources. Deleting the volume permanently deletes the saved invoices.
