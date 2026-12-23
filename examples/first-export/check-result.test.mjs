// In-memory fakes only. No package, key, network or account is needed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkResult, readConfig, validArgs } from "./check-result.mjs";
import { buildCsv } from "./worker.mjs";

const month = "2026-11";
const csv = Buffer.from(buildCsv(month, 100_000));
// The values published in the README, not recomputed here.
const size = 2_377_880;
const sha256 = "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e";

const hex = (digit) => digit.repeat(32);
const expected = {
  workspaceId: `ws_${hex("a")}`,
  projectId: `prj_${hex("b")}`,
  versionId: `ver_${hex("c")}`,
  runId: `run_${hex("d")}`,
};
const env = {
  JOBS_API_KEY: "fake-key",
  EXPECTED_WORKSPACE_ID: expected.workspaceId,
  EXPECTED_PROJECT_ID: expected.projectId,
  EXPECTED_VERSION_ID: expected.versionId,
  SAVED_RUN_ID: expected.runId,
};
const target = {
  workspaceId: expected.workspaceId,
  projectId: expected.projectId,
  environment: "development",
  scopes: ["read"],
};
const file = { id: "second", name: "export.csv", contentType: "text/csv", digest: sha256, size };
const otherFile = { ...file, id: "first", digest: "0".repeat(64), size: 1 };
const savedRun = {
  id: expected.runId,
  versionId: expected.versionId,
  job: "csv-export",
  status: "succeeded",
  finishedAt: "2026-12-01T00:00:00.000Z",
  output: { artifactId: file.id },
  artifacts: [otherFile, file],
};

// Has only the three permitted reads, so any other call would throw.
function fakeJobs({ me = target, run = savedRun, bytes = csv } = {}) {
  const calls = [];
  const reply = async (call, value) => {
    calls.push(call);
    if (value instanceof Error) throw value;
    return value;
  };
  return {
    calls,
    me: () => reply(["me"], me),
    runs: { get: (id) => reply(["get", id], run) },
    artifacts: { downloadVerified: (artifact) => reply(["download", artifact], bytes) },
  };
}

async function rejects(replies, message, callCount) {
  const jobs = fakeJobs(replies);
  await assert.rejects(checkResult(jobs, expected, month), { message });
  assert.equal(jobs.calls.length, callCount);
}

test("checks only the selected file when a run has two", async () => {
  const jobs = fakeJobs();
  assert.deepEqual(await checkResult(jobs, expected, month), {
    status: "succeeded",
    rows: 100_000,
    bytes: size,
    sha256,
  });
  assert.deepEqual(jobs.calls, [["me"], ["get", expected.runId], ["download", file]]);
});

test("stops before reading the run when the target is wrong", async () => {
  for (const change of [
    { workspaceId: `ws_${hex("0")}` },
    { projectId: `prj_${hex("0")}` },
    { environment: "production" },
  ]) {
    await rejects(
      { me: { ...target, ...change } },
      "The key is not for the expected development project.",
      1,
    );
  }
});

test("accepts only a read-only key", async () => {
  for (const scopes of [undefined, "read", [], ["run"], ["read", "run"]]) {
    await rejects({ me: { ...target, scopes } }, "Use a key with only the read scope.", 1);
  }
});

test("rejects a different run, version or job", async () => {
  for (const change of [
    { id: `run_${hex("0")}` },
    { versionId: `ver_${hex("0")}` },
    { job: "another-job" },
  ]) {
    await rejects(
      { run: { ...savedRun, ...change } },
      "The saved run is not from the reviewed csv-export version.",
      2,
    );
  }
});

test("reports a pending run without downloading anything", async () => {
  for (const status of ["queued", "starting", "running", "retry_wait", "cancel_requested"]) {
    const jobs = fakeJobs({ run: { ...savedRun, status, finishedAt: null } });
    assert.deepEqual(await checkResult(jobs, expected, month), { status });
    assert.equal(jobs.calls.length, 2);
  }
});

test("fails for unsuccessful, unknown or unfinished runs", async () => {
  for (const change of [
    { status: "failed" },
    { status: "private upstream text" },
    { status: undefined },
    { finishedAt: null },
  ]) {
    await rejects({ run: { ...savedRun, ...change } }, "The saved run did not succeed.", 2);
  }
});

test("requires the output to select exactly one file", async () => {
  for (const change of [{ output: null }, { output: {} }, { artifacts: undefined }]) {
    await rejects({ run: { ...savedRun, ...change } }, "The saved run did not select a file.", 2);
  }
  for (const artifacts of [[], [otherFile], [file, file]]) {
    await rejects(
      { run: { ...savedRun, artifacts } },
      "The saved run did not select exactly one file.",
      2,
    );
  }
});

test("rejects wrong file details before downloading", async () => {
  for (const change of [
    { name: "other.csv" },
    { contentType: "text/plain" },
    { digest: "0".repeat(64) },
    { size: size - 1 },
  ]) {
    await rejects(
      { run: { ...savedRun, artifacts: [otherFile, { ...file, ...change }] } },
      "The selected file does not match the local export for this month.",
      2,
    );
  }
});

test("rejects a file for a different month", async () => {
  await assert.rejects(checkResult(fakeJobs(), expected, "2026-12"), {
    message: "The selected file does not match the local export for this month.",
  });
});

test("rejects tampered or truncated bytes", async () => {
  const tampered = Buffer.from(csv);
  tampered[tampered.length - 2] ^= 1;
  for (const bytes of [tampered, csv.subarray(0, -1), null]) {
    await rejects({ bytes }, "The downloaded bytes differ from the local export.", 3);
  }
});

test("replaces upstream errors with fixed messages", async () => {
  const upstream = Error("private upstream text");
  await rejects({ me: upstream }, "Could not read the key's project.", 1);
  await rejects({ run: upstream }, "Could not read the saved run.", 2);
  await rejects({ bytes: upstream }, "Could not download and verify the selected file.", 3);
});

test("requires every setting in the right format without repeating its value", () => {
  assert.deepEqual(readConfig(env), { apiKey: "fake-key", ...expected });
  for (const name of Object.keys(env)) {
    for (const value of [undefined, "", "private value"]) {
      assert.throws(() => readConfig({ ...env, [name]: value }), {
        message: `${name} is missing or has the wrong format.`,
      });
    }
  }
});

test("accepts only the exact flag and a valid month", () => {
  assert.equal(validArgs(["--read-saved-run", month]), true);
  for (const args of [
    [],
    ["--help"],
    ["--read-saved-run"],
    ["--read-saved-run", "2026-13"],
    ["--read-saved-run", `${month}\n`],
    [`--read-saved-run=${month}`],
    ["--read", month],
    ["--read-saved-run", month, "extra"],
  ]) {
    assert.equal(validArgs(args), false);
  }
});
