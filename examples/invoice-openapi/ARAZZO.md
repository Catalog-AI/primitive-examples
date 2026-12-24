# Recover a lost invoice reply with Arazzo

[recover-invoice.arazzo.yaml](recover-invoice.arazzo.yaml) starts when the
reply to `POST /invoices` goes missing. It calls only `confirmInvoice` and
`getInvoice`. Running it again cannot create a job.

Keep the workflow beside [openapi.json](openapi.json). Use an Arazzo 1.1
runner that supports JSON Pointer selectors and can reach the test API.
The [local demo](../invoice-http/README.md#try-it-with-curl) uses a private
Unix socket. If your runner needs a TCP URL, configure it for your own test
API with the 0.12.0 handler. The contract has no hosted endpoint.

## Try the November invoice

1. Submit this sample once to a fresh test queue with the worker stopped.
   In the local demo, follow the setup through the first
   `submit_sample_invoice "$invoice"`. Append `> /dev/null` to that command
   to discard the receipt. Stop before the first GET.

   ```json
   {"id":"november","cents":[50,75,125]}
   ```

2. Run `recoverInvoice` against the same API and account. Confirmation must
   return 200 with `/invoices/november` in both `Location` and `statusUrl`.
   With the worker stopped, GET returns 202. Expect three more reads, one
   second apart, then a failed step.
3. Run the only job in the queue. For the local demo, use the second terminal.

   ```sh
   (cd invoice-worker && node first-job/worker.mjs work-next)
   ```

4. Run `recoverInvoice` again. GET now returns 200. The selector reads
   `/result/total` and returns `totalCents: 250`.

Reverse the amounts in a copy of the workflow. The sum stays the same, but
confirmation returns 409 and the workflow stops before GET. If confirmation
returns 503, check the original account and queue before trying again.

Without a runner, [check the API responses offline](README.md#try-the-full-flow-offline).
That test exercises the handler and worker directly and does not run the YAML.
