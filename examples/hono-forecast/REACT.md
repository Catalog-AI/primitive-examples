# Run a forecast from React

Mount [the Hono routes](README.md#mount-it-in-your-app) at `/forecasts` on the app’s origin. Copy [ForecastAction.tsx](ForecastAction.tsx) into the client. Keep the generated worker, queue and approval records on the server. The command-line demo alone doesn’t serve HTTP.

Render the control inside your signed-in view for one approved revision. Use the same private, persistent disk for the Hono server and worker. Supply `newApproval` only for a **new, explicitly approved** request. Keep `justApproved` false on a return visit, refresh or uncertain save. Never derive it from a GET response.

```tsx
import { ForecastAction } from "./ForecastAction";

<ForecastAction
  viewKey={viewKey}
  revision="november"
  newApproval={justApproved ? { csrfToken } : undefined}
/>
```

- Use a nonsecret `viewKey` that changes on sign-in, account switch or grant change. Remove the control immediately on sign-out or revoked approval. Each new view or revision drops the old result and cancels outstanding browser requests. Use a revision slug with letters, digits, underscores or hyphens.
- Pass the app’s current session-bound CSRF token. In `validCsrf`, verify `X-CSRF-Token` against that session. Keep `findApproved` responsible for authorization and the original key and bytes. Never use `visit.mts` for authentication.
- **Run forecast** sends one empty POST. The worker runs separately. **Check result** sends only GET, including after a lost response. Either click leaves this view read-only. Rendering makes no request. The ten-second browser deadline cannot cancel a saved job.
- For a pending request, check again after pickup. If access fails, the input conflicts or the save is unknown, check the original session, approval and queue. A missing result never authorizes another POST.
