# How do I poll an asynchronous API after HTTP 202?

A server returns [202 Accepted](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.3) when it accepts work that is still incomplete. The HTTP response alone can't tell you whether a job will finish or survive a restart.

[Try the interactive example](https://primitivesystemsdev.github.io/examples/accepted/). Change the time the worker finishes and when the tab reopens. Lose the reply and compare the requests. You can also [run the Hono example](../../examples/hono-forecast/README.md#try-it-on-one-private-disk) with a real SQLite queue and a separate Node.js worker.

## What should the app remember?

This example uses `/forecasts/november` for a stock forecast. The app assigns one URL to an approved revision before the first POST so the user can check it even if the reply is lost. The server checks the signed-in owner on every request. Keep the original input and job key on the server.

| Seconds since save | Request | What the tab sees |
| --- | --- | --- |
| 0 | POST | The tab closes before it receives the reply. |
| 1, 2, 4 | GET | 202 pending each time. |
| 7 | None | The worker saves its answer. The tab still shows the previous status. |
| 8 | GET | 200 with the answer. Polling stops. |

The [polling client](../../examples/hono-forecast/watch.mjs) waits 1, 2, 4 and 8 seconds after pending replies and makes at most five GETs. It won't resend the POST. When a check times out or the response is inconsistent, inspect the original approval and queue. Stopping the client leaves the worker alone.

## Limits

The page simulates one successful save, one worker that eventually finishes, access that stays valid and zero network delay. The times illustrate a polling policy and aren't measurements. A lost reply in a real app can also mean the server never saved anything. [Try the restart example](../fastapi/README.md) to see what different servers retain. For longer jobs, try a [manual check](../../examples/hono-forecast/REACT.md).

## Run the page locally

From the examples repository root, use Node 24.24+ on 24.x or 26.15.1+ on 26.x. Write to a new file and open it locally. No server or packages are needed.

```sh
test ! -e accepted.html &&
node --test worker-pilot/accepted/timing.test.mjs &&
(set -C && node worker-pilot/accepted/build.mjs > accepted.html)
```
