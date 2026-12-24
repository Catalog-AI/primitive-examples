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

1. In `backend/`, start `uv run fastapi dev` with the saved `REPORT_DB`.
   From the template root, run `VITE_API_URL=http://localhost:8000 bun run dev`
   and sign in as the disposable user.
2. Click **Check receipt**. If the report is pending, go to step 4. If you
   see the result, stop. If you expected a receipt but cannot find it,
   check the owner, queue and release. Never resubmit for recovery.
3. Only for a first attempt on a fresh queue, use the user's `id` from
   `GET /api/v1/users/me`. After approving that UUID and the exact batch,
   set `REPORT_APPROVED_OWNER` to the UUID in the API environment. Restart
   the API with the same `REPORT_DB`. Click **Check receipt**, then
   **Submit approved report** once. If the reply is lost, return to step 2.
   Continue only on a verified pending receipt.
4. Stop the API. From `backend/` run
   `python3 -EBS -m report_jobs work "$REPORT_DB"` once with the original
   queue and release. This picks the oldest matching job.
5. Restart the API with the same `REPORT_DB`. The accepted job needs no
   new grant. Reload the dashboard and click **Check receipt**. Expect
   two invoices. This GET checks the ID, calculation revision and input
   digest. A different user cannot read the first user’s report.

Loading the dashboard sends no report request. Submit stays disabled until
a check finds no receipt (404 with `Cache-Control: no-store`). That response
can also mean a different user or queue. It never grants approval.
