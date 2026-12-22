import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Queue, Worker } from "bullmq";
import { Client } from "pg";
import { startServices } from "./integration/services.mjs";

// One disposable package channel. The desired output is one complete current
// index. Storing a new package version never removes the previous ones.
const { database, connection, cleanup } = await startServices();
const db = new Client(database);

async function upload() {
  const { rows } = await db.query(`
    update channel set revision = revision + 1,
      packages = array_append(packages, 'app-1.0.' || revision)
    returning revision, packages`);
  return rows[0];
}

async function current() {
  return (await db.query("select revision, packages from channel")).rows[0];
}

async function rebuild(snapshot) {
  const index = snapshot.packages.toSorted();
  const saved = await db.query(
    "update channel set published=$1, entries=$2 where revision=$1",
    [snapshot.revision, index],
  );
  return saved.rowCount === 1;
}

async function run({
  mode,
  reversed = false,
  fourth = "none",
  claims,
  reload = false,
}) {
  await db.query("truncate channel");
  await db.query("insert into channel default values");
  const name = "index-" + randomUUID();
  const queue = new Queue(name, { connection });
  // Advance the real Redis state machine ourselves. This lets us put an
  // upload exactly between completion and the next job becoming active.
  const worker = new Worker(name, null, { connection, autorun: false });
  const key = "demo-stable";
  const arrivals = [];
  const reads = [];
  const writes = [];
  const trace = [];

  async function notify(snapshot) {
    arrivals.push(snapshot.revision);
    const options =
      mode === "all"
        ? {}
        : {
            deduplication: { id: key, keepLastIfActive: mode === "last" },
          };
    // Snapshot payloads are for this synthetic exercise only.
    const job = await queue.add("index", snapshot, options);
    return job.id;
  }

  async function take() {
    const token = randomUUID();
    const job = await worker.getNextJob(token, { block: false });
    if (!job) return null;
    const source = reload ? await current() : job.data;
    reads.push(source.revision);
    trace.push(job.data.revision);
    return async () => {
      if (await rebuild(source)) writes.push(source.revision);
      await job.moveToCompleted({ revision: source.revision }, token, false);
    };
  }

  try {
    const first = await notify(await upload());
    const finishFirst = await take();
    assert.ok(finishFirst);
    const second = await upload();
    const third = await upload();
    for (const update of reversed ? [third, second] : [second, third]) {
      const id = await notify(update);
      if (mode !== "all") assert.equal(id, first);
    }
    assert.equal(await queue.getActiveCount(), 1);
    assert.equal(await queue.getWaitingCount(), mode === "all" ? 2 : 0);
    await finishFirst();
    if (fourth !== "none") {
      const id = await queue.getDeduplicationJobId(key);
      assert.ok(id && id !== first);
      const next = await queue.getJob(id);
      assert.equal(await next.getState(), "waiting");
      assert.equal(next.data.revision, claims[1]);
      const finish = fourth === "active" ? await take() : null;
      assert.equal(await next.getState(), fourth);
      assert.equal(await notify(await upload()), id);
      assert.equal((await queue.getJob(id)).data.revision, claims[1]);
      if (finish) await finish();
    }
    for (let i = 0; i < arrivals.length; i++) {
      const finish = await take();
      if (!finish) break;
      await finish();
    }
    assert.equal(await take(), null);
    assert.equal(await queue.getActiveCount(), 0);
    assert.equal(await queue.getWaitingCount(), 0);
    assert.equal(await queue.getDelayedCount(), 0);
    assert.equal(await queue.getCompletedCount(), claims.length);
    assert.deepEqual(trace, claims);
    assert.equal(await queue.getDeduplicationJobId(key), null);
    const row = (await db.query("select * from channel")).rows[0];
    const expected = Array.from(
      { length: arrivals.length },
      (_, i) => "app-1.0." + i,
    );
    assert.deepEqual(row.packages, expected);
    assert.equal(row.revision, arrivals.length);
    assert.deepEqual(reads, reload ? [1, row.revision] : claims);
    const fresh = row.published === row.revision;
    assert.equal(fresh, reads.at(-1) === row.revision);
    assert.deepEqual(row.entries, fresh ? expected : []);
    assert.deepEqual(writes, fresh ? [row.revision] : []);
    return {
      mode,
      reload,
      fourth,
      arrivals,
      claims: trace,
      reads,
      writes,
      fresh,
    };
  } finally {
    await Promise.all([worker.close(), queue.close()]);
  }
}

try {
  await db.connect();
  await db.query(`create temporary table channel (
    revision int not null default 0, packages text[] not null default '{}',
    published int, entries text[] not null default '{}')`);
  const cases = [
    { mode: "all", claims: [1, 2, 3] },
    { mode: "simple", claims: [1] },
    { mode: "last", claims: [1, 3] },
    { mode: "last", reversed: true, claims: [1, 2] },
    { mode: "last", reversed: true, reload: true, claims: [1, 2] },
    { mode: "last", fourth: "waiting", claims: [1, 3] },
    { mode: "last", fourth: "waiting", reload: true, claims: [1, 3] },
    { mode: "last", fourth: "active", claims: [1, 3, 4] },
  ];
  for (const options of cases) console.log(JSON.stringify(await run(options)));
} finally {
  try {
    await db.end();
  } finally {
    cleanup();
  }
}
