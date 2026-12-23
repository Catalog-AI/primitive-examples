# Show when a stock report is ready

Use the ordinary GET for visitors who return later. For an open tab, let `EventSource` check
the same URL with `?watch=1`. Each successful response carries one state and ends. While the report is
pending, the browser reconnects and Hono checks the current session and stock count again.

## Try it locally

Follow the [stock report setup](README.md), which pins `@primitivesystemsdev/first-worker@0.8.0`.
For an older queue, use the [upgrade steps](README.md#upgrade-an-existing-setup).
Put [events.mts](events.mts) and
[visit-events.mts](visit-events.mts) beside `reports.mts`. Use the demo queue with no other
pending requests and no worker running. From `stock-report/`, run

```sh
node visit-events.mts before
```

The caller discards the POST reply, repeats the same POST to confirm the count,
then reads the event and prints `data: pending`. In another
terminal in the same directory, run

```sh
node first-job-stock/worker.mjs work-next &&
node visit-events.mts after
```

Expect `data: ready`. The second process uses only GETs and checks the downloaded JSON.
These visits use Hono's `app.request()` to check the two responses without a browser.
To repeat, append the same unused revision to both visits, for example `before 44` and `after 44`.

## Add it to an existing page

Replace the [original route registration](README.md#mount-the-handler) with this one.
Use the same session and inventory checks. Only the walkthrough needs `visit-events.mts`.

```ts
import { stockReport } from "./stock-report/reports.mts";
import { stockReportEvents } from "./stock-report/events.mts";

const report = stockReport({ authenticate: activeShopId, readCount: closedCountForShop });
app.on(["POST", "GET"], "/stock/:revision", stockReportEvents(report));
```

After a 202 or 303 from the POST for revision 41, open a same-origin page with this markup. If the
reply was lost, repeat the [same POST](README.md#mount-the-handler). A pending GET cannot
confirm which count was saved. A 503 is inconclusive. Keep POST out of the page listener.

On a 409, don't open the page or retry. The revision was saved with a different count or job
definition. The stream doesn't report conflicts. It can show `pending` for the earlier request, then
fail with 503 when that report doesn't match the current count.

```html
<p id="status">Checking the report</p>
<a id="file" href="/stock/41" hidden>Download report</a>
<script type="module">
  const file = document.querySelector("#file");
  const status = document.querySelector("#status");
  window.addEventListener("pageshow", () => {
    if (!file.hidden) return;
    const events = new EventSource(file.href + "?watch=1");
    window.addEventListener("pagehide", () => events.close(), { once: true });
    events.onmessage = ({ data }) => {
      if (data === "ready") {
        events.close();
        file.hidden = false;
      }
      status.textContent = file.hidden ? "Report pending" : "Report ready";
    };
    events.onerror = () => {
      if (events.readyState === EventSource.CLOSED) status.textContent = "Check access and reload.";
    };
  });
</script>
```

Keep `close()` on ready. An ordinary end of response also fires `error` while reconnecting.
The stream sends no report bytes. The download checks access again. Native `EventSource` can
use same-origin cookies but cannot add a custom authorization header.

This is polling. Each pending tab retries about every five seconds, even if the worker
is offline. Each check starts a local status process and a finished report needs a second
process to verify the result. Closing the tab stops future checks. A lookup in progress may
finish, and the saved job stays in the queue.
