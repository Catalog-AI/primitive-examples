# Poll a background job with RTK Query

A customer closes the tab before the save finishes. When they come back, [ForecastStatus.tsx](ForecastStatus.tsx) checks the same approved forecast with GET. A 202 starts polling. A 200 shows the result. A failed read stops the checks, even if the last response said the job was pending.

Use this in a React app that already has Redux. For two buttons without a store, [use the React controls](REACT.md). Neither view starts the worker.

## Add it

1. [Mount the Hono routes](README.md#mount-it-in-your-app) at `/forecasts` on the app’s origin. The local command-line demo opens no port. The server and worker share one persistent local disk.
2. Copy `ForecastStatus.tsx` into the client. This example uses `@reduxjs/toolkit` 2.17.0, `react-redux` 9.3.3 and React 19.3.1.
3. Add the reducer and middleware to your existing store. RTK Query needs both.

```ts
import { configureStore } from "@reduxjs/toolkit";
import { forecastApi } from "./ForecastStatus";

export const store = configureStore({
  reducer: {
    // ...your reducers
    [forecastApi.reducerPath]: forecastApi.reducer,
  },
  middleware: (getDefault) => getDefault().concat(forecastApi.middleware),
});
```

4. Render it inside the signed-in view under your Redux `<Provider>`. Use a nonsecret `viewKey` that changes with the session and access grant. Replace `november` with the approved revision.

```tsx
import { ForecastStatus } from "./ForecastStatus";

export function NovemberForecast({ viewKey }: { viewKey: string }) {
  return <ForecastStatus viewKey={viewKey} revision="november" />;
}
```

Use an approval your app has already saved. If the reply was lost, check that same approval. Don’t submit it again.

To try it with the [sample approval](README.md#try-it-on-one-private-disk), use the same local disk, the same signed-in owner and the same job key. While the view shows “Saved”, run the sample’s checked pickup command once. The next successful check shows “Estimated stockout risk is 6.23%.”

## What it shows

| Reply | Display | Polls again |
| --- | --- | --- |
| `202 pending` | Saved, not finished | After 5 seconds |
| `200 succeeded` | Stockout percentage | No |
| `404 not_found` | Unavailable for this session | No |
| `409 conflict` | Review the approval | No |
| Anything else, including a timeout | Could not confirm | No |

**Check now** sends one GET when no check is in progress. If that read returns pending, polling continues unless it is stopped.

**Stop automatic checks** pauses this view. A read already in flight still finishes. Polling also stops after 10 minutes, so a forgotten tab goes quiet. **Resume automatic checks** starts another 10 minutes.

## If the result is unknown

A timeout, network failure, server error or invalid reply says nothing about whether the job was saved or finished. Use **Check now**. If it stays unknown, check the original approval, queue and disk. Never send another POST to find out.

## Rules to keep

- **Version.** The code relies on 2.17's `pollingInterval` callback, called with `{ status, data }`. `status` describes the last request. The job status inside `data` can be left over from a previous response. The interval checks both. The view uses `currentData` so a new revision never shows the previous revision’s result. If TypeScript rejects the callback, check the installed version. Don't replace it with a constant, which would keep polling after a 404.
- **Client only.** The file uses hooks, a relative URL and browser cookies. With React Server Components, import `forecastApi` and create the store in client code. Don't prefetch this query on the server.
- **Timeouts.** Each GET has 10 seconds for headers and body. Aborting it doesn't cancel the job.
- **Session changes.** Use a nonsecret `viewKey`, never a token or cookie. It is stored in the Redux cache key. Change it on sign-in, account switch or permission change, in the same update. Remove the component on sign-out or revoked approval. The server must still authorize every read.
- **Several mounts.** Mounts with the same `viewKey` and `revision` share one cache entry and its requests. Each has its own subscription and stop button, so stopping one doesn't stop another, and a stopped view still shows results the other fetches. For a single control, mount it once.
- **Unmounting.** The cache entry is dropped after the last mount leaves. The component doesn't abort a shared GET on unmount, so one may run until its 10-second limit. Its reply can't appear under a different key.
- **Storage.** While viewed, the outcome and `viewKey` are in the Redux store. Exclude `forecastApi` from persistence and from any action logging you send elsewhere. Raw errors and response bodies are never stored.
- **Retries.** Don't wrap this query in `retry`. After an error this view waits for **Check now**. An explicit refetch by another subscriber can also update the result.
