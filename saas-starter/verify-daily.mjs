import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Jobs } from "@primitivesystems/sdk";
import postgres from "postgres";
import spec from "../jobs/inventory.json" with { type: "json" };
import { startPostgres } from "./proof-postgres.mjs";
import { listen } from "./fixture.mjs";
import { cronTick } from "./cron.mjs";
import {
  approveDay,
  advanceDay,
  advanceSchedule,
  checkDailyDeadline,
  dailyReport,
  dailyCredit,
  catchUpOnce,
} from "./daily-inventory.mjs";

const who = { user: 7, team: 11, membership: 23 };
const site = {
  workspaceId: "ws_" + "1".repeat(32),
  projectId: "prj_" + "2".repeat(32),
  environment: "development",
};
const target = {
  ...site,
  versionId: "ver_" + "3".repeat(32),
  digest: "de0f1c65486f1a68f5764b9288dfb4e8e4ab5212a57076ef4e554d8561ea8bc0",
  maximumCreditMicroUsd: 36000,
};
const dates = ["2024-03-09", "2024-03-10", "2024-03-11"];
const key = (date) => ({ ...who, date });
const prepared = (date, units) => ({ ...key(date), units, target });
const root = await mkdtemp("/tmp/inventory-proof-");
let stop, sql, server;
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
  const { default: worker } = await import(
    pathToFileURL(join(root, "inventory.ts"))
  );
  stop = startPostgres(root);
  const connect = (search_path = "public") =>
    postgres({
      connection: { search_path },
      host: root,
      port: 5432,
      user: "sample",
      database: "postgres",
      ssl: false,
      max: 5,
    });
  sql = connect();
  await sql`CREATE TABLE users (id integer PRIMARY KEY,deleted_at timestamptz)`;
  await sql`CREATE TABLE teams (id integer PRIMARY KEY)`;
  await sql`CREATE TABLE team_members (id integer PRIMARY KEY,team_id integer,user_id integer,role text)`;
  await sql`INSERT INTO users(id) VALUES(7),(8)`;
  await sql`INSERT INTO teams VALUES(11),(12)`;
  await sql`INSERT INTO team_members VALUES(23,11,7,'owner'),(24,12,8,'owner')`;
  await sql.file(new URL("daily-inventory.sql", import.meta.url));
  const requests = [],
    runs = new Map(),
    accepted = new Map();
  const state = { drop: true, creates: 0, models: 0 };
  const version = {
    ...spec,
    id: target.versionId,
    active: true,
    digest: target.digest,
  };
  const mode = { site, version, hold: 36000 };
  let before, fixtureError;
  // Only the provider is simulated. No credentials and no outgoing traffic.
  server = createServer(async (req, res) => {
    try {
      assert.equal(req.headers.authorization, "Bearer fixture");
      requests.push([req.method, req.url]);
      const send = async (data) => {
        if (before) await before(req.url);
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(data));
      };
      if (req.url === "/v1/me")
        return await send({
          ...mode.site,
          backend: "aws",
          scopes: ["read", "run"],
        });
      if (req.url === "/v1/jobs")
        return await send({
          items: [
            {
              name: spec.name,
              activeVersionId: mode.version.id,
              versions: [mode.version],
            },
          ],
        });
      if (req.url === "/v1/estimates")
        return await send({
          reservedSeconds: mode.reserved ?? 360,
          microUsdPerSecond: 100,
          maxCreditMicroUsd: mode.hold,
        });
      if (req.url === "/v1/jobs/inventory/runs") {
        assert.equal(req.method, "POST");
        state.creates++;
        const idempotency = req.headers["idempotency-key"];
        assert.match(idempotency, /^daily-inventory\/[a-f0-9-]{36}$/);
        const chunks = [];
        for await (const b of req) chunks.push(b);
        const { input } = JSON.parse(Buffer.concat(chunks));
        let record = accepted.get(idempotency);
        if (!record) {
          const id = "run_" + (runs.size + 1).toString(16).padStart(32, "0");
          const run = {
            id,
            job: "inventory",
            versionId: target.versionId,
            status: "queued",
          };
          record = { run, input };
          accepted.set(idempotency, record);
          runs.set(id, record);
        }
        assert.deepEqual(record.input, input);
        if (state.drop) {
          state.drop = false;
          res.destroy();
          return;
        }
        // Even a completed submission receipt omits output and settlement.
        const { id, job, versionId, status } = record.run;
        return await send({ id, job, versionId, status, ...mode.receipt });
      }
      assert.equal(req.method, "GET");
      assert.ok(req.url.startsWith("/v1/runs/"));
      const { run } = runs.get(req.url.split("/").at(-1));
      return await send({ ...run, ...mode.response });
    } catch (e) {
      fixtureError = e;
      res.destroy();
    }
  });
  const baseUrl = "http://127.0.0.1:" + (await listen(server));
  const jobs = new Jobs({
    baseUrl,
    apiKey: "fixture",
    retries: 0,
    timeoutMs: 4000,
  });
  const advance = (date) => advanceDay(sql, jobs, key(date));
  const report = () => dailyReport(sql, who, dates[0], dates[2]);
  const tick = () => catchUpOnce(sql, jobs, who, dates[0], dates[2]);
  // The fixture advances the database deadline instead of sleeping.
  const expire = (
    date,
  ) => sql`UPDATE daily_inventory SET lease_until=now()-interval '1 second'
    WHERE day=${date} AND lease IS NOT NULL`;
  const settlement = {
    settlementCount: 1,
    settledAt: new Date().toISOString(),
    reservedSeconds: 360,
    usedSeconds: 60,
    releasedSeconds: 300,
  };
  async function finish(record) {
    const { input, run } = record;
    assert.equal(run.status, "queued");
    state.models++;
    run.output = await worker.run(worker.input.parse(input), {
      signal: new AbortController().signal,
      progress: async () => {},
    });
    Object.assign(run, {
      status: "succeeded",
      finishedAt: new Date().toISOString(),
      costMicroUsd: 6000,
      usage: settlement,
    });
  }

  assert.deepEqual(
    (await report()).days.map((d) => d.state),
    ["missing", "missing", "missing"],
  );
  await assert.rejects(
    approveDay(sql, prepared("9999-12-30", 2)),
    /not available/,
  );
  await assert.rejects(approveDay(sql, prepared("2025-02-29", 2)));
  await assert.rejects(
    dailyReport(sql, who, "2024-01-01", "2024-02-01"),
    /1 to 31/,
  );
  await assert.rejects(dailyReport(sql, who, dates[2], dates[0]), /1 to 31/);
  const accounts = [
    { ...who, user: 8 },
    { ...who, team: 12 },
    { ...who, membership: 24 },
  ];
  for (const a of accounts) {
    await assert.rejects(approveDay(sql, { ...prepared(dates[0], 300), ...a }));
    assert.equal(await dailyReport(sql, a, dates[0], dates[2]), null);
    assert.equal(await dailyCredit(sql, a, dates[0], dates[2]), null);
  }
  const first = prepared(dates[0], 300);
  await assert.rejects(
    sql.begin(async (tx) => {
      assert.equal(await approveDay(tx, first), "approved");
      throw Error("Source transaction rolled back");
    }),
    /rolled back/,
  );
  assert.equal((await report()).days[0].state, "missing");
  const approvals = await Promise.all(
    Array.from({ length: 12 }, () => approveDay(sql, first)),
  );
  assert.equal(approvals.filter((x) => x === "approved").length, 1);
  assert.equal(approvals.filter((x) => x === "unchanged").length, 11);
  for (const changes of [
    { units: 301 },
    { target: { ...target, maximumCreditMicroUsd: 48000 } },
  ])
    await assert.rejects(
      approveDay(sql, { ...first, ...changes }),
      /not available/,
    );
  await approveDay(sql, prepared(dates[2], 302));
  assert.equal(await advance(dates[1]), "unchanged");
  assert.equal((await report()).csv, null);
  assert.equal(requests.length, 0);
  await approveDay(sql, prepared(dates[1], 299));
  for (const a of accounts)
    assert.equal(
      await advanceDay(sql, jobs, { ...a, date: dates[0] }),
      "unchanged",
    );
  assert.equal(requests.length, 0);

  const attempts = await Promise.allSettled(
    Array.from({ length: 12 }, () => advance(dates[0])),
  );
  assert.equal(attempts.filter((t) => t.status === "rejected").length, 1);
  assert.equal(attempts.filter((t) => t.value === "unchanged").length, 11);
  assert.equal(state.creates, 1);
  assert.equal(accepted.size, 1);
  assert.equal((await report()).days[0].state, "busy");
  assert.equal(await advance(dates[0]), "unchanged");
  assert.equal((await tick()).days[0].state, "busy");
  assert.equal(state.creates, 1);
  // The worker finished before the lost acceptance response was recovered.
  await finish([...accepted.values()][0]);
  await sql.end();
  sql = connect();
  await expire(dates[0]);
  assert.equal(await advance(dates[0]), "submitted");
  assert.equal(accepted.size, 1);
  assert.equal((await report()).csv, null);
  // A correction between callbacks must never pair a new stock count with
  // an old run. Test a direct edit that bypasses approveDay.
  const frozen = { code: "23514", constraint_name: "daily_inventory_frozen" };
  await assert.rejects(
    sql`UPDATE daily_inventory SET units=299 WHERE day=${dates[0]}`,
    frozen,
  );
  await assert.rejects(
    sql`UPDATE daily_inventory SET run_id=NULL WHERE day=${dates[0]}`,
    frozen,
  );
  const finishes = await Promise.all(
    Array.from({ length: 12 }, () => advance(dates[0])),
  );
  assert.equal(finishes.filter((s) => s === "succeeded").length, 1);
  assert.equal(finishes.filter((s) => s === "unchanged").length, 11);
  const credit = () => dailyCredit(sql, who, dates[0], dates[2]);
  const partial = await credit();
  assert.equal(partial.knownCostMicroUsd, 6000);
  assert.equal(partial.totalCostMicroUsd, null);
  assert.deepEqual(
    partial.days.map((d) => d.costMicroUsd),
    [6000, null, null],
  );
  assert.equal((await report()).csv, null);

  for (const index of [1, 2]) {
    const pending = await tick();
    assert.equal(pending.days[index].state, "waiting");
    assert.equal(pending.csv, null);
    assert.equal(accepted.size, index + 1);
    assert.equal((await tick()).days[index].state, "waiting");
    await finish([...accepted.values()].at(-1));
    assert.equal((await tick()).days[index].state, "succeeded");
  }
  const complete = await report();
  await assert.rejects(
    sql`UPDATE daily_inventory SET cost_micro_usd=0 WHERE day=${dates[0]}`,
    frozen,
  );
  await assert.rejects(
    sql`UPDATE daily_inventory SET shortfall=shortfall+1 WHERE day=${dates[0]}`,
    frozen,
  );
  const saved =
    await sql`SELECT count(*)::int AS n FROM daily_inventory WHERE outcome='succeeded'`;
  assert.equal(saved[0].n, 3);
  assert.deepEqual(
    [...accepted.values()].map((x) => x.input.stock),
    [300, 299, 302],
  );
  assert.deepEqual(state, { drop: false, creates: 4, models: 3 });
  const old = requests.length;
  assert.deepEqual(await credit(), {
    days: complete.days.map((d) => ({ ...d, costMicroUsd: 6000 })),
    knownCostMicroUsd: 18000,
    totalCostMicroUsd: 18000,
  });
  assert.equal((await tick()).csv, complete.csv);
  for (const date of dates) assert.equal(await advance(date), "unchanged");
  assert.equal(requests.length, old);
  assert.equal((await report()).csv, complete.csv);
  console.log(complete.csv);
  assert.equal(fixtureError, undefined);
  console.log(
    JSON.stringify({ accepted: accepted.size, ...state, days: complete.days }),
  );

  assert.equal(
    complete.csv,
    "date_utc,stock,trials,stockouts,total_shortfall\n" +
      "2024-03-09,300,100000,49415,1319085\n" +
      "2024-03-10,299,100000,50603,1369688\n" +
      "2024-03-11,302,100000,47046,1221446\n",
  );
  const next = "2024-03-12";
  const window = async () => dailyReport(sql, who, dates[0], next);
  assert.equal((await window()).csv, null);
  assert.equal((await window()).days.at(-1).state, "missing");
  await approveDay(sql, prepared(next, 300));
  const totalBeforeOrigin = requests.length;
  await assert.rejects(
    advanceDay(sql, { baseUrl: "https://jobs.example.invalid" }, key(next)),
    /origin/,
  );
  assert.equal(requests.length, totalBeforeOrigin);
  await expire(next);
  for (const changes of [
    { site: { ...site, environment: "production" } },
    { site: { ...site, workspaceId: "ws_" + "2".repeat(32) } },
    { site: { ...site, projectId: "prj_" + "a".repeat(32) } },
    { version: { ...version, active: false } },
    { version: { ...version, digest: "f".repeat(64) } },
    { version: { ...version, id: "ver_" + "c".repeat(32) } },
    { version: { ...version, timeoutSeconds: 3600 } },
    { hold: undefined },
    { reserved: 240, hold: 24000 },
    { hold: 12000 },
    { hold: 48000 },
  ]) {
    Object.assign(mode, changes);
    await assert.rejects(advance(next), /project|version|credit hold/);
    await expire(next);
    Object.assign(mode, { site, version, reserved: 360, hold: 36000 });
  }
  assert.equal(state.creates, 4);
  const revoke = () => sql`UPDATE team_members SET role='member' WHERE id=23`;
  const restore = () => sql`UPDATE team_members SET role='owner' WHERE id=23`;
  before = async (path) => {
    if (path === "/v1/estimates") await revoke();
  };
  assert.equal(await advance(next), "unchanged");
  assert.equal(state.creates, 4);
  assert.equal(await window(), null);
  assert.equal(await report(), null);
  before = null;
  await restore();
  await expire(next);
  // A deployment changed just after preflight. No adoption of the new version.
  mode.receipt = { versionId: "ver_" + "0".repeat(32) };
  await assert.rejects(advance(next), /Check the inventory run/);
  assert.equal((await window()).csv, null);
  await expire(next);
  mode.receipt = undefined;
  assert.equal(await advance(next), "submitted");
  assert.equal(accepted.size, 4);
  await finish([...accepted.values()].at(-1));

  for (const failure of [
    { id: "run_" + "0".repeat(32) },
    { job: "report" },
    { versionId: "ver_" + "0".repeat(32) },
    { status: "unsettled" },
    { finishedAt: null },
    { usage: { ...settlement, settlementCount: 2 } },
    { usage: { ...settlement, usedSeconds: 61 } },
    { usage: { ...settlement, reservedSeconds: 359, releasedSeconds: 299 } },
    { costMicroUsd: target.maximumCreditMicroUsd + 1 },
    { output: null },
    { output: { trials: 100000, stockouts: 4, totalShortfall: 2 } },
    { output: { trials: 100000, stockouts: 1, totalShortfall: 301 } },
    { output: { trials: 10000, stockouts: 0, totalShortfall: 0 } },
  ]) {
    mode.response = failure;
    await assert.rejects(advance(next));
    assert.equal(
      (await dailyCredit(sql, who, dates[0], next)).totalCostMicroUsd,
      null,
    );
    assert.equal((await window()).csv, null);
    await expire(next);
  }
  mode.response = undefined;
  before = async (path) => {
    if (path.startsWith("/v1/runs/")) await revoke();
  };
  assert.equal(await advance(next), "unchanged");
  assert.equal(await window(), null);
  before = null;
  await restore();
  await expire(next);
  before = async (path) => {
    if (path.startsWith("/v1/runs/")) await expire(next);
  };
  assert.equal(await advance(next), "unchanged");
  before = null;
  assert.equal((await window()).csv, null);
  assert.equal(await advance(next), "succeeded");
  assert.equal((await window()).csv.split("\n").length, 6);
  // A daily invocation needs room to collect yesterday and submit today.
  // Complete every calculation before the following scheduled invocation.
  const series = ["2024-04-01", "2024-04-02", "2024-04-03"];
  const scheduled = (through) =>
    advanceSchedule(sql, jobs, who, series[0], through);
  const offset = accepted.size;
  for (const [index, day] of series.entries()) {
    await approveDay(sql, prepared(day, 300 + index));
    const result = await scheduled(day);
    assert.deepEqual(
      result.days.map((d) => d.state),
      [...Array(index).fill("succeeded"), "waiting"],
    );
    assert.equal(result.csv, null);
    assert.equal(accepted.size, offset + index + 1);
    await finish([...accepted.values()].at(-1));
  }
  const last = series.at(-1);
  assert.equal((await dailyReport(sql, who, series[0], last)).csv, null);
  const final = await scheduled(last);
  assert.deepEqual(
    final.csv
      .trimEnd()
      .split("\n")
      .slice(1)
      .map((row) => row.split(",").slice(0, 2)),
    series.map((date, index) => [date, String(300 + index)]),
  );
  const calls = requests.length;
  assert.equal((await scheduled(last)).csv, final.csv);
  assert.equal(requests.length, calls);
  console.log("Three daily submissions. A final read collected the last day.");

  // Never submit over a missing date or a prior job still in progress.
  const gap = "2024-04-04";
  const later = "2024-04-05";
  await approveDay(sql, prepared(later, 298));
  assert.equal((await scheduled(later)).days.at(-1).state, "approved");
  assert.equal(requests.length, calls);
  await approveDay(sql, prepared(gap, 299));
  assert.equal((await scheduled(later)).days.at(-2).state, "waiting");
  assert.equal((await scheduled(later)).days.at(-1).state, "approved");
  assert.equal(accepted.size, offset + 4);

  // A retry can recover a finished run with little retention time left.
  // Use the second step to read it. Never also submit the following date.
  const lost = "2024-05-01";
  const tomorrow = "2024-05-02";
  await approveDay(sql, prepared(lost, 300));
  await approveDay(sql, prepared(tomorrow, 301));
  const recover = () => advanceSchedule(sql, jobs, who, lost, tomorrow);
  const previous = accepted.size;
  state.drop = true;
  await assert.rejects(recover());
  assert.equal(accepted.size, previous + 1);
  const pending = [...accepted.values()].at(-1);
  assert.equal((await recover()).days[0].state, "busy");
  await finish(pending);
  await expire(lost);
  const retryAt = requests.length;
  const recovered = await recover();
  assert.deepEqual(
    recovered.days.map((day) => day.state),
    ["succeeded", "approved"],
  );
  assert.equal(accepted.size, previous + 1);
  assert.deepEqual(
    requests.slice(retryAt).filter(([, url]) => url.includes("/runs")),
    [
      ["POST", "/v1/jobs/inventory/runs"],
      ["GET", "/v1/runs/" + pending.run.id],
    ],
  );
  pending.run.output = null; // The provider no longer holds this result.
  assert.ok((await dailyReport(sql, who, lost, lost)).csv);
  assert.equal((await recover()).days[1].state, "waiting");
  assert.equal(accepted.size, previous + 2);
  console.log("Recovered a finished run and saved its result in one callback.");

  // If collection fails, the receipt must survive. After the lease ends,
  // retry the read alone without a second submission or a fabricated CSV.
  const retryDay = "2024-05-03";
  await approveDay(sql, prepared(retryDay, 302));
  const collect = () => advanceSchedule(sql, jobs, who, retryDay, retryDay);
  state.drop = true;
  await assert.rejects(collect());
  const incomplete = [...accepted.values()].at(-1);
  await finish(incomplete);
  await expire(retryDay);
  mode.response = { output: null };
  await assert.rejects(collect(), { name: "ZodError" });
  mode.response = undefined;
  assert.equal((await collect()).csv, null);
  await expire(retryDay);
  const posts = state.creates;
  assert.ok((await collect()).csv);
  assert.equal(state.creates, posts);

  // The customer needs June 6 even while earlier independent days are open.
  // A deadline monitor must work without starting a job.
  const firstOpen = "2024-06-01";
  const due = "2024-06-06";
  const inspect = () => checkDailyDeadline(sql, who, firstOpen, due);
  const beforeDeadline = requests.length;
  assert.equal((await inspect()).due.state, "missing");
  for (let n = 2; n <= 6; n++)
    await approveDay(sql, prepared("2024-06-0" + n, 300 + n));
  const planned = await inspect();
  assert.deepEqual(planned.due, { date: due, state: "approved" });
  assert.equal(planned.olderOpen.length, 5);
  assert.equal(planned.rangeReady, false);
  assert.equal(
    await checkDailyDeadline(sql, { ...who, user: 8 }, firstOpen, due),
    null,
  );
  // A missing first day blocks the chronological export.
  await advanceSchedule(sql, jobs, who, firstOpen, due);
  assert.equal(requests.length, beforeDeadline);

  const beforeDue = state.creates;
  const oneDay = () => advanceSchedule(sql, jobs, who, due, due);
  assert.equal((await oneDay()).csv, null);
  const today = [...accepted.values()].at(-1);
  assert.equal(today.input.stock, 306);
  await finish(today);
  // Provider success alone cannot mark the deadline met.
  assert.equal((await inspect()).due.state, "waiting");
  assert.ok((await oneDay()).csv);
  assert.equal(state.creates, beforeDue + 1);
  const afterSave = requests.length;
  const checked = await inspect();
  assert.deepEqual(checked.due, { date: due, state: "succeeded" });
  assert.deepEqual(checked.olderOpen, planned.olderOpen);
  assert.equal(checked.rangeReady, false);
  assert.equal((await dailyReport(sql, who, firstOpen, due)).csv, null);
  assert.equal((await checkDailyDeadline(sql, who, due, due)).rangeReady, true);
  assert.equal(requests.length, afterSave);
  console.log("June 6 saved. Five older dates open. Full export withheld.");

  // Call the cron helper as a route would, against the same database.
  const cronDay = "2024-07-01";
  const cronSecret = "fixture-cron-secret";
  let loads = 0;
  const invoke = async (options) => {
    const o = {
      method: "GET",
      query: "",
      token: cronSecret,
      secret: cronSecret,
      day: cronDay,
      actor: who,
      ...options,
    };
    const response = await cronTick(
      new Request("https://app.example.invalid/api/cron" + o.query, {
        method: o.method,
        headers: o.token === null ? {} : { authorization: "Bearer " + o.token },
      }),
      o.secret,
      async () => {
        loads++;
        if (o.failure) throw o.failure;
        return { sql, jobs, who: o.actor, from: o.day, through: o.day };
      },
    );
    assert.equal(response.headers.get("cache-control"), "no-store");
    return [response.status, await response.text()];
  };
  const says = (status, state) => [status, JSON.stringify({ state })];
  const cronRow = async () => [
    ...(await sql`SELECT * FROM daily_inventory WHERE day=${cronDay}`),
  ];
  await approveDay(sql, prepared(cronDay, 300));
  const untouched = await cronRow();
  const cronRequests = requests.length;
  for (const [status, options] of [
    [405, { method: "HEAD" }],
    [405, { method: "POST" }],
    [400, { query: "?through=2024-07-02" }],
    [400, { query: "?" }],
    [401, { token: null }],
    [401, { token: "another-cron-secret" }],
    [401, { secret: undefined }],
    [401, { secret: undefined, token: "undefined" }],
    [401, { secret: "short", token: "short" }],
    [401, { secret: " ".repeat(16), token: " ".repeat(16) }],
  ])
    assert.deepEqual(await invoke(options), says(status, "rejected"));
  assert.equal(loads, 0);
  assert.equal(requests.length, cronRequests);
  assert.deepEqual(await cronRow(), untouched);

  // Vercel can deliver one tick twice. Both calls share a single run.
  const cronRuns = accepted.size;
  const cronPosts = state.creates;
  assert.deepEqual(await Promise.all([invoke(), invoke()]), [
    says(202, "pending"),
    says(202, "pending"),
  ]);
  assert.equal(loads, 2);
  assert.deepEqual(await invoke(), says(202, "pending"));
  await finish([...accepted.values()].at(-1));
  assert.deepEqual(await invoke(), says(200, "ready"));
  const collected = requests.length;
  assert.deepEqual(await invoke(), says(200, "ready"));
  assert.equal(requests.length, collected);
  assert.equal(accepted.size, cronRuns + 1);
  assert.equal(state.creates, cronPosts + 1);

  // A failed run stays failed, and later ticks never replace it.
  const cronFailed = { day: "2024-07-02" };
  await approveDay(sql, prepared(cronFailed.day, 301));
  assert.deepEqual(await invoke(cronFailed), says(202, "pending"));
  mode.response = {
    status: "failed",
    finishedAt: new Date().toISOString(),
    costMicroUsd: 6000,
    usage: settlement,
  };
  assert.deepEqual(await invoke(cronFailed), says(409, "review"));
  mode.response = undefined;
  const reviewed = requests.length;
  assert.deepEqual(await invoke(cronFailed), says(409, "review"));
  assert.deepEqual(
    await invoke({ day: "2024-07-03" }),
    says(409, "missing"),
  );
  assert.deepEqual(
    await invoke({ actor: { ...who, user: 8 } }),
    says(409, "unavailable"),
  );
  assert.deepEqual(
    await invoke({ failure: Error("private connection detail") }),
    says(503, "unconfirmed"),
  );
  assert.equal(requests.length, reviewed);
  assert.equal(accepted.size, cronRuns + 2);

  // The reply is lost after acceptance. A tick after the lease reuses the run.
  const cronLost = { day: "2024-07-04" };
  await approveDay(sql, prepared(cronLost.day, 302));
  state.drop = true;
  assert.deepEqual(await invoke(cronLost), says(503, "unconfirmed"));
  assert.deepEqual(await invoke(cronLost), says(202, "pending"));
  await expire(cronLost.day);
  assert.deepEqual(await invoke(cronLost), says(202, "pending"));
  assert.equal(accepted.size, cronRuns + 3);
  assert.equal(state.creates, cronPosts + 4);
  console.log("Cron denied before any effect. A duplicate tick shared one run.");

  // Run the actual command in fresh processes. Intercept only the SDK fetch
  // in this fixture, keeping the command's production origin check intact.
  const mock = join(root, "mock.mjs");
  await writeFile(
    mock,
    `const send = globalThis.fetch;
     globalThis.fetch = (address, init) => {
       const url = new URL(address);
       if (url.origin !== "https://primitivesystems.dev") throw Error();
       return send("${baseUrl}" + url.pathname + url.search, init);
     };`,
  );
  const day = "2024-07-05";
  const command = (args = [], settings = {}) =>
    new Promise((resolve) => {
      execFile(
        process.execPath,
        ["--import", mock, "saas-starter/railway.mjs", ...args],
        {
          cwd: join(import.meta.dirname, ".."),
          timeout: 15000,
          env: {
            PGHOST: root,
            PGUSER: "sample",
            POSTGRES_URL: "postgres:///postgres",
            INVENTORY_WINDOW: JSON.stringify({ who, from: day, through: day }),
            JOBS_API_URL: "https://primitivesystems.dev",
            JOBS_API_KEY: "fixture",
            ...settings,
          },
        },
        (error, stdout, stderr) =>
          resolve([error ? error.code : 0, stdout, stderr]),
      );
    });
  const approved = ["--advance-approved"];
  const start = requests.length;
  const prior = accepted.size;
  assert.deepEqual(await command(approved), [1, "missing\n", ""]);
  assert.equal(await approveDay(sql, prepared(day, 300)), "approved");
  // Even with service credentials present, a status check cannot submit.
  assert.deepEqual(await command(), [0, "pending\n", ""]);
  assert.deepEqual(
    await command([], { JOBS_API_KEY: "", JOBS_API_URL: "" }),
    [0, "pending\n", ""],
  );
  for (const args of [["--advance"], [...approved, "--again"]])
    assert.deepEqual(await command(args), [1, "invalid_config\n", ""]);
  for (const invalid of [
    { JOBS_API_URL: baseUrl },
    { JOBS_API_KEY: "" },
    { INVENTORY_WINDOW: "private detail" },
    {
      INVENTORY_WINDOW: JSON.stringify({ who, from: day, through: "2024-08-05" }),
    },
    { INVENTORY_WINDOW: JSON.stringify({ who, from: day, through: "2024-07-04" }) },
  ])
    assert.deepEqual(await command(approved, invalid), [
      1,
      "invalid_config\n",
      "",
    ]);
  assert.equal(requests.length, start);

  state.drop = true;
  const both = await Promise.all([command(approved), command(approved)]);
  assert.deepEqual(both.sort(), [
    [0, "pending\n", ""],
    [1, "unconfirmed\n", ""],
  ]);
  assert.equal(accepted.size, prior + 1);
  const recoveredRun = [...accepted.values()].at(-1);
  await finish(recoveredRun);
  await expire(day);
  assert.deepEqual(await command(approved), [0, "ready\n", ""]);
  assert.equal(accepted.size, prior + 1);
  const done = requests.length;
  const statusOnly = await command([], { JOBS_API_KEY: "", JOBS_API_URL: "" });
  assert.deepEqual(statusOnly, [0, "ready\n", ""]);
  assert.equal(requests.length, done);
  assert.deepEqual(
    requests.slice(start).filter(([, url]) => url.includes("/runs")),
    [
      ["POST", "/v1/jobs/inventory/runs"],
      ["POST", "/v1/jobs/inventory/runs"],
      ["GET", "/v1/runs/" + recoveredRun.run.id],
    ],
  );
  console.log(
    "Two command launches shared one run. A later process saved the result.",
  );

  // Opt in to a virtual clock. Each trial owns a separate team in the
  // disposable database so only the arrival times can affect the comparison.
  if (process.argv.includes("--timing")) {
    let trials = 0,
      reference;
    async function simulate(period, lag, skip = -1) {
      const id = 100 + ++trials;
      const actor = { user: 7, membership: id, team: id };
      await sql`INSERT INTO teams VALUES(${id})`;
      await sql`INSERT INTO team_members VALUES(${id},${id},7,'owner')`;
      for (let i = 0; i < 2; i++)
        assert.equal(
          await approveDay(sql, { ...prepared(dates[i], 300 - i), ...actor }),
          "approved",
        );

      const start = runs.size;
      let saved = 0,
        waiting;
      for (let tick = 0; tick < 1800; tick += period) {
        if (tick === skip) continue;
        if (waiting && tick >= waiting.ready) {
          await finish(waiting.record);
          waiting = null;
        }
        const prior = runs.size;
        const report = await advanceSchedule(
          sql,
          jobs,
          actor,
          dates[0],
          dates[1],
        );
        const count = report.days.filter((d) => d.state === "succeeded").length;
        const now = tick + (count - saved) * 15;
        saved = count;
        if (runs.size > prior) {
          assert.ok(!waiting);
          assert.equal(runs.size, prior + 1);
          waiting = {
            record: [...runs.values()].at(-1),
            ready: now + 5 + 90 + lag,
          };
        }
        if (!report.csv) continue;
        assert.equal(runs.size - start, 2);
        assert.equal(
          (await checkDailyDeadline(sql, actor, dates[0], dates[1])).rangeReady,
          true,
        );
        reference ??= report.csv;
        assert.equal(report.csv, reference);
        return now;
      }
      assert.fail("No verified CSV within the simulated window");
    }
    for (const period of [60, 120, 300]) {
      for (const lag of period === 60 ? [0, 10, 11, 25, 26] : [0]) {
        const normal = await simulate(period, lag);
        const missed = [];
        for (let skip = 0; skip <= normal; skip += period)
          missed.push(await simulate(period, lag, skip));
        const worst = Math.max(...missed);
        const next = (seconds) => Math.ceil(seconds / period) * period;
        assert.equal(normal, next(95 + lag) + next(110 + lag) + 15);
        assert.equal(worst, normal + period);
        console.log({ period, lag, normal, worst, latest: worst + period - 1 });
      }
    }
    console.log(trials + " schedules delivered the same CSV.");
  }

  // Two individually valid reports from different model builds must
  // not become one unlabelled series.
  const preceding = "2024-03-08";
  const changed = {
    ...target,
    versionId: "ver_" + "7".repeat(32),
    digest: "7".repeat(64),
  };
  await approveDay(sql, { ...prepared(preceding, 303), target: changed });
  const alternate = {
    ...mode.version,
    id: changed.versionId,
    digest: changed.digest,
  };
  mode.version = alternate;
  mode.receipt = { versionId: changed.versionId };
  mode.response = { versionId: changed.versionId };
  assert.equal(await advance(preceding), "submitted");
  await finish([...accepted.values()].at(-1));
  assert.equal(await advance(preceding), "succeeded");
  assert.ok((await dailyReport(sql, who, preceding, preceding)).csv);
  const mixed = await dailyReport(sql, who, preceding, dates[0]);
  assert.equal(mixed.csv, null);
  assert.match(mixed.reason, /model/);
  const split = await checkDailyDeadline(sql, who, preceding, dates[0]);
  assert.equal(split.rangeReady, false);
  assert.deepEqual(split.olderOpen, []);
  assert.equal(split.review, mixed.reason);
  Object.assign(mode, { version, receipt: undefined, response: undefined });
  const missed = "2024-03-13";
  // Create an old fixture without changing a real approval timestamp.
  await sql`INSERT INTO daily_inventory
    (membership_id, owner_id, team_id, day, units, target, approved_at)
    VALUES (${who.membership}, ${who.user}, ${who.team}, ${missed}, 303,
            ${sql.json(target)}, now()-interval '8 days')`;
  await assert.rejects(
    sql`UPDATE daily_inventory SET approved_at=now() WHERE day=${missed}`,
    frozen,
  );
  const n = requests.length;
  assert.equal(await advance(missed), "unchanged");
  assert.equal(requests.length, n);
  assert.equal(
    (await dailyReport(sql, who, missed, missed)).days[0].state,
    "expired",
  );
  assert.equal(await approveDay(sql, prepared(missed, 303)), "unchanged");
  assert.equal(await advance(missed), "unchanged");
  assert.equal(requests.length, n);

  const failed = "2024-03-14";
  await approveDay(sql, prepared(failed, 1));
  assert.equal(await advance(failed), "submitted");
  mode.response = {
    status: "failed",
    finishedAt: new Date().toISOString(),
    costMicroUsd: 6000,
    usage: settlement,
  };
  assert.equal(await advance(failed), "failed");
  assert.equal(await advance(failed), "unchanged");
  const stopped = await dailyReport(sql, who, failed, failed);
  assert.equal(stopped.days[0].state, "failed");
  assert.equal(stopped.csv, null);
  assert.equal(
    (await dailyCredit(sql, who, failed, failed)).totalCostMicroUsd,
    6000,
  );
  const creditGap = await dailyCredit(sql, who, missed, failed);
  assert.equal(creditGap.totalCostMicroUsd, null);
  assert.equal(creditGap.knownCostMicroUsd, 6000);
  const cancelled = "2024-03-15";
  await approveDay(sql, prepared(cancelled, 10));
  assert.equal(await advance(cancelled), "submitted");
  mode.response = {
    status: "cancelled",
    finishedAt: new Date().toISOString(),
    costMicroUsd: 0,
    usage: { ...settlement, usedSeconds: 0, releasedSeconds: 360 },
  };
  assert.equal(await advance(cancelled), "cancelled");
  const combined = await dailyCredit(sql, who, failed, cancelled);
  assert.deepEqual(
    combined.days.map((d) => d.costMicroUsd),
    [6000, 0],
  );
  assert.equal(combined.totalCostMicroUsd, 6000);
  console.log(
    "Four requests, three runs and 18,000 microdollars settled. A failed day used 6,000 with no CSV.",
  );
  // An accepted job can outlive the app membership that owns its receipt.
  mode.response = undefined;
  await sql`INSERT INTO teams VALUES(13)`;
  await sql`INSERT INTO team_members VALUES(25,13,7,'owner'),(26,13,8,'owner'),(27,11,8,'owner')`;
  const original = { user: 7, team: 13, membership: 25 };
  const successor = { user: 8, team: 13, membership: 26 };
  const policy = new URL("daily-inventory-team.sql", import.meta.url);
  const conflict = {
    code: "23505",
    constraint_name: "daily_inventory_team_dates_pkey",
  };
  const handoff = async (db, date, guarded) => {
    const snapshot = { ...prepared(date, 303), ...original };
    const second = { ...snapshot, ...successor };
    const selection = { ...successor, date };
    const count = accepted.size;
    assert.equal(await approveDay(db, snapshot), "approved");
    state.drop = true;
    await assert.rejects(advanceDay(db, jobs, { ...original, date }));
    assert.equal(accepted.size, count + 1);
    const seen = requests.length;
    const hidden = await dailyReport(db, successor, date, date);
    assert.equal(hidden.days[0].state, "missing");
    assert.equal(hidden.csv, null);
    const usage = await dailyCredit(db, successor, date, date);
    assert.equal(usage.knownCostMicroUsd, null);
    assert.equal(usage.totalCostMicroUsd, null);
    assert.equal(await advanceDay(db, jobs, selection), "unchanged");
    assert.equal(requests.length, seen);
    if (!guarded) {
      assert.equal(await approveDay(db, second), "approved");
      assert.equal(await advanceDay(db, jobs, selection), "submitted");
      assert.equal(accepted.size, count + 2);
      return;
    }
    await assert.rejects(approveDay(db, second), conflict);
    assert.equal(await approveDay(db, snapshot), "unchanged");
    await db`DELETE FROM team_members WHERE id=25`;
    assert.equal(await dailyReport(db, original, date, date), null);
    assert.equal(await dailyCredit(db, original, date, date), null);
    await assert.rejects(approveDay(db, second), conflict);
    assert.equal(await advanceDay(db, jobs, selection), "unchanged");
    assert.equal(accepted.size, count + 1);
    assert.equal(requests.length, seen);
  };

  // Keep the baseline in a separate schema. Both cases commit each
  // approval before making any provider request.
  await sql`CREATE SCHEMA independent`;
  const baseline = connect("independent,public");
  try {
    await baseline.file(new URL("daily-inventory.sql", import.meta.url));
    await handoff(baseline, "2024-04-01", false);
    // Refuse to install over two existing approvals for a single team date.
    await assert.rejects(
      baseline.begin((tx) => tx.file(policy)),
      conflict,
    );
  } finally {
    await baseline.end();
  }
  await sql.begin((tx) => tx.file(policy));
  // Backfilled dates stay claimed, but a different team can use that date.
  await assert.rejects(
    approveDay(sql, { ...prepared(dates[0], 300), user: 8, membership: 27 }),
    conflict,
  );
  // Rolling back the source transaction must also free the team date.
  await assert.rejects(
    sql.begin(async (tx) => {
      assert.equal(
        await approveDay(tx, { ...prepared(dates[0], 300), ...original }),
        "approved",
      );
      throw Error("Source transaction rolled back");
    }),
    /rolled back/,
  );
  const claims = await Promise.allSettled(
    [original, successor].map((actor) =>
      approveDay(sql, { ...prepared(dates[0], 300), ...actor }),
    ),
  );
  assert.equal(claims.filter((r) => r.value === "approved").length, 1);
  const blocked = claims.find((r) => r.status === "rejected");
  assert.equal(blocked?.reason?.constraint_name, conflict.constraint_name);
  await handoff(sql, "2024-04-02", true);
  console.log(
    "Lost reply and new owner on two separate days. Two accepted runs under membership approvals. One under the team rule, even after removing the first owner.",
  );

  await sql`UPDATE users SET deleted_at=now() WHERE id=7`;
  assert.equal(await report(), null);
  assert.equal(fixtureError, undefined);
  console.log(
    "Rejected unapproved destinations, changed versions and estimates, expired approval, incorrect results and settlement, lease loss and revoked membership.",
  );
} finally {
  if (server) {
    server.closeAllConnections();
    server.close();
  }
  await sql?.end();
  stop?.();
  await rm(root, { recursive: true, force: true });
}
