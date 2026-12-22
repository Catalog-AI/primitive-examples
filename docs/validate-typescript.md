# Validate a job in an existing TypeScript server

Check a four-unit order at 125 cents per unit. The expected total is 500 cents. The local test runs your trusted code. The CLI separately checks the manifest and builds the module. Neither needs sign-in, a global CLI or a running service.

## Keep the two installations separate

- Use Node 24.20+ on the 24.x line and npm 11 on macOS or Linux. Start in a trusted ESM project with `"type": "module"`. Include `jobs/*.ts` in its TypeScript check.
- In a separate npm project called `tool` beside the app, outside any shared workspace, follow the [signed 0.2.0 install and verification steps](https://primitivesystems.dev/docs/install). Check both pins independently. Keep the CLI and archive SDK together there. Replacing the archive SDK with the npm SDK fails the signed lockfile check.
- In the **app**, use [`@primitivesystemsdev/sdk@0.2.0`](https://github.com/primitivesystemsdev/typescript-sdk) and the pinned `esbuild@0.28.2` development dependency, including its platform binary. The CLI looks for esbuild in the app. The CLI starter imports the archive SDK and Zod, so skip `init` here.

Installation and verification may use the network. Keep your normal package-age policy. If the npm SDK is still too new, omit its import below and replace the final line with `export default job;` to check the plain job. The CLI still needs the approved builder. Wait for approval before adding any missing dependencies.

## Check the calculation

Create the following three files in the app only if their paths are unused.

`jobs/total.ts`

```ts
import { defineJob } from "@primitivesystemsdev/sdk";

const job = {
  name: "total",
  timeoutSeconds: 30,
  maxAttempts: 2,
  input: {
    parse(value: unknown) {
      if (!value || typeof value !== "object" || Array.isArray(value) ||
          !("units" in value) || Object.keys(value).length !== 1 ||
          typeof value.units !== "number" || !Number.isInteger(value.units) ||
          value.units < 1 || value.units > 1000) {
        throw new Error("Expected units from 1 to 1000");
      }
      return { units: value.units };
    },
  },
  async run({ units }: { units: number }) {
    return { cents: units * 125 };
  },
};

export default defineJob(job);
```

`jobs/total.json`

```json
{
  "name": "total",
  "timeoutSeconds": 30,
  "maxAttempts": 2,
  "inputSchema": {
    "type": "object",
    "properties": { "units": { "type": "integer", "minimum": 1, "maximum": 1000 } },
    "required": ["units"],
    "additionalProperties": false
  }
}
```

`total.test.mjs`

```js
import test from "node:test";
import assert from "node:assert/strict";
import job from "./jobs/total.ts";
import manifest from "./jobs/total.json" with { type: "json" };

test("manifest and job settings agree", () => {
  for (const key of ["name", "timeoutSeconds", "maxAttempts"]) assert.equal(job[key], manifest[key]);
});

test("total for four units, with invalid inputs rejected", async () => {
  const input = job.input.parse({ units: 4 });
  assert.deepEqual(await job.run(input), { cents: 500 });
  for (const value of [{ units: 0 }, { units: 1001 }, { units: "4" }, { units: 4, extra: 1 }]) {
    assert.throws(() => job.input.parse(value));
  }
});
```

From the app root, with no project credentials or API target configured, run the following commands.

```sh
./node_modules/.bin/tsc --noEmit &&
node --test total.test.mjs &&
../tool/node_modules/.bin/primitivectl validate jobs/total.ts --json
```

Expect two passing tests and a local `preview`. Check the file list. With the SDK it includes `node_modules/@primitivesystemsdev/sdk/index.mjs`. A build alone can succeed even if `run` is missing or the manifest specifies a different retry count.

You can also [run the exact packaged total](../verify-bundle/README.md) before upload on macOS or in a local Linux container. For the container, install both projects with Linux dependencies in disposable sibling `app/` and `tool/` directories. This optional local check matches the code and deployment settings to the preview and tests the result in a fresh Node process. It works with either version above. Use only trusted synthetic code.

Stop here. CLI 0.2.0 writes a local plan and suggests deployment even for `validate`. Ignore the plan ID and suggested command. A later upload needs separate deployment authorization and a new preview against the intended project and environment.

If you also have permission to deploy and run this example, [compare the returned JSON with the local 500-cent result](../verify-bundle/result.md). The guide keeps one request key across a lost response. Custom runs use workspace credit.
