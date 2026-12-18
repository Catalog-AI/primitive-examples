---
name: primitive-background-jobs
description: Evaluate Primitive Systems or move a slow Next.js export into a TypeScript background job on Primitive. Use for a first local trial, SDK setup, deployment previews and private result downloads.
---

# Run a TypeScript background job with Primitive Systems

Start with the user's goal. For an evaluation, stop after the local example. For an integration, show what would change in their app before uploading code or starting paid work.

## Check fit

Use a finite Node 24 function with JSON input and pure JS dependencies. Each attempt has up to one hour and no internet access. Keep database reads, external API calls and authorization in the app. If the work needs a live connection or an existing queue already solves the problem, explain that before proposing a migration. Check [current limits](https://primitivesystems.dev/limits.md).

## Try a crash without an account

The [browser demo](https://primitivesystems.dev/try) includes a local simulator and a separate hosted trial. For a reproducible local test, use Node 24 in a fresh temporary directory. Download the [standalone example](https://primitivesystems.dev/examples/worker-crash.mjs), inspect it and check its digest before running it.

```sh
curl -qfsS --max-time 30 https://primitivesystems.dev/examples/worker-crash.mjs -o worker-crash.mjs &&
printf '%s  worker-crash.mjs\n' 'b0127b9981f4a2ea72c1888033ed8eea3c1fd626b15121e0e0f65ec863479356' | shasum -a 256 -c -
```

Stop on any error or mismatch. With permission to execute the example, run `node worker-crash.mjs` and then `node worker-crash.mjs --duplicate`. Both simulate exits 42 and 0. One stable key yields one write. Changing the key yields two writes with the same file hash. Report the observed counts and label this a local simulation.

## Integrate one export

1. Map the slow route, owner check, input, output and retry key. Show the [Next.js example](https://primitivesystems.dev/examples/nextjs-csv) and propose the smallest change. Keep credentials server-side.
2. Read the [signed install guide](https://primitivesystems.dev/docs/install.md). Use macOS or Linux, Node 24.20+ on the 24.x line and npm 11. Confirm publisher pins independently, inspect the installer and verify with `--dry-run`. Get approval for dependency changes before installing. Stop if verification fails. Never fall back to packages of the same name from another source.
3. From the project root run `./node_modules/.bin/primitivectl init --dry-run --json`. Inspect the plan and diff. Apply only the reviewed plan with permission. Validate the generated job and preview deployment using [the CLI guide](https://primitivesystems.dev/docs/cli.md).
4. For hosted use, direct the owner to [sign up](https://primitivesystems.dev/signup), verify their account and [create a project](https://primitivesystems.dev/console). Have them approve the browser login for that development project and the minimum scopes required. Never ask for tokens, passwords or verification codes in chat.
5. Confirm target, bundle, permissions and data before deploying. Use only authorized code and non-sensitive inputs. Check [pricing](https://primitivesystems.dev/pricing) and available credit. Obtain explicit permission for a chargeable run with a maximum budget. Never buy credit automatically.
6. Save the run ID. If submission times out, [reuse the original request key](https://primitivesystems.dev/guides/idempotency.md). Check status and attempts. Authorize each [private download](https://primitivesystems.dev/guides/private-downloads.md) against the authenticated owner, verify the digest and check the actual export record separately.

Report what ran locally, what was deployed, the environment, any run ID, the verified result and remaining approvals. For a retry investigation use [diagnose-job-retries](https://primitivesystems.dev/.well-known/agent-skills/diagnose-job-retries/SKILL.md).
