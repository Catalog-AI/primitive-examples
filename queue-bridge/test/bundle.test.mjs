import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { allocate } from "../src/allocation.mjs";
import { operationKey } from "../src/bridge.mjs";
import { syntheticPlan } from "../sim/synthetic.mjs";

test("the bundled TypeScript job runs without application modules or credentials", async () => {
  const result = await build({
    entryPoints: [
      fileURLToPath(new URL("../jobs/plan-allocation.ts", import.meta.url)),
    ],
    platform: "node",
    target: "node24",
    format: "esm",
    bundle: true,
    minify: true,
    write: false,
    metafile: true,
  });
  const files = Object.keys(result.metafile.inputs);
  assert.equal(files.length, 2);
  assert.ok(
    files.every((file) =>
      /(^|\/)jobs\/(allocation\.mjs|plan-allocation\.ts)$/.test(file),
    ),
  );
  const [bundle] = result.outputFiles;
  const job = (
    await import(
      "data:text/javascript;base64," +
        Buffer.from(bundle.contents).toString("base64")
    )
  ).default;
  const input = {
    v: 1,
    operationKey: operationKey("a", "plan", 1),
    ...syntheticPlan(),
  };
  const ctx = { signal: new AbortController().signal, async progress() {} };
  assert.deepEqual(await job.run(job.input.parse(input), ctx), allocate(input));
});
