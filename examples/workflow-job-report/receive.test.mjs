import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import delivery from "./delivery.json" with { type: "json" };

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "job-timings-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const file of ["receive.mts", "timings.mts"]) {
    copyFileSync(join(import.meta.dirname, file), join(cwd, file));
  }

  function run(args, exit = 0) {
    const child = spawnSync(process.execPath, args, { cwd, encoding: "utf8", timeout: 10000 });
    assert.ifError(child.error);
    assert.equal(child.status, exit, child.stderr);
    return child.stdout;
  }

  run([join(import.meta.dirname, "../first-worker.mjs"), "--init", "--from", "./timings.mts#summarize"]);
  return {
    receive(event = delivery, exit = 0) {
      writeFileSync(join(cwd, "delivery.json"), JSON.stringify(event));
      return JSON.parse(run(["receive.mts"], exit));
    },
    read(command, event = delivery, exit = 0) {
      writeFileSync(join(cwd, "delivery.json"), JSON.stringify(event));
      return run(["receive.mts", command], exit).trim();
    },
    worker: (...args) => JSON.parse(run(["first-job/worker.mjs", ...args])),
    database: join(cwd, "first-job/requests.sqlite"),
  };
}

test("one report survives a lost response, redelivery and a receiver restart", t => {
  const { receive, worker } = fixture(t);
  const { id } = delivery;
  receive(); // Discard the reply. The receiver has exited.
  assert.deepEqual(worker("pending"), { ids: [id], more: false });
  assert.deepEqual(receive(), { httpStatus: 202, receipt: { id, status: "pending" } });

  const receipt = worker("work-next");
  assert.equal(receipt.id, id);
  assert.equal(receipt.status, "succeeded");
  assert.deepEqual(worker("status", id), receipt);
  assert.deepEqual(receive(), { httpStatus: 200, receipt });
  assert.deepEqual(worker("work-next"), { status: "idle" });

  const changed = structuredClone(delivery);
  changed.payload.workflow_job.steps[0].name = "Renamed checkout";
  assert.deepEqual(receive(changed), { httpStatus: 200, receipt });
  changed.payload.repository.id++;
  assert.deepEqual(receive(changed, 1), { httpStatus: 409, receipt: null });
  assert.deepEqual(worker("result", id), {
    repositoryId: 42, jobId: 98, untimed: 1,
    longest: [{ number: 3, ms: 73000 }, { number: 2, ms: 4000 }, { number: 1, ms: 2000 }],
  });
});

test("a worker finds a saved job after the receiver exits without a redelivery", t => {
  const { receive, worker } = fixture(t);
  receive(); // Drop the response. Don't run the receiver again.
  const done = worker("work-next");
  assert.equal(done.status, "succeeded");
  assert.equal(done.id, delivery.id);
  assert.deepEqual(worker("result", done.id).longest[0], { number: 3, ms: 73000 });
  assert.deepEqual(worker("work-next"), { status: "idle" });
});

test("confirm and read only the matching delivery when an older job is waiting", t => {
  const { receive, read, worker, database } = fixture(t);
  assert.equal(read("confirm", delivery, 1), "");
  assert.equal(existsSync(database), false);

  const other = structuredClone(delivery);
  other.id = "de1e0000-0000-4000-8000-000000000002";
  other.payload.repository.id++;
  receive(other);
  receive(); // The receiver exits before we get its reply.
  const id = read("confirm");
  assert.equal(id, delivery.id);
  assert.equal(read("report", delivery, 1), "");
  assert.equal(worker("work-next", "--id", id).id, id);
  assert.deepEqual(worker("pending").ids, [other.id]);

  const before = readFileSync(database);
  assert.deepEqual(JSON.parse(read("report")).longest[0], { number: 3, ms: 73000 });
  other.id = id;
  assert.equal(read("confirm", other, 1), "");
  assert.equal(read("report", other, 1), "");
  assert.deepEqual(readFileSync(database), before);
});

test("irrelevant events and invalid or oversized inputs never reach SQLite", t => {
  const { receive, database } = fixture(t);
  assert.equal(receive({ ...delivery, name: "ping" }).httpStatus, 204);
  assert.equal(receive({ ...delivery, id: "" }, 1).httpStatus, 400);
  const event = structuredClone(delivery);
  event.payload.action = "in_progress";
  assert.equal(receive(event).httpStatus, 204);
  event.payload.action = "completed";
  const job = event.payload.workflow_job;
  job.steps = null;
  assert.equal(receive(event, 1).httpStatus, 400);
  job.steps = Array(5000).fill(delivery.payload.workflow_job.steps[0]);
  assert.equal(receive(event, 1).httpStatus, 413);
  assert.equal(existsSync(database), false);
});
