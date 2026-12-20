import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import postgres from "postgres";
import { startPostgres } from "./proof-postgres.mjs";
import { recordForecast, submitForecast } from "./record-forecast.mjs";

// Compare the documented conditional update with the server function.
const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const excerpt = (await read("../docs/inventory.md")).match(
  /\x60{3}js\n([\s\S]+?)\n\x60{3}/,
)?.[1];
assert(excerpt?.includes("UPDATE stock SET forecast"));
assert(
  (await read("./record-forecast.mjs")).includes(excerpt.replace(/^/gm, "  ")),
);

// Offline, synthetic data. Only the app talks to PostgreSQL.
const root = await mkdtemp("/tmp/inventory-proof-");
let stop, sql;
try {
  await cp(
    new URL("../jobs/inventory.ts", import.meta.url),
    join(root, "inventory.ts"),
  );
  await symlink(
    join(import.meta.dirname, "node_modules"),
    join(root, "node_modules"),
    "dir",
  );
  const { default: job } = await import(
    pathToFileURL(join(root, "inventory.ts"))
  );
  stop = startPostgres(root);
  sql = postgres({
    host: root,
    port: 5432,
    user: "sample",
    database: "postgres",
    ssl: false,
    max: 3,
  });
  await sql`CREATE TABLE stock (
    id integer PRIMARY KEY, owner_id integer NOT NULL,
    units integer NOT NULL CHECK (units BETWEEN 0 AND 10000),
    seed integer NOT NULL, trials integer NOT NULL,
    revision uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
    run_id text UNIQUE, forecast jsonb
  )`;
  await sql`INSERT INTO stock(id, owner_id, units, seed, trials) VALUES (1, 7, 300, 41, 100000)`;
  const current = async () => (await sql`SELECT * FROM stock WHERE id = 1`)[0];
  const edit = (units) => sql`
    UPDATE stock SET units = ${units}, revision = gen_random_uuid(),
      run_id = NULL, forecast = NULL WHERE id = 1 AND owner_id = 7`;

  async function start(runId) {
    const row = await current();
    let accepted, input;
    const jobs = {
      runs: {
        create: async (name, args) => {
          assert.equal(name, job.name);
          assert.deepEqual(args, {
            input: { seed: 41, stock: 300, trials: 100000 },
            idempotencyKey: "stock/" + row.revision,
          });
          if (!accepted) {
            input = job.input.parse(args.input);
            accepted = { id: runId, job: name };
            throw new Error("Lost acceptance reply");
          }
          return accepted;
        },
      },
    };
    const submit = () => submitForecast(sql, jobs, 7, row.revision);
    await assert.rejects(submit(), /Lost acceptance reply/);
    assert.equal((await current()).run_id, null);
    assert.equal(await submit(), true);
    assert.equal((await current()).run_id, runId);
    assert.equal(await submitForecast(sql, {}, 7, row.revision), true);
    const output = await job.run(input, {
      signal: new AbortController().signal,
      progress: async () => {},
    });
    assert.deepEqual(output, {
      trials: 100000,
      stockouts: 49415,
      totalShortfall: 1319085,
    });
    return {
      revision: row.revision,
      run: { id: runId, job: job.name, status: "succeeded", output },
    };
  }

  const { revision } = await current();
  assert.equal(await submitForecast(sql, {}, 8, revision), false);
  assert.equal(await submitForecast(sql, {}, 7, "invalid"), false);
  for (const receipt of [
    { id: "bad/id", job: job.name },
    { id: "run", job: "wrong" },
  ]) {
    await assert.rejects(
      submitForecast(
        sql,
        { runs: { create: async () => receipt } },
        7,
        revision,
      ),
      /Unexpected inventory receipt/,
    );
  }
  const first = await start("run_1");
  const save = (revision, get, owner = 7) =>
    recordForecast(sql, { runs: { get } }, owner, revision);
  const forbidden = () => assert.fail("Unexpected provider read");
  assert.equal(await save(first.revision, forbidden, 8), false);
  assert.equal(
    await save(first.revision, () => ({ ...first.run, status: "running" })),
    false,
  );
  for (const change of [
    { id: "wrong" },
    { job: "another" },
    { output: { ...first.run.output, trials: 1 } },
    { output: { ...first.run.output, stockouts: 0 } },
    { output: { ...first.run.output, totalShortfall: -1 } },
  ]) {
    await assert.rejects(
      save(first.revision, () => ({ ...first.run, ...change })),
    );
  }
  assert.equal((await current()).forecast, null);

  // While the app awaits the result, stock changes and then returns to 300.
  assert.equal(
    await save(first.revision, async (id) => {
      assert.equal(id, first.run.id);
      await edit(250);
      await edit(300);
      return first.run;
    }),
    false,
  );
  assert.equal(await save(first.revision, forbidden), false);
  const next = await start("run_2");
  assert.notEqual(first.revision, next.revision);
  assert.deepEqual(first.run.output, next.run.output);
  assert.equal((await current()).forecast, null);

  // Both readers must reach the provider before either can write.
  const barrier = Promise.withResolvers();
  const timer = setTimeout(
    () => barrier.reject(new Error("Missing second read")),
    5000,
  );
  let reads = 0;
  const finish = () =>
    save(next.revision, async (id) => {
      assert.equal(id, next.run.id);
      if (++reads === 2) barrier.resolve();
      await barrier.promise;
      return next.run;
    });
  try {
    const writes = await Promise.all([finish(), finish()]);
    assert.equal(writes.filter(Boolean).length, 1);
    assert.equal(reads, 2);
  } finally {
    clearTimeout(timer);
  }
  assert.equal(await save(next.revision, forbidden), false);
  assert.deepEqual((await current()).forecast, next.run.output);
  await edit(300);
  assert.equal((await current()).forecast, null);
  const stale = (await current()).revision;
  assert.equal(
    await submitForecast(
      sql,
      {
        runs: {
          create: async () => {
            await edit(300);
            return { id: "run_stale", job: job.name };
          },
        },
      },
      7,
      stale,
    ),
    false,
  );
  assert.equal((await current()).run_id, null);

  // Exercise each write predicate in isolation, including a change of
  // revision that retained the same receipt and inputs.
  const same = await start("run_3");
  assert.equal(
    await save(same.revision, async () => {
      await sql`UPDATE stock SET revision = gen_random_uuid() WHERE id = 1`;
      return same.run;
    }),
    false,
  );
  assert.equal((await current()).forecast, null);
  await edit(300);
  const last = await start("run_4");
  assert.equal(
    await save(last.revision, async () => {
      await sql`UPDATE stock SET run_id = 'replacement' WHERE id = 1`;
      return last.run;
    }),
    false,
  );
  await sql`UPDATE stock SET run_id = ${last.run.id} WHERE id = 1`;
  assert.equal(
    await save(last.revision, async () => {
      await sql`UPDATE stock SET owner_id = 8 WHERE id = 1`;
      return last.run;
    }),
    false,
  );
  assert.equal((await current()).forecast, null);
  console.log(
    "Postgres forecast verified. Two concurrent completions, one write. Blocked stale, repeated and unauthorized results.",
  );
} finally {
  try {
    await sql?.end({ timeout: 2 });
  } finally {
    stop?.();
    await rm(root, { recursive: true, force: true });
  }
}
