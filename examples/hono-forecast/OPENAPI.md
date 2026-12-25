# Generate TypeScript types for a background job API

A 202 means the forecast is still pending. Only the 200 response has a stockout percentage. [openapi.json](openapi.json) describes both responses so your editor can tell you which fields are available after each check.

| Operation | Request | Purpose |
| --- | --- | --- |
| `getForecast` | `GET /forecasts/{revision}` | Check a saved job. Never submits one. |
| `saveApprovedForecast` | `POST /forecasts/{revision}`, no body | Save a job the user has approved. |

The contract is a template for [routes.mts](routes.mts) and its [job handler](../function-route.mjs.template). It doesn't configure or validate the server. The local fixture uses test sessions, reads no cookies and must not be exposed. [Mount the routes in your app](README.md#mount-it-in-your-app) first.

## Replace the example security settings

`exampleAppSession` and `exampleAppCsrf` are placeholders. Change them to match your `getSession` and `validCsrf` callbacks. Both assume a page on the same origin as the routes.

When the callbacks return no session, no approval or a failed CSRF check, this handler returns 404. If your middleware redirects to a login page or returns 401 or 403, update the contract for your app.

## Generate types

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x and npm 11. Start in `examples/hono-forecast` or a new folder containing just `openapi.json`. Check that `forecast-api.d.ts` doesn’t already exist.

```sh
npx --workspaces=false --ignore-scripts --yes openapi-typescript@7.13.0 openapi.json -o forecast-api.d.ts
```

This downloads and runs the generator. It writes the type declarations beside the contract and leaves `package.json` alone. Regenerate the types when the contract changes.

## Read once

Save this as `read-forecast.ts` beside the generated file in your browser app. Call it from the page on the same origin as your Hono server. It sends one GET and refuses redirects.

```ts
import type { operations } from "./forecast-api.d.ts";

type Responses = operations["getForecast"]["responses"];
type Succeeded = Responses[200]["content"]["application/json"];
type Pending = Responses[202]["content"]["application/json"];

const stopped = { status: "stopped" } as const;

export async function readNovember(): Promise<Succeeded | Pending | typeof stopped> {
  try {
    const response = await fetch("/forecasts/november", {
      method: "GET", mode: "same-origin", credentials: "same-origin",
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    if (response.status !== 200 && response.status !== 202) return stopped;

    const type = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    if (type !== "application/json") return stopped;
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || !("status" in data)) return stopped;
    if (response.status === 202) {
      return Object.keys(data).length === 1 && data.status === "pending" ? { status: "pending" } : stopped;
    }

    if (Object.keys(data).length !== 2 || data.status !== "succeeded" || !("result" in data)) return stopped;
    const { result } = data;
    if (!result || typeof result !== "object" || Object.keys(result).length !== 1 ||
        !("stockoutPercent" in result)) return stopped;
    const { stockoutPercent } = result;
    if (typeof stockoutPercent !== "number" || !Number.isFinite(stockoutPercent) ||
        stockoutPercent < 0 || stockoutPercent > 100) return stopped;
    return { status: "succeeded", result: { stockoutPercent } };
  } catch {
    return stopped; // Raw errors stay out of the page.
  }
}
```

Only the success branch can read the result. In the sample, that gives `6.23% stockout risk`.

```ts
import { readNovember } from "./read-forecast.ts";

export async function forecastMessage(): Promise<string> {
  const outcome = await readNovember();
  if (outcome.status === "succeeded") return `${outcome.result.stockoutPercent}% stockout risk`;
  if (outcome.status === "pending") return "Not finished. Check again later.";
  return "Could not read the forecast. Check your access and the original request.";
}
```

Use your project’s import extension. The example uses TypeScript 5.9 with `allowImportingTsExtensions` and `noEmit`.

**Types** check your code against the contract at build time, then disappear. They can't tell you what the server sent. **Runtime checks** are the `if` statements, which test the actual response. Keep both. Casting `response.json()` to a generated type checks nothing.

## Connect the page

- For Run and Check buttons, use [ForecastAction.tsx](ForecastAction.tsx). It has the POST and keeps it separate from checking.
- For automatic checks in an existing Redux app, use the [RTK Query view](REDUX.md).
- To poll one revision, use [watch.mjs](watch.mjs). It limits the number of reads, supports cancellation and separates 404, 409 and unknown outcomes.

If a POST reply is lost or returns 503, the job may already be saved. Check with GET. Don't send another POST. The contract's `checkForecast` link points tools from an accepted POST to that GET. It isn't an HTTP header.
