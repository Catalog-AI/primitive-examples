import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { hash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { SignJWT } from "jose";
import { fixture, listen } from "./fixture.mjs";
import { prepare, revision, withCheckout } from "./proof-app.mjs";
import { startPostgres } from "./proof-postgres.mjs";
import { delivery } from "./proof-completions.mjs";

assert(
  process.getuid?.() > 0 && ["linux", "darwin"].includes(process.platform),
);
const both = process.argv[2] === "--both";
const monthly = process.argv[2] === "--monthly";
const args = process.argv.slice(both || monthly ? 3 : 2);
assert(
  args.length <= 1,
  "Pass only an optional checkout of nextjs/saas-starter",
);
if (both) {
  // Share one checkout. Each child checks every digest again in prepare().
  await withCheckout(args[0], (checkout) => {
    for (const mode of [[], ["--monthly"]]) {
      execFileSync(process.execPath, [process.argv[1], ...mode, checkout], {
        stdio: "inherit",
      });
    }
  });
  process.exit(0);
}
const read = (file) => readFile(new URL(file, import.meta.url), "utf8");
const [guide, route] = await Promise.all([
  read("./README.md"),
  read("./app/api/forecasts/route.ts"),
]);
const snippets = [...guide.matchAll(/\x60{3}ts\n([\s\S]+?)\n\x60{3}/g)];
assert.equal(snippets.length, 2);
const stripIndent = (source) => source.replace(/^ +/gm, "");
for (const [, snippet] of snippets)
  assert.ok(
    stripIndent(route).includes(stripIndent(snippet)),
    "Update the documented route excerpt",
  );
const root = await mkdtemp("/tmp/inventory-proof-");
const app = join(root, "app");
const secret = randomBytes(32).toString("hex");
const env = {
  PATH: process.env.PATH,
  LC_ALL: "C",
  HOME: root,
  NEXT_TELEMETRY_DISABLED: "1",
  PGHOST: root,
  PGPORT: "5432",
  PGDATABASE: "postgres",
  PGUSER: "sample",
  POSTGRES_URL: "postgres:///postgres",
  AUTH_SECRET: secret,
  JOBS_API_KEY: "fixture",
};
const run = (cmd, args, input, cwd = root) =>
  execFileSync(cmd, args, {
    cwd,
    env,
    input,
    timeout: 120000,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "inherit"],
  });
const sql = (query) =>
  run("psql", ["-XqAt", "-v", "ON_ERROR_STOP=1"], query).trim();
const hook = delivery(env);
const next = "node_modules/next/dist/bin/next";
let stopPostgres, service, child;
async function session(id) {
  const expires = new Date(Date.now() + 3600000).toISOString();
  return (
    "session=" +
    (await new SignJWT({ user: { id }, expires })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(secret)))
  );
}
async function start() {
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  env.BASE_URL = "http://127.0.0.1:" + port;
  child = spawn(
    process.execPath,
    [next, "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      cwd: app,
      env,
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
  for (let i = 0; i < 150; i++) {
    assert.equal(child.exitCode, null, "Next exited");
    const response = await fetch(env.BASE_URL + "/forecasts", {
      signal: AbortSignal.timeout(3000),
    }).catch(() => null);
    if (response) {
      assert.equal(response.status, 200);
      assert.match(await response.text(), /Run simulation/);
      return;
    }
    await pause(100);
  }
  throw Error("Next did not start");
}
async function stop() {
  if (child && child.exitCode === null && child.signalCode === null) {
    const done = once(child, "exit");
    child.kill("SIGKILL");
    await done;
  }
  child = null;
}
try {
  const migration = await prepare(app, args[0]);
  const jobs = join(app, "jobs");
  for (const file of ["inventory-report.ts", "inventory.ts"])
    await cp(join(import.meta.dirname, "../jobs", file), join(jobs, file));
  const { default: job } = await import(
    pathToFileURL(join(jobs, "inventory-report.ts"))
  );
  service = await fixture(job);
  env.JOBS_API_URL = service.url;
  const { runs, state } = service;
  stopPostgres = startPostgres(root);
  sql(migration);
  sql(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
  sql(`INSERT INTO users(email, password_hash) VALUES ('one@example.invalid','-'), ('two@example.invalid','-');
    INSERT INTO teams(name) VALUES ('Test');
    INSERT INTO team_members(user_id,team_id,role) VALUES (1,1,'owner'),(2,1,'member');`);
  // Migrate a pending request from an older copy, then retry the migration.
  const previous = randomUUID();
  sql(`INSERT INTO inventory_reports(request_id, owner_id, membership_id, stock, seed, trials)
       VALUES ('${previous}', 2, 2, 300, 41, 100000)`);
  const reserve = await read("./reserve-requests.sql");
  sql(reserve);
  sql(reserve);
  assert.equal(
    sql("SELECT request_id FROM inventory_report_requests"),
    previous,
  );
  sql("DELETE FROM inventory_reports WHERE owner_id = 2");
  // An older route during rollout still attempts an insert after cleanup.
  assert.equal(
    sql(`INSERT INTO inventory_reports(request_id, owner_id, membership_id, stock, seed, trials)
         VALUES ('${previous}', 2, 2, 300, 41, 100000)
         ON CONFLICT (request_id) DO NOTHING RETURNING request_id`),
    "",
  );
  run(process.execPath, [next, "build", "--webpack"], undefined, app);
  if (!monthly) hook.enable();
  await start();
  const [one, two] = await Promise.all([session(1), session(2)]);
  const id = randomUUID();
  const order = { id, stock: 300, ...(monthly ? { monthly: true } : {}) };
  const status = "?id=" + id;
  const download = status + "&download=1";
  async function request(
    code,
    cookie = one,
    query = "",
    body,
    origin = env.BASE_URL,
  ) {
    const response = await fetch(env.BASE_URL + "/api/forecasts" + query, {
      headers: { cookie, origin, "Content-Type": "application/json" },
      method: body ? "POST" : "GET",
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
    if (state.failure) throw state.failure;
    assert.equal(
      response.status,
      code,
      "HTTP " + response.status + ", expected " + code,
    );
    assert.match(response.headers.get("cache-control"), /no-store/);
    const text = await response.text();
    if (code !== 200)
      assert.doesNotMatch(text, /total_shortfall|trial,stock,demand/);
    if (response.headers.get("content-type").startsWith("text/csv")) {
      assert.equal(
        response.headers.get("content-disposition"),
        'attachment; filename="inventory.csv"',
      );
      return text;
    }
    assert.doesNotMatch(
      text,
      /submission_id|run_[a-f0-9]{32}|evt_\d+|Bearer|fixture|file_0/,
    );
    return JSON.parse(text);
  }
  // Retired requests cannot be submitted again, even after input cleanup.
  await request(404, two, "", { ...order, id: previous });
  await request(401, "");
  await request(401, "session=bad");
  await request(403, one, "", order, "https://other.invalid");
  await request(400, one, "", { ...order, owner: 2 });
  await request(400, one, "", { ...order, stock: 1.5 });
  await request(400, one, "", { ...order, monthly: "true" });
  await request(400, one, "", { ...order, extra: "x".repeat(2048) });
  assert.equal(state.posts, 0);
  await hook.send(503); // Missing table or disabled endpoint. Don't acknowledge.
  if (!monthly) {
    sql(await read("./completions.sql"));
    await hook.checkRejections();
    assert.equal(sql("SELECT count(*) FROM inventory_completions"), "0");
  }
  await request(503, one, "", order);
  assert.equal(runs.size, 1);
  assert.equal(runs.values().next().value.receipt.id, hook.event.runId);
  if (!monthly) await hook.deliver(sql);
  assert.equal(
    sql("SELECT count(*) FROM inventory_reports WHERE run_id IS NULL"),
    "1",
  );
  await stop();
  await start();
  const pending = (await request(200)).reports;
  assert.equal(pending.length, 1);
  assert.equal(pending[0].completion, null);
  assert.equal(pending[0].monthly, monthly);
  assert.deepEqual(
    [pending[0].id, pending[0].stock, pending[0].pending],
    [id, 300, true],
  );
  await request(409, one, "", { ...order, stock: 310 });
  await request(409, one, "", { ...order, monthly: !monthly });
  await request(404, two, "", order);
  assert.equal(state.posts, 1);
  await request(202, one, "", order);
  await request(202, one, "", order);
  assert.equal(state.posts, 2);
  assert.equal(runs.size, 1);
  assert.equal(sql("SELECT run_id FROM inventory_reports"), hook.event.runId);
  const beforeRead = state.reads;
  assert.equal(
    (await request(200)).reports[0].completion,
    monthly ? null : "succeeded",
  );
  assert.equal(state.reads, beforeRead);
  // Even a signed success cannot authorize a download by itself.
  await request(409, one, download);
  await stop();
  if (monthly) {
    sql(await read("./completions.sql"));
    hook.enable();
  }
  await start();
  state.mode = "ready";
  if (monthly) await hook.deliver(sql);
  else await hook.send(204); // Redelivery across both restarts.
  const reads = state.reads;
  await request(404, two, status);
  await request(404, two, download);
  assert.deepEqual((await request(200, two)).reports, []);
  assert.equal((await request(200)).reports[0].completion, "succeeded");
  assert.equal(sql("SELECT count(*) FROM inventory_completions"), "1");
  assert.equal(state.reads, reads);
  assert.equal((await request(200, one, status)).status, "succeeded");
  const csv = await request(200, one, download);
  assert.equal(await request(200, one, download), csv);
  if (monthly) {
    assert.equal(Buffer.byteLength(csv), 2266683);
    assert.equal(
      hash("sha256", csv),
      "4ad1b9b690d836594eed069cf77d27306a7ef80ee8cf0929b807964f23217021",
    );
    const [header, ...rows] = csv.trimEnd().split("\n");
    assert.equal(header, "trial,stock,demand,filled,shortfall,remaining");
    assert.equal(rows.length, 100000);
    let count = 0,
      units = 0;
    for (const [index, row] of rows.entries()) {
      const [trial, stock, demand, filled, shortfall, remaining] = row
        .split(",")
        .map(Number);
      assert.equal(trial, index + 1);
      assert.equal(stock, 300);
      assert.equal(filled, Math.min(stock, demand));
      assert.equal(filled + remaining, stock);
      assert.equal(filled + shortfall, demand);
      if (shortfall) count++;
      units += shortfall;
    }
    assert.deepEqual([count, units], [49415, 1319085]);
  } else {
    assert.equal(
      csv,
      "stock,trials,stockouts,total_shortfall\n300,100000,49415,1319085\n",
    );
  }
  if (!monthly) {
    const notes = await read("../docs/private-downloads.md");
    const sample = notes.match(/\x60{3}json\n([\s\S]+?)\n\x60{3}/);
    assert.ok(sample, "Missing one-row file integrity example");
    assert.deepEqual(JSON.parse(sample[1]), {
      size: Buffer.byteLength(csv),
      digest: hash("sha256", csv),
    });
  }
  assert.equal(state.writes, 1);
  // The service stored and hashed the wrong report successfully.
  // downloadVerified must pass, then the app must reject the contents.
  const invalidReports = [
    csv.replace("300,", "301,"),
    csv.replace("stock,", "price,"),
    csv.replace("300,", "=1,"),
    csv.slice(0, -1),
    csv + "\n",
    ...(monthly
      ? [
          csv.replace("\n99999,", "\n99998,"),
          csv.slice(0, csv.lastIndexOf("\n100000,") + 1),
          csv.replace(/\n100000,.+\n$/, "\n100000,300,200,100,100,200\n"),
          csv.replace(/\n100000,.+\n$/, "\n100000,300,601,300,301,0\n"),
        ]
      : [
          csv.replace("100000,", "100001,"),
          csv.replace("49415,", "100001,"),
          csv.replace("1319085", "49414"),
          csv.replace("1319085", "14824501"),
        ]),
  ];
  for (const replacement of invalidReports) {
    assert.notEqual(replacement, csv);
    state.replacement = Buffer.from(replacement);
    const before = state.reads;
    await request(503, one, download);
    assert.equal(state.reads, before + 2);
  }
  delete state.replacement;
  const submissions = state.posts;
  for (const [mode, csv] of [
    ["expired", "expired"],
    ["hidden", "unavailable"],
    ["unavailable", "unavailable"],
    ["retired", "expired"],
  ]) {
    state.mode = mode;
    const before = state.reads;
    assert.deepEqual(await request(200, one, status), {
      id,
      status: "succeeded",
      csv,
    });
    const result = await request(csv === "expired" ? 410 : 503, one, download);
    assert.match(result.error, csv === "expired" ? /expired/i : /unavailable/i);
    await request(404, two, status);
    await request(404, two, download);
    assert.equal(state.posts, submissions);
    assert.equal(state.reads, before + 2);
  }
  state.mode = "ready";
  assert.equal((await request(200, one, status)).csv, "listed");
  state.mode = "expiring";
  state.beforeDownload = () => pause(state.deadline - Date.now() + 10);
  const beforeExpiry = state.reads;
  await request(410, one, download);
  assert.equal(state.reads, beforeExpiry + 2);
  // The provider can also refuse the download after listing the file.
  state.fileMissing = true;
  await request(410, one, download);
  delete state.beforeDownload;
  state.mode = "ready";
  // A 404 before the deadline does not establish expiry.
  await request(503, one, download);
  delete state.fileMissing;
  assert.equal(state.posts, submissions);
  state.beforeDownload = () =>
    sql("UPDATE inventory_reports SET stock = 301 WHERE owner_id = 1");
  await request(404, one, download);
  await sql("UPDATE inventory_reports SET stock = 300 WHERE owner_id = 1");
  delete state.beforeDownload;
  assert.equal(await request(200, one, download), csv);
  for (const mode of [
    "wrong-file",
    "wrong-run",
    "wrong-size",
    "wrong-digest-field",
    "wrong-digest",
    "too-large",
    "corrupt",
    "expired",
  ]) {
    state.mode = mode;
    const readsBeforeError = state.reads;
    await request(mode === "expired" ? 410 : 503, one, download);
    if (mode === "too-large" || mode === "wrong-digest-field")
      assert.equal(state.reads, readsBeforeError + 1);
    if (mode === "wrong-digest")
      assert.equal(state.reads, readsBeforeError + 2);
  }
  state.mode = "ready";
  const simultaneous = { ...order, id: randomUUID() };
  await Promise.all([1, 2].map(() => request(202, one, "", simultaneous)));
  assert.equal(runs.size, 2);
  const cancelled = { ...order, id: randomUUID() };
  await request(202, one, "", cancelled);
  await request(429, one, "", { ...order, id: randomUUID() });
  assert.equal(runs.size, 3);
  const [, second, third] = Array.from(runs.values());
  await hook.terminal("evt_2", second.receipt.id, "timed_out");
  await hook.terminal("evt_3", third.receipt.id, "cancelled");
  // A real signature alone creates no user-visible report.
  await hook.terminal("evt_4", "run_" + "a".repeat(32), "failed");
  const history = (await request(200)).reports;
  assert.deepEqual(
    Object.fromEntries(history.map((r) => [r.id, r.completion])),
    {
      [id]: "succeeded",
      [simultaneous.id]: "timed_out",
      [cancelled.id]: "cancelled",
    },
  );
  assert.deepEqual((await request(200, two)).reports, []);
  state.beforeDownload = () => sql("DELETE FROM team_members WHERE user_id=1");
  await request(404, one, download);
  await request(404, one, status);
  assert.deepEqual((await request(200)).reports, []);
  // A tab still shows the pending request from before another tab recovered it.
  // Rejoining the same team must not turn Resume into another submission.
  assert.equal(sql("SELECT count(*) FROM inventory_reports"), "0");
  assert.equal(
    sql("SELECT count(*) FROM inventory_report_requests WHERE owner_id = 1"),
    "3",
  );
  const beforeRejoin = { posts: state.posts, runs: runs.size };
  sql("INSERT INTO team_members(user_id,team_id,role) VALUES (1,1,'owner')");
  const cached = pending[0];
  const blocked = await request(404, one, "", {
    id: cached.id,
    stock: cached.stock,
    monthly: cached.monthly,
  });
  assert.match(blocked.error, /team access.*credit/i);
  await request(404, one, status);
  await request(404, one, download);
  await request(404, two, "", order);
  await request(429, one, "", { ...order, id: randomUUID() });
  sql("DELETE FROM team_members WHERE user_id = 2");
  sql("DELETE FROM users WHERE id = 2");
  assert.equal(
    sql("SELECT request_id FROM inventory_report_requests WHERE owner_id IS NULL"),
    previous,
  );
  await request(404, one, "", { ...order, id: previous });
  assert.deepEqual({ posts: state.posts, runs: runs.size }, beforeRejoin);
  assert.deepEqual((await request(200)).reports, []);
  console.log(
    JSON.stringify(
      {
        revision,
        backend: "loopback fixture",
        restarts: 2,
        completion: {
          order: monthly ? "after receipt" : "before receipt",
          concurrentDeliveries: 6,
          storedEventsForFirstReport: 1,
          providerReadsForHistory: 0,
        },
        firstReport: {
          submissions: 2,
          runs: 1,
          writes: state.writes,
          downloads: 3,
          rejectedWithMatchingDigest: invalidReports.length,
          expiredDuringDownload: 410,
          requestChangedDuringDownload: 404,
          rows: monthly ? 100000 : 1,
          bytes: Buffer.byteLength(csv),
          sha256: hash("sha256", csv),
          secondAccount: 404,
          revokedDuringDownload: 404,
          staleResumeAfterRejoin: 404,
          additionalSubmissions: state.posts - beforeRejoin.posts,
          hourlyLimitAfterRejoin: 429,
        },
        rejected: [
          "changed input",
          "foreign origin",
          "invalid session",
          "wrong receipt",
          "oversized file",
          "wrong digest field",
          "wrong digest value",
          "tampered bytes",
          "expired file",
          "fourth report",
        ],
      },
      null,
      2,
    ),
  );
} finally {
  await stop();
  if (service) service.server.close();
  stopPostgres?.();
  await rm(root, { recursive: true, force: true });
}
