# Test a first background worker in Backstage

A worker saves a CSV and exits before it can acknowledge the request. Should the next worker save it again?

The [Backstage Software Template](template/template.yaml) lets you move the interruption to either side of the write. It generates one Node.js file. The file runs two worker threads in sequence against a temporary SQLite database. All the rows are synthetic.

## Try it with Node alone

Review [first-export.mjs](template/content/first-export.mjs). From this directory, use Node 24.20+ on the 24.x line. These commands work offline without an install, account or API key.

```sh
node template/content/first-export.mjs before-write
node template/content/first-export.mjs after-write
```

| First worker exits | Writes after each delivery | What the retry did |
| --- | --- | --- |
| Before the write | `[0,1]` | Filled the empty CSV column |
| After the write | `[1,1]` | Found an existing result and left it alone |

Both runs should report `"exits":[42,0]`, `"bytes":4107` and `"secondOwnerDenied":true`. Exit 42 is deliberate. Each read checks the owner. The script checks the saved CSV against an expected SHA-256 and deletes its temporary database when done.

Both workers can do the calculation. The condition `AND csv IS NULL` protects the write. To see why the count matters, remove that condition in a throwaway copy and run `after-write` again. The CSV still matches but the assertion catches two writes.

## Try it in a Backstage portal

1. Check that your portal has the [built-in `fetch:template` action](https://backstage.io/docs/features/software-templates/builtin-actions/) at `/create/actions`.
2. Open the [Template Editor](https://backstage.io/docs/features/software-templates/writing-templates/#template-editor) at `/create/edit`. Choose **Load Template Directory** and select just [`template/`](template/). Backstage sends those files to its backend for a dry run.
3. Choose a stop point and click **Create** in the editor. In **Dry-run result**, review the generated `first-export.mjs`, copy its contents to a local file with that name and run `node first-export.mjs`. Your selection becomes the default. Passing `before-write` or `after-write` overrides it.

To offer the exercise on **Create**, copy the reviewed [`template/`](template/) directory to `packages/backend/first-csv-worker/` in a local Backstage app. Set `spec.owner` in `template.yaml` to your team. Merge this [file location](https://backstage.io/docs/features/software-templates/adding-templates/) into the existing `app-config.yaml` and ensure the backend can read that directory.

```yaml
catalog:
  locations:
    - type: file
      target: first-csv-worker/template.yaml
      rules:
        - allow: [Template]
```

If the portal already reads GitHub, you can use `type: url` and set `target` to a commit permalink for [template.yaml](https://github.com/primitivesystemsdev/examples/blob/main/examples/backstage/template/template.yaml). Keep the same location rule.

A regular task discards the generated workspace. Its first output links to the source and shows the selected command. If you change the file, point that link at your reviewed copy. This template never installs or runs the worker on the portal.

## Offer a worker developers can keep

The second output gives developers a separate SQLite project without a GitHub download. On their machine, npm fetches [the pinned package](../first-worker-package/README.md). The worker runs offline and keeps its CSV between processes. This single-user starter has no owner checks and ignores the portal's stop selection.

For offline machines, run `npm pack --ignore-scripts @primitivesystemsdev/first-worker@0.1.1` on a connected machine. Review and distribute the archive. In the second output of `template.yaml`, replace the first command with the one below, keeping the trailing `&&` in the template.

```sh
npx --workspaces=false --ignore-scripts --offline --package="$PWD/primitivesystemsdev-first-worker-0.1.1.tgz" primitive-first-worker --init
```

Run the commands in Bash or Zsh from the directory containing the archive. The absolute path keeps npm from looking for the file in a parent package.

Before rollout, run `node --test worker.test.mjs` inside the new `first-export` directory. To offer only the temporary exercise, remove the second entry from `spec.output.text`.

## What changes in an app?

The demo controls redelivery and uses one fixed request. For a real app, save the owner, request ID and approved input before dispatch. Recheck access on each download. A thread stops with its process. Arrange for a worker to pick up unfinished requests after a restart.

For an HTTP example, the [Primitive Systems Next.js starter](https://github.com/primitivesystemsdev/nextjs-background-jobs/tree/v0.1.0) drops a response and restarts both processes. Its job uses the TypeScript SDK. For a calculation without files, [compare a local forecast with the SDK job](https://github.com/primitivesystemsdev/typescript-sdk/tree/7e98d7ee3f6e2fe99f8750c40c943fc696172a51/examples/forecast).

Keep SQLite and other database reads in your app when using a hosted Primitive job. The job accepts up to 256 KiB of non-sensitive JSON and has no outbound network access. Use a worker with database access if the calculation needs live queries. See [current limits](https://primitivesystems.dev/limits).
