# Which GitHub Actions steps took the longest?

A GitHub App can save a [completed workflow job](https://docs.github.com/en/webhooks/webhook-events-and-payloads#workflow_job)
and return HTTP 202 before computing a report. What happens if the receiver
exits and GitHub never gets that reply?

Try a synthetic delivery offline with Node 24.24+ on 24.x or 26.15.1+ on
26.x. No server, account or package install is needed.

## Save the delivery and lose the reply

From the repository root, generate a fresh worker once. The receiver uses
`delivery.json` in place of the generator's generic sample. Discard its reply
and let the process exit.

```sh
cd examples/workflow-job-report &&
node ../first-worker.mjs --init --from './timings.mts#summarize' &&
node receive.mts > /dev/null
```

Already have a queue? Keep its original files. Skip setup to recover an
existing delivery. If the client lacks `readJobStatusChecked`, keep using
that version's instructions and try this exercise in a fresh checkout.

## Pick up only this report after restart

Return to `examples/workflow-job-report`. Review [the calculation](timings.mts)
before running it with your normal Node permissions. The first command
confirms the saved delivery against the original repository, job and step
timings without resubmitting. It prints the matching ID for the worker.

```sh
id=$(node receive.mts confirm) &&
node first-job/worker.mjs work-next --id "$id" &&
node receive.mts report
```

Other pending jobs stay in place. The last command checks the same delivery
again before reading the report. Step 3 took 73,000 ms, step 2 took 4,000 ms
and step 1 won the tie with step 5 at 2,000 ms. Skipped steps and missing or
reversed timings count as untimed.

Run `node receive.mts` again to simulate redelivery. It returns 200 with
the completed receipt. Run `node --test receive.test.mjs` for a fresh
temporary queue, even if you skipped setup.

## Connect an existing receiver

Call [`receive({ id, name, payload })`](receive.mts) after your app verifies
the delivery and authorizes the repository. Pass `X-GitHub-Delivery`,
`X-GitHub-Event` and the parsed body respectively. Return the resulting
`Response`. Authorize access separately before showing a report.

- Other events return 204. The receiver saves IDs and step timings, omitting
  names and URLs. A projected input over 256 KiB returns 413.
- A confirmed mismatch under the same ID returns 409. Stop and check the
  original event. A 503 leaves the outcome unknown. Keep the original queue
  and delivery for confirmation. GitHub
  [doesn't retry automatically](https://docs.github.com/en/webhooks/testing-and-troubleshooting-webhooks/redelivering-webhooks).
- GitHub [expects a 2xx within ten seconds](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks#respond-within-10-seconds).
  This small calculation usually fits inline. Use a worker for longer reports
  or restart recovery. Keep the queue on one persistent machine and arrange
  separate pickups. A retry can repeat the calculation, so keep it free of
  side effects.
