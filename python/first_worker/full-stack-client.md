# Check a March report from the FastAPI dashboard

Use this instead of the manual POST in the [signed-in trial](full-stack-fastapi.md#optional-signed-in-trial).
Start with its mounted router and a fresh, initialized queue, the [pinned template](https://github.com/fastapi/full-stack-fastapi-template/tree/7578e890e346fad139e34ce8900fd6b72ef7ccb1)
and its installed frontend and backend dependencies. Keep the example in local development.

## Generate the client

From the template root, set `REPORT_DB` to the same absolute path you saved
for the API. The [generation script](https://github.com/fastapi/full-stack-fastapi-template/blob/7578e890e346fad139e34ce8900fd6b72ef7ccb1/scripts/generate-client.sh)
imports the app in a new process. Without that variable the report routes
disappear from the schema, even if your running API has them. The script
also runs the frontend’s auto-fixing linter. Review the resulting diff.

```sh
test -f "${REPORT_DB:-}" &&
  REPORT_DB="$REPORT_DB" bash ./scripts/generate-client.sh &&
  grep -F 'class ReportsService' frontend/src/client/sdk.gen.ts
```

Stop if generation fails or the class is missing. With the `reports` tag,
`reports-submit` becomes `ReportsService.submit` and `reports-read` becomes
`ReportsService.read`. Both use the login already configured in
[main.tsx](https://github.com/fastapi/full-stack-fastapi-template/blob/7578e890e346fad139e34ce8900fd6b72ef7ccb1/frontend/src/main.tsx).
Keep the database path and operator approval on the server.

## Add the buttons

Save [MarchReport.tsx](MarchReport.tsx) as `frontend/src/MarchReport.tsx`.
In [the dashboard](https://github.com/fastapi/full-stack-fastapi-template/blob/7578e890e346fad139e34ce8900fd6b72ef7ccb1/frontend/src/routes/_layout/index.tsx)
at `frontend/src/routes/_layout/index.tsx`, add this import.

```tsx
import MarchReport from "@/MarchReport"
```

Inside `Dashboard`, just below the welcome paragraph, add

```tsx
{currentUser && <MarchReport key={currentUser.id} />}
```

The key resets the displayed result when the user changes. The component
calls the generated client directly. This lets it handle a denied approval
locally because the template’s global query and mutation handlers sign out
on a 403. The backend still checks the signed-in owner on every request.

## Stop and resume

1. After approving the trial’s exact batch for one disposable user, set
   `REPORT_APPROVED_OWNER` to that user’s UUID in the development API
   environment. Start the API with the saved `REPORT_DB`. For the default
   local API, run `VITE_API_URL=http://localhost:8000 bun run dev` from the
   template root and sign in as that user.
2. Click **Submit approved report** once for `march`. If the reply is lost,
   use **Check receipt** only. Continue only on a verified pending receipt.
3. Stop the API. From `backend/` run
   `python3 -EBS -m report_jobs work "$REPORT_DB"` once with the original
   queue and release. This picks the oldest matching job.
4. Restart the API with the same `REPORT_DB`. The accepted job needs no
   new grant. Reload the dashboard and click **Check receipt**. Expect
   two invoices. This GET checks the ID, calculation revision and input
   digest. A different user cannot read the first user’s report.

Either button switches the component to checks only. Reloading enables
submission again but sends no report request. If the receipt is missing or
mismatched, check the owner, queue and release. Never resubmit for recovery.
