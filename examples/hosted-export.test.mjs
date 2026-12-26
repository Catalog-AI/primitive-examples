import test from "node:test";
import { spawnSync } from "node:child_process";
import { lstatSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { failureMessage, runFreeSample } from "./hosted-export.mjs";

const trial = "tr_" + "1".repeat(32);
const run = "run_" + "2".repeat(32);
const file = "art_" + "3".repeat(32);
const receipt = {
  id: run,
  job: "worker-crash",
  versionId: "ver_" + "4".repeat(32),
  createdAt: "2026-12-01T00:00:00Z",
};
const original =
  "id,total\n" +
  Array.from({ length: 200 }, (_, i) => i + 1 + "," + (i + 1) * 10 + "\n").join(
    "",
  );
const digest =
  "276d2b32265d750026b009ccb6ae35e79b2d5d275381799a22b6e488c1182179";
const response = (value, status = 200) => Response.json(value, { status });
function service(fault, polls = 0) {
  // These substitutions have a valid byte count and advertised checksum.
  const csv =
    fault === "total"
      ? original.replace("200,2000", "200,2001")
      : fault === "identifiers"
        ? original.replace("200,2000", "201,2000")
        : fault === "order"
          ? original.replace("1,10\n2,20", "2,20\n1,10")
          : original;
  const digest = createHash("sha256").update(csv).digest("hex");
  const events = [];
  let last,
    deleted = false;
  return {
    events,
    wait: async () => {},
    progress: null,
    request: async (
      url,
      { method, headers, body, redirect, credentials, signal },
    ) => {
      const { origin, pathname, search } = new URL(url);
      assert.equal(origin, "https://primitivesystems.dev");
      assert.equal(search, "");
      assert.equal(redirect, "error");
      assert.equal(credentials, "omit");
      assert.ok(signal instanceof AbortSignal);
      assert.ok(!url.includes("sample-secret"));
      events.push(method + " " + pathname);
      if (pathname === "/v1/trials") {
        assert.equal(method, "POST");
        assert.equal(headers.Authorization, undefined);
        assert.equal(body, "{}");
        if (fault === "admission") return response({ error: "sample-secret" }, 429);
        return response(
          {
            id: trial,
            remaining: 1,
            token: "sample-secret-token",
            chargeMicroUsd: fault === "price" ? 1 : 0,
            backend: "fixture",
          },
          201,
        );
      }
      if (
        pathname === "/v1/artifacts/" + file + "/download" &&
        !headers.Authorization
      )
        return new Response(null, { status: fault === "public" ? 200 : 401 });
      assert.equal(headers.Authorization, "Bearer sample-secret-token");
      if (pathname === "/v1/trials/" + trial) {
        if (method === "DELETE") {
          if (fault === "cleanup-limit") return response({}, 429);
          deleted = true;
          return response({ id: trial, status: "deleting" });
        }
        assert.ok(deleted);
        return response({}, fault === "revocation" ? 200 : 401);
      }
      assert.ok(!deleted);
      if (pathname === "/v1/jobs/worker-crash/runs") {
        assert.equal(method, "POST");
        if (fault === "reserve") return response({ error: "sample-secret" }, 429);
        assert.deepEqual(JSON.parse(body), { input: { rows: 200 } });
        assert.match(headers["Idempotency-Key"], /^[0-9a-f-]{36}$/);
        if (last) assert.deepEqual({ body, headers }, last);
        const id = last && fault === "replay" ? "run_" + "9".repeat(32) : run;
        last = { body, headers };
        return response({ ...receipt, id }, 202);
      }
      assert.equal(method, "GET");
      if (pathname === "/v1/runs/" + run) {
        const final = fault === "terminal" ? "failed" : "succeeded";
        return response({
          ...receipt,
          status: ++polls === 1 ? "retry_wait" : final,
          progress: 0,
          costMicroUsd: 0,
          output: { artifactId: file },
          artifacts: [
            {
              id: file,
              name: "report.csv",
              contentType: "text/csv",
              size: csv.length,
              digest,
            },
          ],
        });
      }
      if (pathname === "/v1/runs/" + run + "/evidence")
        return response({
          runId: run,
          status: "succeeded",
          costMicroUsd: 0,
          attemptCount: 2,
          attempts: [{ exitCode: 42 }, { exitCode: 0 }],
          verification: {
            effect: "fixture.export_committed",
            verdict: "one_confirmed",
            observedCount: 1,
            coverage: fault === "missing" ? "partial" : "complete",
            missing: [],
          },
        });
      assert.equal(pathname, "/v1/artifacts/" + file + "/download");
      return new Response(
        fault === "corrupt" ? csv.replace("100", "101") : csv,
      );
    },
  };
}
test("one logical submission, two attempts, complete evidence and verified cleanup", async () => {
  const mock = service();
  const result = await runFreeSample(mock);
  assert.equal(result.sha256, digest);
  assert.equal(result.bytes, 1593);
  assert.equal(result.writes, 1);
  assert.equal(result.rows, 200);
  assert.equal(result.tokenRevoked, true);
  assert.equal(
    mock.events.filter((e) => e.startsWith("POST /v1/jobs/")).length,
    2,
  );
  for (const secret of [trial, file, run, "sample-secret"])
    assert.ok(!JSON.stringify(result).includes(secret));
});
for (const fault of ["admission", "reserve"]) {
  test("stop at a 429 during " + fault + " and offer offline checks", async () => {
    const mock = service(fault);
    await assert.rejects(runFreeSample(mock), (error) => {
      const message = failureMessage(error);
      assert.match(message, /HTTP 429/);
      assert.match(
        message,
        fault === "reserve" ? /revocation confirmed/ : /did not receive a trial token/,
      );
      assert.match(message, /node examples\/check\.mjs/);
      assert.match(message, /node --test examples\/hosted-export\.test\.mjs/);
      assert.doesNotMatch(message, /sample-secret|--run-free-sample/);
      const cli = failureMessage(error, { workerCli: true });
      assert.match(cli, /HTTP 429/);
      assert.match(cli, /Stop submitting jobs/);
      assert.match(cli, /Replace the hosted flag with --json/);
      assert.doesNotMatch(cli, /examples\/|sample-secret|--run-free-sample/);
      return true;
    });
    const expected = ["POST /v1/trials"];
    if (fault === "reserve")
      expected.push(
        "POST /v1/jobs/worker-crash/runs",
        "DELETE /v1/trials/" + trial,
        "GET /v1/trials/" + trial,
      );
    assert.deepEqual(mock.events, expected);
  });
}
test("do not claim successful cleanup when deletion is limited", async () => {
  const mock = service("cleanup-limit");
  await assert.rejects(runFreeSample(mock), (error) => {
    assert.match(failureMessage(error), /Cleanup remains unconfirmed/);
    return true;
  });
  assert.equal(mock.events.at(-1), "DELETE /v1/trials/" + trial);
});
test("do not treat raw exceptions as trusted HTTP responses", () => {
  const message = failureMessage(new Error("HTTP 429. sample-secret"));
  assert.doesNotMatch(message, /429|sample-secret/);
});
for (const fault of [
  "price",
  "public",
  "replay",
  "missing",
  "corrupt",
  "total",
  "identifiers",
  "order",
  "terminal",
  "revocation",
]) {
  test("reject " + fault + " and request cleanup", async () => {
    const mock = service(fault);
    await assert.rejects(runFreeSample(mock));
    assert.equal(mock.events.at(-2), "DELETE /v1/trials/" + trial);
    assert.equal(mock.events.at(-1), "GET /v1/trials/" + trial);
    if (fault === "price") assert.equal(mock.events.length, 3);
  });
}

// Each regression below changes one reply of the healthy fixture.
const admit = "POST /v1/trials";
const submit = "POST /v1/jobs/worker-crash/runs";
const poll = "GET /v1/runs/" + run;
const evidence = poll + "/evidence";
const download = "GET /v1/artifacts/" + file + "/download";
const remove = "DELETE /v1/trials/" + trial;
const recheck = "GET /v1/trials/" + trial;
const other = (prefix) => prefix + "_" + "9".repeat(32);
const drop = () => {
  throw new TypeError("sample-secret");
};
const limited = () => response({ error: "sample-secret" }, 429);
const edit = (change) => async (reply, options, call) => {
  const value = await reply.json();
  change(value, call);
  return response(value, reply.status);
};
function altered(changes, fault) {
  const mock = service(fault);
  const { request } = mock;
  const calls = {};
  mock.request = async (url, options) => {
    const reply = await request(url, options);
    const event = mock.events.at(-1);
    calls[event] = (calls[event] ?? 0) + 1;
    return changes[event]?.(reply, options, calls[event]) ?? reply;
  };
  return mock;
}
const rejectsWith = (mock, ...parts) =>
  assert.rejects(runFreeSample(mock), (error) => {
    const message = failureMessage(error);
    for (const part of parts) assert.ok(message.includes(part), message);
    assert.doesNotMatch(message + String(error), /sample-secret/);
    assert.equal(error.cause, undefined);
    return true;
  });

for (const [name, route, change, reason] of [
  ["a text price", admit, edit((v) => (v.chargeMicroUsd = "0")), "A free run is unavailable"],
  ["a boolean allowance", admit, edit((v) => (v.remaining = true)), "A free run is unavailable"],
  ["an array run ID", submit, edit((v) => (v.id = [v.id])), "Unexpected receipt"],
  ["another job", submit, edit((v) => (v.job = "other")), "Unexpected receipt"],
  ["a missing version", submit, edit((v) => delete v.versionId), "Unexpected receipt"],
  ["an empty creation time", submit, edit((v) => (v.createdAt = "")), "Unexpected receipt"],
  ["a replay of another version", submit, edit((v, call) => call === 2 && (v.versionId = other("ver"))), "Replay changed the run"],
  ["a poll of another version", poll, edit((v) => (v.versionId = other("ver"))), "Unexpected run"],
  ["a poll of another job", poll, edit((v) => (v.job = "other")), "Unexpected run"],
  ["an array status", poll, edit((v) => (v.status = [v.status])), "Run ended without success"],
  ["a boolean cost", poll, edit((v) => (v.costMicroUsd = false)), "A free result was not confirmed"],
  ["evidence for another run", evidence, edit((v) => (v.runId = other("run"))), "Evidence mismatch"],
  ["a wrong attempt count", evidence, edit((v) => (v.attemptCount = 3)), "Expected a crash and one retry"],
  ["attempts that are not a list", evidence, edit((v) => (v.attempts = { ...v.attempts, length: 2 })), "Expected a crash and one retry"],
  ["another effect", evidence, edit((v) => (v.verification.effect = "other")), "A single write could not be verified"],
  ["missing evidence that is not a list", evidence, edit((v) => (v.verification.missing = "")), "A single write could not be verified"],
  ["output bound to another file", poll, edit((v) => (v.output.artifactId = other("art"))), "Unexpected file metadata"],
  ["another content type", poll, edit((v) => (v.artifacts[0].contentType = "text/html")), "Unexpected file metadata"],
  ["an oversized file", poll, edit((v) => (v.artifacts[0].size = 1048577)), "Unexpected file metadata"],
  ["another digest", poll, edit((v) => (v.artifacts[0].digest = "0".repeat(64))), "Download integrity check failed"],
  ["a denied reply that leaks the report", download, (reply, { headers }) => headers.Authorization ? reply : new Response(original, { status: 403 }), "Private download check failed"],
  ["oversized JSON", submit, () => new Response(" ".repeat(65537), { status: 202 }), "Response exceeded its size limit"],
  ["invalid JSON", submit, () => new Response("sample-secret", { status: 202 }), "Response was not valid JSON"],
  ["a null JSON body", submit, () => response(null, 202), "Response was not a JSON object"],
  ["an unexpected status", poll, () => response({ error: "sample-secret" }, 503), "(HTTP 503). Unexpected HTTP status"],
]) {
  test("reject " + name + " and confirm cleanup", async () => {
    const mock = altered({ [route]: change });
    await rejectsWith(mock, reason, "revocation confirmed");
    assert.deepEqual(mock.events.slice(-2), [remove, recheck]);
  });
}

test("never retry an ambiguous submission", async () => {
  const mock = altered({ [submit]: drop });
  await rejectsWith(mock, "Network or TLS failure", "revocation confirmed");
  assert.deepEqual(mock.events, [admit, submit, remove, recheck]);
});
test("stop a download at its declared size", async () => {
  let pulled = 0;
  let cancelled = false;
  const long = () =>
    new ReadableStream({
      pull(controller) {
        if (++pulled > 64) controller.close();
        else controller.enqueue(new Uint8Array(1024));
      },
      cancel() {
        cancelled = true;
      },
    });
  const mock = altered({
    [download]: (reply, { headers }) =>
      headers.Authorization ? new Response(long()) : reply,
  });
  await rejectsWith(mock, "exceeded its size limit", "revocation confirmed");
  assert.ok(cancelled);
  assert.ok(pulled < 64);
});
test("one 15 second deadline covers each request and its body", async (t) => {
  const limits = [];
  let expire;
  t.mock.method(AbortSignal, "timeout", (ms) => {
    const controller = new AbortController();
    limits.push(ms);
    expire = () => controller.abort(new Error("sample-secret"));
    return controller.signal;
  });
  // Like fetch, this stalled body fails only when the request signal aborts.
  const stalled = (reply, { signal }) =>
    new Response(
      new ReadableStream({
        start(controller) {
          signal.addEventListener("abort", () =>
            controller.error(signal.reason),
          );
        },
        pull() {
          expire();
        },
      }),
      { status: 202 },
    );
  const mock = altered({ [submit]: stalled });
  await rejectsWith(mock, "Network or TLS failure", "revocation confirmed");
  assert.deepEqual(limits, [15000, 15000, 15000, 15000]);
});
test("keep a 429 when its body cannot be cancelled", async () => {
  const mock = altered({
    [poll]: () =>
      new Response(new ReadableStream({ cancel: drop }), { status: 429 }),
  });
  await rejectsWith(mock, "HTTP 429", "revocation confirmed");
  assert.deepEqual(mock.events.slice(-3), [poll, remove, recheck]);
});
for (const [name, change] of [
  ["a dropped reply", drop],
  ["a short token", edit((v) => (v.token = "short"))],
  ["an unsafe token", edit((v) => (v.token += "\n"))],
  ["an array trial ID", edit((v) => (v.id = [v.id]))],
]) {
  test("stop at admission after " + name, async () => {
    const mock = altered({ [admit]: change });
    await rejectsWith(mock, "did not receive a trial token it could use");
    assert.deepEqual(mock.events, [admit]);
  });
}
for (const [name, fault, changes, last, ...parts] of [
  ["deletion is dropped", undefined, { [remove]: drop }, remove, "Network or TLS failure"],
  ["deletion names another trial", undefined, { [remove]: edit((v) => (v.id = other("tr"))) }, remove, "Deletion not confirmed"],
  ["deletion is dropped after a 429", "reserve", { [remove]: drop }, remove, "HTTP 429"],
  ["deletion is limited after a failed run", "terminal", { [remove]: limited }, remove, "HTTP 429"],
  ["the revocation check is limited", undefined, { [recheck]: limited }, recheck, "HTTP 429"],
]) {
  test("report unconfirmed cleanup when " + name, async () => {
    const mock = altered(changes, fault);
    await rejectsWith(mock, "Cleanup remains unconfirmed", ...parts);
    assert.equal(mock.events.at(-1), last);
    assert.equal(mock.events.filter((e) => e === remove).length, 1);
  });
}
test("hide unexpected exceptions and still clean up", async () => {
  const mock = service();
  mock.wait = async () => drop();
  await rejectsWith(mock, "Unexpected client failure", "revocation confirmed");
});
test("report a delayed success with fixed text in order", async () => {
  const mock = altered({
    [poll]: edit((v, call) => (v.status = call <= 20 ? "running" : "succeeded")),
  });
  mock.progress = (text) => mock.events.push(text);
  await runFreeSample(mock);
  assert.equal(mock.events.filter((e) => e === poll).length, 21);
  assert.deepEqual(
    mock.events.filter((e) => e !== poll),
    [
      "Starting the hosted sample. This can take a few minutes.",
      admit,
      submit,
      submit,
      "The retry found the same run. Waiting for it to finish.",
      "Still waiting after 10 of up to 100 checks.",
      "Still waiting after 20 of up to 100 checks.",
      "The run finished. Checking the write count and file.",
      evidence,
      download,
      download,
      "Requesting trial cleanup.",
      remove,
      recheck,
    ],
  );
});
for (const [name, progress] of [
  ["throws", drop],
  ["rejects", async () => drop()],
  ["returns a broken thenable", () => ({ then: drop })],
]) {
  test("keep requests and cleanup unchanged when progress " + name, async () => {
    const quiet = service();
    await runFreeSample(quiet);
    const mock = Object.assign(service(), { progress });
    assert.equal((await runFreeSample(mock)).tokenRevoked, true);
    assert.deepEqual(mock.events, quiet.events);

    const failed = Object.assign(altered({ [submit]: drop }), { progress });
    await rejectsWith(failed, "Network or TLS failure", "revocation confirmed");
    assert.deepEqual(failed.events, [admit, submit, remove, recheck]);
  });
}
test("leave unchecked backend and timing fields out of the result", async () => {
  const result = await runFreeSample(
    altered({
      [admit]: edit((v) => (v.backend = "sample-secret")),
      [poll]: edit((v) => {
        v.queueMs = "sample-secret";
        v.executionMs = 12;
      }),
    }),
  );
  assert.equal(result.backend, undefined);
  assert.equal(result.queueMs, undefined);
  assert.equal(result.executionMs, 12);
  assert.doesNotMatch(JSON.stringify(result), /sample-secret/);
});

// Run the actual CLI against the simulated service, starting at its successful poll.
const saveSupported = ["darwin", "linux"].includes(process.platform);
const name = "sample-2026.csv";
function runCli(t, fault, save = true) {
  const dir = mkdtempSync(join(tmpdir(), "hosted sample "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, "private");
  mkdirSync(cwd, { mode: 0o700 });
  const fixture = join(dir, "fixture.mjs");
  const log = join(dir, "requests");
  writeFileSync(fixture, `
    import assert from "node:assert/strict";
    import { createHash } from "node:crypto";
    import { appendFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
    const { trial, run, file, receipt, original, fault, name, log, recheck } =
      ${JSON.stringify({ trial, run, file, receipt, original, fault, name, log, recheck })};
    const response = ${response};
    const mock = (${service})(fault, 1);
    if (fault === "interrupt") {
      const { default: fs } = await import("node:fs");
      const { syncBuiltinESMExports } = await import("node:module");
      fs.linkSync = () => process.exit(86);
      syncBuiltinESMExports();
    }
    if (fault === "pipe") {
      process.stdout.write = () => {
        process.nextTick(() => process.stdout.emit("error", new Error("EPIPE")));
        return false;
      };
    }
    globalThis.fetch = async (url, options) => {
      const reply = await mock.request(url, options);
      const event = mock.events.at(-1);
      appendFileSync(log, event + "\\n");
      assert.deepEqual(readdirSync("."), []);
      if (event === recheck && fault === "race") writeFileSync(name, "keep", { flag: "wx" });
      if (event === recheck && fault === "link") symlinkSync("missing", name);
      return reply;
    };
  `);
  const script = fileURLToPath(new URL("./first-worker.mjs", import.meta.url));
  const args = ["--import", pathToFileURL(fixture).href, script, "--run-free-sample"];
  if (save) args.push("--save-csv", name);
  const result = spawnSync(process.execPath, args, { cwd, env: {}, encoding: "utf8", timeout: 10_000 });
  assert.ifError(result.error);
  const { status, stdout, stderr } = result;
  for (const hidden of [trial, run, file, receipt.versionId, "sample-secret", "id,total", name, cwd])
    assert.ok(!(stdout + stderr).includes(hidden), hidden);
  const events = readFileSync(log, "utf8").trim().split("\n");
  return { status, stdout, stderr, events, cwd, output: join(cwd, name) };
}

const verifiedEvents = [admit, submit, submit, poll, evidence, download, download, remove, recheck];
function checkReceipt(stdout) {
  const value = JSON.parse(stdout);
  assert.ok(Number.isSafeInteger(value.elapsedMs));
  assert.deepEqual(value, {
    backend: "fixture", rows: 200, attempts: [42, 0], replayMatched: true,
    writes: 1, bytes: 1593, sha256: digest, anonymousStatus: 401, costMicroUsd: 0,
    elapsedMs: value.elapsedMs, deletionRequested: true, tokenRevoked: true,
  });
}

test("the hosted CLI still leaves only a JSON receipt by default", (t) => {
  const result = runCli(t, undefined, false);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  checkReceipt(result.stdout);
  assert.deepEqual(result.events, verifiedEvents);
  assert.deepEqual(readdirSync(result.cwd), []);
});

test("--save-csv keeps the verified bytes privately after cleanup", { skip: !saveSupported }, (t) => {
  const result = runCli(t);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /Saved the verified CSV/);
  checkReceipt(result.stdout);
  assert.deepEqual(result.events, verifiedEvents);
  assert.deepEqual(readdirSync(result.cwd), [name]);
  const file = lstatSync(result.output);
  assert.ok(file.isFile());
  assert.equal(file.mode & 0o777, 0o600);
  assert.equal(file.nlink, 1);
  assert.deepEqual(readFileSync(result.output), Buffer.from(original));
});

test("use a saved sample as local input only after checking the whole file and receipt", { skip: !saveSupported }, (t) => {
  const { status, cwd, stdout, output } = runCli(t);
  assert.equal(status, 0);
  const script = fileURLToPath(new URL("./sample-totals.mjs", import.meta.url));
  const check = (...args) => spawnSync(process.execPath, [script, name, ...args],
    { cwd, env: {}, encoding: "utf8", timeout: 10_000 });
  const path = join(cwd, "receipt.json");
  const totals = Array.from({ length: 200 }, (_, i) => (i + 1) * 10);
  writeFileSync(path, stdout);
  const pair = check("receipt.json");
  assert.equal(pair.status, 0, pair.stderr);
  assert.match(pair.stderr, /fixture receipt matches/);
  assert.deepEqual(JSON.parse(pair.stdout), totals);
  const alone = check();
  assert.match(alone.stderr, /no receipt checked/);
  assert.equal(alone.stdout, pair.stdout);
  const { backend, ...receipt } = JSON.parse(stdout);
  writeFileSync(path, JSON.stringify({ ...receipt, queueMs: 0, executionMs: 1 }));
  const timed = check("receipt.json");
  assert.equal(timed.status, 0, timed.stderr);
  assert.match(timed.stderr, /receipt fields match/);

  function reject(text) {
    writeFileSync(path, text);
    const result = check("receipt.json");
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
  }
  reject(stdout.replace(digest, "0".repeat(64)));
  reject(JSON.stringify({ ...receipt, tokenRevoked: false }));
  reject('{"writes":2,' + stdout.slice(1));
  // An altered last row can still match the length, first lines and a rewritten receipt.
  const changed = original.replace("200,2000", "200,2001");
  writeFileSync(output, changed);
  reject(JSON.stringify({ ...receipt, sha256: createHash("sha256").update(changed).digest("hex") }));
  assert.equal(check().status, 1);
});

test("--save-csv prints the hosted receipt before linking the CSV", { skip: !saveSupported }, (t) => {
  const result = runCli(t, "interrupt");
  assert.equal(result.status, 86);
  checkReceipt(result.stdout);
  assert.doesNotMatch(result.stderr, /Saved the verified CSV/);
  assert.deepEqual(result.events, verifiedEvents);
  assert.ok(!readdirSync(result.cwd).includes(name));
});

test("--save-csv reports a closed receipt pipe and still saves the file", { skip: !saveSupported }, (t) => {
  const result = runCli(t, "pipe");
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /receipt could not be written.*Do not rerun/);
  assert.match(result.stderr, /Saved the verified CSV/);
  assert.deepEqual(result.events, verifiedEvents);
  assert.deepEqual(readFileSync(result.output), Buffer.from(original));
});

for (const [fault, type] of [["race", "file"], ["link", "symlink"]]) {
  test("--save-csv keeps the receipt when another process creates a " + type, { skip: !saveSupported }, (t) => {
    const result = runCli(t, fault);
    assert.equal(result.status, 1);
    checkReceipt(result.stdout);
    assert.match(result.stderr, /Hosted verification succeeded.*could not be saved.*Do not rerun/);
    assert.deepEqual(result.events, verifiedEvents);
    assert.deepEqual(readdirSync(result.cwd), [name]);
    if (fault === "link") assert.equal(readlinkSync(result.output), "missing");
    else assert.equal(readFileSync(result.output, "utf8"), "keep");
  });
}

for (const [fault, reason] of [
  ["admission", /HTTP 429/], ["public", /Private download check failed/],
  ["corrupt", /integrity check failed/], ["total", /Unexpected CSV rows/],
  ["cleanup-limit", /Cleanup remains unconfirmed/], ["revocation", /Token revocation not confirmed/],
]) {
  test("--save-csv leaves nothing after " + fault, { skip: !saveSupported }, (t) => {
    const result = runCli(t, fault);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, reason);
    assert.deepEqual(readdirSync(result.cwd), []);
    if (fault === "admission") assert.deepEqual(result.events, [admit]);
    else if (fault === "cleanup-limit") assert.deepEqual(result.events, verifiedEvents.slice(0, -1));
    else if (fault === "public") assert.deepEqual(result.events, [...verifiedEvents.slice(0, 6), remove, recheck]);
    else assert.deepEqual(result.events, verifiedEvents);
  });
}
