# Poll an Express export with TanStack Query v5

Use this if your React app already uses Query. For a plain page the [form](export-button.mjs) needs no client dependency. Keep the [Express routes](openapi.json) on the same origin behind your app’s authentication. A PUT can return 202 while the CSV is pending. Status GETs return 200 for both pending and complete exports.

Copy [export-query.ts](export-query.ts), [poll.mjs](poll.mjs) and [poll.d.mts](poll.d.mts) together into the client. This example uses React 19, `@tanstack/react-query@5.108.9` and a `QueryClientProvider`. Keep private queries out of persisted caches. Use HTTPS or localhost.

Save the key and month in the user’s export history **before** sending. Use a fresh key for a new report. For example, use `key: "november"` with `month: "2026-11"`. Pass an opaque `scope` that changes on every login or tenant switch. Remove the panel on sign-out. Never put credentials in the query key. The server identifies the caller through the session.

```tsx
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { LostReply, saveExport, watchExport, type Report } from "./export-query";

export function ExportPanel({ report, reopen = false }: { report: Report; reopen?: boolean }) {
  const { scope, key, month } = report;
  const View = reopen ? Progress : Actions;
  return <View key={JSON.stringify([scope, key, month])} report={report} />;
}

function Actions({ report }: { report: Report }) {
  const save = useMutation(saveExport(report));
  const [checking, check] = useState(false);
  if (save.isPending) return <p>Saving…</p>;
  if (save.isError && !(save.error instanceof LostReply)) return <p>{save.error.message}</p>;
  if (checking || save.isSuccess) return <Progress report={report} />;
  return <>
    {save.isIdle
      ? <button type="button" onClick={() => save.mutate()}>Start {report.month} export</button>
      : <p>{save.error.message}</p>}
    <button type="button" onClick={() => check(true)}>Check saved key</button>
  </>;
}

function Progress({ report }: { report: Report }) {
  // Keep the same query key and budget across renders.
  const [options] = useState(() => watchExport(report));
  const { data, isError } = useQuery(options);
  if (isError) return <p>Could not check the export.</p>;
  if (!data || data.status === "waiting") return <p>Checking…</p>;
  if (data.status === "missing") return <p>Check the account and key before starting again.</p>;
  if (data.status === "failed") return <p>Check stopped ({data.reason}).</p>;
  if (data.status === "paused") {
    const seconds = Math.ceil(data.retryAfterMs / 1000);
    return <p>Reopen this request {seconds ? `after ${seconds}s` : "later"}.</p>;
  }
  return <a href={data.href}>Download CSV ({data.rows} rows)</a>;
}
```

Only **Start** sends PUT. After a lost reply choose **Check saved key**. From the signed-in user’s history, render `<ExportPanel report={report} reopen />` with the original key and month to skip the save button entirely. A conflict stops the flow. Check the original request before choosing another key.

[`refetchInterval`](https://tanstack.com/query/v5/docs/framework/react/reference/useQuery) schedules one GET at a time, normally every two seconds. A 503 delays the next check by at least `Retry-After`. Each view starts at most 30 checks within a minute. Closing it cancels the read and leaves the worker running. Reopen later to check again. The download route checks the stored bytes when clicked.

To run the client checks, also copy [export-query.check.mjs](export-query.check.mjs) and [openapi.json](openapi.json) beside the three files in the React project. Run `node --test export-query.check.mjs` with Node 24.24+ on 24.x. Tests use the real Query observers and simulated responses. The Express package and demo page stay unchanged.
