# Check the exact packaged total before upload

The local CLI can build a job whose arithmetic is wrong. In a negative test, changing the unit rate from 125 to 126 cents passed validation. Running the packaged job caught a 504-cent total where we expected 500.

Use only the trusted [TypeScript total example](https://github.com/primitivesystemsdev/examples/blob/de00c63d8b369f600cb64be71ea59814935be273/docs/validate-typescript.md). This optional check is specific to signed CLI 0.2.0 and its pinned esbuild 0.28.2. Keep the verified `tool/` directory beside the app. Follow all release and dependency-age checks. No network or sign-in is needed after setup.

Run the original type check and tests first. Put [check-bundle.mjs](check-bundle.mjs) and the script for your platform in the app root, using only unused paths.

## macOS

With Node 24.20.0 and the built-in `sandbox-exec` command, run [smoke.sh](smoke.sh) from the app root. The sandbox blocks network access and limits writes to a temporary directory.

```sh
sh smoke.sh
```

## Linux container

Use a disposable folder containing just the example. Install and verify both projects on Linux for the image's architecture. The app needs the matching Linux esbuild binary. A macOS installation will not work in the container.

```text
fixture/
  app/    jobs/, node_modules/, check-bundle.mjs, smoke-linux.sh
  tool/   node_modules/ with the verified signed CLI
```

Use a trusted local Docker engine over a Unix socket with support for `bind-recursive=disabled`. The engine must be able to read both folders. Keep credentials, real application files and proxy secrets out of the fixture and Docker configuration.

Use an already verified local Linux Node 24.20.0 image with no declared volumes. It needs `/usr/bin/env`, `/bin/sh`, `mktemp`, `id` and `node`. From `app/`, pass the image's full local ID to [smoke-linux.sh](smoke-linux.sh). In this example `NODE_IMAGE` names your verified local image.

```sh
image_id=$(docker image inspect --format '{{.Id}}' "$NODE_IMAGE") &&
sh smoke-linux.sh "$image_id"
```

The script never pulls an image. It runs as a non-root user with external networking disabled, both directories mounted read-only and a private temporary home in memory. The image ID selects local content. Verify its origin separately. Tested with the Linux ARM64 engine in Docker Desktop, Docker 29.8.2.

## What a pass means

Expect `output` equal to `{"cents":500}` and `rejectedInputs` equal to 4. The script runs the signed CLI's validate command with a temporary private HOME. It compares the rebuilt bytes and JSON deployment body with the preview's digest and bodyHash before loading the bytes in a fresh Node process. It compares the bundled job name, retry count and timeout with the manifest. It passes `{"units":4}` to the job's parser and checks the structured result. It also verifies rejection of 0, 1001, a string and an extra field. Any error stops the check. No plan is applied.

If the app uses a local helper with the same name as an installed package, [check which rate the job bundles](../docs/validate-typescript.md#which-rate-did-the-job-bundle). Both the Node test and the bundle can select the same unexpected dependency. Establish the expected value independently.

We also changed only the manifest retry count. The bundled code stayed identical, but the upload hash changed. A stale preview failed the upload comparison. A new preview still needs a separate check that the settings agree with the code.

The child uses Node permissions, an empty environment apart from TZ and a five-second timeout. **Only use trusted synthetic code.** This check does not model the managed Linux runtime, input admission, context methods, storage, receipts, retries or charging. It is unsuitable for untrusted code. A digest confirms a match to the local preview and does not establish that source is safe. Do not generalize the builder options or body format to another version.

If you also have permission to deploy and run this example, [compare the returned JSON with the local 500-cent result](result.md). The guide keeps one request key across a lost response. Custom runs use workspace credit.
