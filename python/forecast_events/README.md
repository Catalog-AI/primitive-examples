# How can FastAPI stream a report that finishes while the tab is closed?

A shop starts a forecast for 300 units. The buyer closes the tab while a worker simulates 100,000 months of sales. When they reopen the order, they should see the saved result without starting another calculation.

For one report, [poll the status URL after HTTP 202](../README.md#how-do-i-poll-after-fastapi-returns-202). That's simpler, especially if your app uses bearer headers. Use this stream for an open dashboard where the worker already saves results and the browser should handle reconnects. Choose one way to wait. Each open stream still reads SQLite every five seconds.

## Try it offline

From the repository root, use a separate Python 3.11+ environment with SQLite. Only installation needs a network connection.

```sh
cd python
python -m pip install --only-binary=:all: fastapi==0.168.3 sse-starlette==4.0.1 httpx==0.29.0
python -m unittest -v forecast_events.test_events
```

[The test](test_events.py) approves one synthetic forecast over FastAPI, reads `pending` and closes the client. A separate Python process runs the [local worker](../first_worker/local.py). A new app instance returns 49,415 months with a stockout. No browser, service key or hosted job is involved.

## Mount the read-only route

Keep [events.py](events.py) in a `forecast_events/` folder beside [forecast_routes.py](../forecast_routes.py). Pass the same SQLite path and reader to both routers. The reader must check the signed-in session and return the shop's owner ID. Keep approval and CSRF checks on the existing POST.

```python
from forecast_events.events import forecast_events

app.include_router(forecast_events(database, reader=current_owner))
```

Return only the verified owner ID. The stream uses [function scope](https://fastapi.tiangolo.com/tutorial/dependencies/dependencies-with-yield/) to close a reader that uses `yield` before sending events. If your reader gets a database session from another dependency, set `session=Depends(get_db, scope="function")` there too. An open SQLite read transaction can block the worker from saving the result.

The worker must save the final state in `forecasts`. For the synthetic shop, run `local.work(database, revision)` and then `local.status(database, revision)` in the worker. If the worker exits between those calls, repeat both with the same revision. The first skips a saved answer and the second publishes it to the stream.

For a hosted run, have one trusted updater call [`refresh`](../forecasts.py) separately. Viewers only read committed state. They never fetch a run or replay an approval.

## Watch one saved revision

Use an existing same-origin session cookie. Native [EventSource](https://html.spec.whatwg.org/multipage/server-sent-events.html) can't add the demo's Authorization header. Keep credentials out of URLs. This snippet assumes your app is mounted at the origin root.

```html
<output id="forecast"></output>
<script>
  const output = document.getElementById("forecast")
  let active

  function watch(revision) {
    active?.close()
    output.textContent = "Checking forecast…"
    const stream = new EventSource("/forecasts/" + encodeURIComponent(revision) + "/events")
    active = stream
    stream.onopen = () => {
      if (active === stream) output.textContent = "Waiting for the report…"
    }
    stream.onmessage = ({ data }) => {
      if (active !== stream) return
      const { state, result } = JSON.parse(data)
      if (state !== "pending") {
        stream.close()
        active = undefined
      }
      output.textContent = state === "succeeded"
        ? result.stockouts + " stockouts in " + result.trials + " months"
        : state
    }
    stream.onerror = () => {
      if (active !== stream) return
      output.textContent = stream.readyState === EventSource.CLOSED
        ? "Stream closed. Check the saved forecast."
        : "Reconnecting…"
    }
  }

  window.addEventListener("pagehide", () => active?.close())
</script>
```

Call `watch(revision)` after approval returns 202 or when opening an already approved order. Close the stream when the view unmounts. If approval was interrupted, check the original status before deciding whether to retry.

[The route](events.py) checks the session on each connection and ownership on each read. A stock edit or transfer invalidates the old revision. After opening, the stream samples up to 12 times before closing. The browser reconnects with `Last-Event-ID` and skips unchanged state. A matching terminal ID returns 204 to stop retries. A fresh tab has no cursor and gets the latest state.

A cursor from another revision returns 409. Check the original order and saved status before reopening the stream without a cursor. Never POST to reconnect.
