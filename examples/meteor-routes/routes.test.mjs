import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { registerRoutes } from "./app/server/routes.mjs";
import { plan } from "./tour.mts";

// Capture the real registered Method without starting Meteor or opening a port.
function capture(directory, name) {
  let method;
  registerRoutes({
    methods(table) { method = table[name]; },
    Error: class extends Error {
      constructor(code, reason) {
        super(reason);
        this.error = code;
      }
    },
  }, directory);
  return method;
}

function queue(t) {
  const cwd = mkdtempSync(join(tmpdir(), "meteor-route-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (args, input) => execFileSync(process.execPath, args, {
    cwd, input, env: {}, encoding: "utf8", timeout: 20_000,
  });
  copyFileSync(new URL("./tour.mts", import.meta.url), join(cwd, "tour.mts"));
  copyFileSync(new URL("./route-client.mjs", import.meta.url), join(cwd, "route-client.mjs"));
  run([join(import.meta.dirname, "../first-worker.mjs"), "--init", "--from", "./tour.mts#plan"]);
  return {
    cwd,
    register: (name = "routes.plan") => capture(join(cwd, "first-job"), name),
    worker: (args, input) => JSON.parse(run(["first-job/worker.mjs", ...args], input)),
  };
}

test("the shortest tour visits the square in order and returns to the depot", () => {
  const trip = plan([[1, 1], [0, 1], [1, 0]]);
  assert.deepEqual(trip, { original: 6, blocks: 4, order: [0, 2, 1, 3, 0] });
  assert.throws(() => plan([]));
  assert.throws(() => plan(Array(17).fill([1, 1])));
  assert.throws(() => plan([[1.5, 2]]));
});

test("checking another queue or an unknown route never starts work", async t => {
  const { cwd, register, worker } = queue(t);
  const check = register("routes.check");
  await assert.rejects(check(12), { error: "unavailable" });
  assert.equal(existsSync(join(cwd, "first-job", "requests.sqlite")), false);
  await register()(16);
  await assert.rejects(check(12), { error: "unavailable" });
  assert.deepEqual(worker(["pending"]), { ids: ["round-trip-v1-16"], more: false });
});

test("a replay finds the saved request even after its result is ready", async t => {
  const { register, worker } = queue(t);
  const call = register();
  await call(12); // Discard the first reply.
  assert.deepEqual(await register("routes.check")(12), { status: "pending" });
  assert.deepEqual(await register()(12), { status: "pending" });
  assert.deepEqual(worker(["pending"]), { ids: ["round-trip-v1-12"], more: false });
  assert.equal(worker(["work-next"]).status, "succeeded");
  const saved = await register("routes.check")(12);
  assert.equal(saved.status, "ready");
  assert.equal(saved.trip.original, 122);
  assert.equal(saved.trip.blocks, 46);
  assert.deepEqual(await call(12), saved);
  assert.deepEqual(worker(["work-next"]), { status: "idle" });

  assert.deepEqual(await call(16), { status: "pending" });
  assert.equal(worker(["work-next"]).id, "round-trip-v1-16");
  const { trip } = await call(16);
  assert.equal(trip.original, 138);
  assert.equal(trip.blocks, 50);
  assert.equal(trip.order[0], 0);
  assert.equal(trip.order.at(-1), 0);
  assert.deepEqual(trip.order.slice(1, -1).sort((a, b) => a - b),
    Array.from({ length: 16 }, (_, i) => i + 1));
});

test("rejects arbitrary work and refuses an old result for changed input", async t => {
  const { register, worker } = queue(t);
  const call = register();
  for (const args of [[], ["12"], [17], [{}], [12, "extra"]]) {
    await assert.rejects(call(...args), { error: "invalid-route" });
    await assert.rejects(register("routes.check")(...args), { error: "invalid-route" });
  }
  assert.deepEqual(worker(["pending"]), { ids: [], more: false });
  worker(["request", "round-trip-v1-12"], "[[2,4]]");
  assert.equal(worker(["work-next"]).status, "succeeded");
  await assert.rejects(call(12), { error: "route-changed" });
  await assert.rejects(register("routes.check")(12), { error: "route-changed" });
  assert.deepEqual(worker(["work-next"]), { status: "idle" });
});

test("a changed worker entry leaves a new request unconfirmed", async t => {
  const { cwd, register, worker } = queue(t);
  appendFileSync(join(cwd, "tour.mts"), "\n// Changed after setup.\n");
  await assert.rejects(register()(16), { error: "unavailable" });
  assert.deepEqual(worker(["pending"]), { ids: [], more: false });
});
