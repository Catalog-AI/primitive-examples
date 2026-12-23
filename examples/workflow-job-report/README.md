# Which GitHub Actions steps took the longest?

A GitHub App can save a [completed workflow job](https://docs.github.com/en/webhooks/webhook-events-and-payloads#workflow_job)
and return HTTP 202 before computing a report. What happens if the receiver
exits and GitHub never gets that reply?

Try a shortened, synthetic delivery with Node 24.20+ on the 24.x line.
The example runs offline without a server, account or package install.

## Save the delivery twice

From the repository root, generate the SQLite worker once. Use the included
`delivery.json` in place of the generator's generic sample.

```sh
cd examples/workflow-job-report
node ../first-worker.mjs --init --from './timings.mts#summarize'
node receive.mts
node receive.mts
node first-job/worker.mjs pending
```

Each receiver prints a 202 receipt and exits. Both calls use the same delivery
ID, so only one request is pending. Close the terminal if you like.

## Pick up the report after restart

Return to `examples/workflow-job-report`. Review [the calculation](timings.mts)
before running it with your normal Node permissions. The worker picks the
oldest pending request without needing its ID.

```sh
node first-job/worker.mjs work-next
node first-job/worker.mjs result de1e0000-0000-4000-8000-000000000001
node receive.mts
node first-job/worker.mjs work-next
```

The failing test step (3) took 73,000 ms. Setup (2) took 4,000 ms. Step 1
wins the tie with step 5 at 2,000 ms. Skipped steps and missing or reversed
timings count as untimed. Redelivery now returns 200 with the saved receipt,
and the next worker is idle.

Run `node --test receive.test.mjs` in this directory to repeat the exercise
with a fresh temporary queue, even if you skipped setup.

## Connect an existing receiver

Call [`receive({ id, name, payload })`](receive.mts) after your app verifies
the delivery and authorizes the repository. Pass `X-GitHub-Delivery`,
`X-GitHub-Event` and the parsed body respectively. Return the resulting
`Response`. Authorize access separately before showing a report.

- Other events return 204. The receiver saves IDs and step timings, omitting
  names and URLs. A projected input over 256 KiB returns 413.
- A helper timeout or changed input under the same ID returns 503. GitHub
  [doesn't retry automatically](https://docs.github.com/en/webhooks/testing-and-troubleshooting-webhooks/redelivering-webhooks).
  Check `node first-job/worker.mjs status ID`. To confirm a lost reply, replay
  the original delivery with the same ID. Status alone cannot confirm the input.
- GitHub [expects a 2xx within ten seconds](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks#respond-within-10-seconds).
  This small calculation usually fits inline. Use a worker for longer reports
  or restart recovery. Keep the queue on one persistent machine and arrange
  separate `work-next` calls. A retry can repeat the calculation, so keep it
  free of side effects.
