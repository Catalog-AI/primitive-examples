import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { runOnce } from "./report-once.mjs";

const open = (...states) => ({
  days: states.map((state, i) => ({ date: `2024-03-0${i + 1}`, state })),
  csv: null,
});
const ready = { days: [{ date: "2024-03-01", state: "succeeded" }], csv: "x\n" };
const fail = () => {
  throw Error("private detail");
};

function inputs(close = () => {}) {
  return {
    sql: () => [],
    jobs: {},
    who: { user: 1, team: 2, membership: 3 },
    from: "2024-03-01",
    through: "2024-03-02",
    close,
  };
}

for (const [name, report, state, exitCode] of [
  ["complete CSV", ready, "ready", 0],
  ["approved day", open("approved"), "pending", 0],
  ["waiting day after a success", open("succeeded", "waiting"), "pending", 0],
  ["busy day", open("busy"), "pending", 0],
  ["missing day before a waiting day", open("missing", "waiting"), "missing", 1],
  ["no access", null, "unavailable", 1],
  ["failed day", open("failed"), "review", 1],
  ["timed out day", open("timed_out"), "review", 1],
  ["cancelled day", open("cancelled"), "review", 1],
  ["expired day", open("expired"), "review", 1],
  [
    "split range",
    { ...open("succeeded", "succeeded"), reason: "private detail" },
    "review",
    1,
  ],
  ["malformed report", {}, "unconfirmed", 1],
])
  test(`${name}: ${state}, exit ${exitCode}`, async (t) => {
    const close = t.mock.fn();
    const result = await runOnce(() => inputs(close), {
      advance: async () => report,
    });
    assert.deepEqual(result, { state, exitCode });
    assert.equal(close.mock.callCount(), 1);
  });

test("passes the inputs to one advance, then closes once", async () => {
  const events = [];
  const given = inputs(async () => {
    await setImmediate();
    events.push("closed");
  });
  await runOnce(
    async () => {
      events.push("loaded");
      return given;
    },
    {
      advance: async (...args) => {
        const { sql, jobs, who, from, through } = given;
        assert.equal(args.length, 5);
        [sql, jobs, who, from, through].forEach((value, i) =>
          assert.equal(args[i], value),
        );
        await setImmediate();
        events.push("advanced");
        return open("waiting");
      },
    },
  );
  assert.deepEqual(events, ["loaded", "advanced", "closed"]);
});

test("closes after advance throws", async (t) => {
  const close = t.mock.fn();
  const result = await runOnce(() => inputs(close), { advance: fail });
  assert.deepEqual(result, { state: "unconfirmed", exitCode: 1 });
  assert.equal(close.mock.callCount(), 1);
});

test("does not advance when loadInputs throws", async (t) => {
  const advance = t.mock.fn();
  const result = await runOnce(fail, { advance });
  assert.deepEqual(result, { state: "unconfirmed", exitCode: 1 });
  assert.equal(advance.mock.callCount(), 0);
});

test("a close failure replaces only a zero exit", async () => {
  for (const [advance, state] of [
    [() => ready, "close_failed"],
    [() => open("waiting"), "close_failed"],
    [() => open("missing"), "missing"],
    [fail, "unconfirmed"],
  ])
    for (const close of [fail, async () => fail()])
      assert.deepEqual(await runOnce(() => inputs(close), { advance }), {
        state,
        exitCode: 1,
      });
});

test("prints nothing when every step fails", async (t) => {
  const methods = ["log", "info", "warn", "error", "debug"].map((name) =>
    t.mock.method(console, name, () => {}),
  );
  await runOnce(fail);
  await runOnce(() => inputs(fail), { advance: fail });
  for (const method of methods) assert.equal(method.mock.callCount(), 0);
});

test("uses advanceSchedule by default", async (t) => {
  // No rows means no current owner, so the real function stops before Jobs.
  const sql = t.mock.fn(() => []);
  const result = await runOnce(() => ({ ...inputs(), sql }));
  assert.deepEqual(result, { state: "unavailable", exitCode: 1 });
  assert.ok(sql.mock.callCount() > 0);
});
