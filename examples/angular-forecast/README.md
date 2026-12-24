# Add a background worker to an Angular SSR app

Will 350 units last a month? An inventory planner clicks once to find out. The stockroom app simulates 30 days of sales a million times.

Save the approved plan in an Express route, then run the forecast in a separate Node process. You can shut down the app between those steps. When the planner returns, the Angular component checks the same plan.

Use this on **one machine with a private, persistent local disk**. Keep quick calculations in the request. A static Angular site needs a backend. A disposable serverless filesystem will lose the queue.

## Try a restart

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x. Start in this example directory with no `stockroom` folder. [Generate an SSR app](https://angular.dev/cli/new) and add a worker.

```sh
npx --yes --ignore-scripts --package=@angular/cli@22.3.2 ng new stockroom --ssr --package-manager=npm --skip-git --skip-install --defaults --ai-config=none --interactive=false
cp forecast.ts stockroom/src/
cp forecast-panel.ts forecast-panel.spec.ts stockroom/src/app/
cp demo.mts stockroom/
cd stockroom
npm install --ignore-scripts --no-audit --no-fund
printf '\n/forecast-worker/\n' >> .gitignore
npx --workspaces=false --yes --ignore-scripts @primitivesystemsdev/first-worker@0.19.0 --init --forecast
node demo.mts save
node demo.mts check
```

Both commands should print **202**. Each starts a loopback Express server with [the same route](forecast.ts), makes one request and closes the server. If you missed the save reply, `check` still works. Node may print a module type warning when it reads the TypeScript route directly.

Read `forecast-worker/forecast.ts`, `src/forecast.ts` and [the demo plan](demo.mts) before running the worker with your permissions.

```sh
node forecast-worker/first-job/worker.mjs work-next --id forecast-demo-r1 --timeout-ms 30000
node demo.mts check
node forecast-worker/first-job/worker.mjs summary
```

Expect **200**. Demand exceeded stock in 64,236 of the million months, with a total shortfall of 946,868 units. The queue has one completed job and none pending.

You can also [test the component](forecast-panel.spec.ts) with Angular's HTTP testing backend. The tests simulate a lost reply, a change of account while a request is in flight and a sign-out after the forecast arrives.

```sh
npx --offline ng test --watch=false --include=src/app/forecast-panel.spec.ts
```

## Connect your signed-in app

Keep the demo workspace separate. In your own [Angular SSR app](https://angular.dev/guide/ssr) with Express 5, copy [forecast.ts](forecast.ts) to `src/` and [forecast-panel.ts](forecast-panel.ts) to `src/app/`. Ignore `/forecast-worker/` in Git and run the `--init --forecast` command once from the workspace root before building. Keep the generated directory outside `src`, `public` and `dist`. Back it up and retain it across builds.

### Register the route

In [the CLI's server template](https://github.com/angular/angular-cli/blob/1579a99caac48f965b91c98222d40f94253f923e/packages/schematics/angular/ssr/files/application-builder/server.ts.template), add the import to `src/server.ts`. Register the route at the Express API comment, after your session and CSRF middleware and before static files and Angular's catch-all.

```ts
import { mountForecast } from './forecast';

// Supply your app's authorization function here.
mountForecast(app, loadApprovedPlan);
```

Implement `loadApprovedPlan(req, revision, action)` in your app. Check the session and permission to `save` or `check` on every request. Fetch an immutable approved plan for that owner and revision. Resolve to `{ owner, revision, stock }` or `null` for no access. Use stable, never recycled alphanumeric keys of 1–24 characters and integer stock from 0 to 10,000. Never take owner or stock from the browser.

Start the built server from the workspace root. The first authorized request loads the generated client from disk. An operator can run the reviewed ID `forecast-<owner>-<revision>` with the same worker command as above.

### Show the result

Add `provideHttpClient()` from `@angular/common/http` to the providers in `src/app/app.config.ts`. Import `ForecastPanel` from `./forecast-panel` in `src/app/app.ts` and include it in the component's `imports`. In your template, bind the current access state for plan `r1`.

```html
<app-forecast-panel [session]="access" />
```

Set `access` to `null` when signed out or switching accounts. Once signed in, pass a stable object with `canSubmit: true` only for a new approved plan. For a returning planner or an uncertain submission, set `canSubmit: false`. Replace the object on account or permission changes so the panel cancels any outstanding request and clears the previous result. The flag controls the button. The server enforces permission.

The panel makes no request during prerender or page load. The submit button sends an empty POST to `/api/forecasts/r1`. **Check saved forecast** sends a GET. Both responses stay out of Angular's transfer cache.

| Response | What to do |
| --- | --- |
| 202 | The plan is saved. Run the worker separately and check again. |
| 200 | Show the result for this revision. |
| 404 | Check the account and plan access. |
| 409 | The input or calculation changed. Restore the original or approve a new revision. |
| 422 | Check the stock value and approve a corrected revision. |
| 503 or a lost reply | The outcome is unknown. Check the original queue on the same disk and retry GET before considering another save. |
