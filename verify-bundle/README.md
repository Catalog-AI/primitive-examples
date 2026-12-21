# Check the exact packaged total before upload

The local CLI can build a job whose arithmetic is wrong. In a negative test, changing the unit rate from 125 to 126 cents passed validation. Running the packaged job caught a 504-cent total where we expected 500.

Use only the trusted [TypeScript total example](https://github.com/primitivesystemsdev/examples/blob/de00c63d8b369f600cb64be71ea59814935be273/docs/validate-typescript.md). This optional check is specific to signed CLI 0.2.0 and its pinned esbuild 0.28.2. Keep the verified tools directory beside the app. Follow all release and dependency-age checks. No network or sign-in is needed after setup.

On macOS with Node 24.20.0 and the built-in `sandbox-exec` command, put [check-bundle.mjs](check-bundle.mjs) and [smoke.sh](smoke.sh) in the app root if those names are free. Run the original type check and tests first. Run this command there.

```sh
sh smoke.sh
```

Expect `output` equal to `{"cents":500}` and `rejectedInputs` equal to 4. The script runs the signed CLI's validate command with a temporary private HOME. It compares the rebuilt bytes and JSON deployment body with the preview's digest and bodyHash before loading the bytes in a fresh Node process. It compares the bundled job name, retry count and timeout with the manifest. It passes `{"units":4}` to the job's parser and checks the structured result. It also verifies rejection of 0, 1001, a string and an extra field. Any error stops the check. No plan is applied.

We also changed only the manifest retry count. The bundled code stayed identical, but the upload hash changed. A stale preview failed the upload comparison. A new preview still needs a separate check that the settings agree with the code.

The macOS sandbox blocks network access and limits writes to the temporary directory. The child uses Node permissions, an empty environment apart from TZ and a five-second timeout. **Only use trusted synthetic code.** This check does not model the managed Linux runtime, input admission, context methods, storage, receipts, retries or charging. It is unsuitable for untrusted code. A digest confirms a match to the local preview and does not establish that source is safe. Do not generalize the builder options or body format to another version.
