import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequestHandler } from "react-router";
import * as build from "./build/server/index.js";

const handle = createRequestHandler(build, "production");
const origin = "http://localhost";
const send = (path, cookie = "", colors) => handle(new Request(origin + path, {
  headers: { cookie, origin },
  ...(colors && { method: "POST", body: new URLSearchParams({ colors }) }),
}));
const work = () => JSON.parse(execFileSync(process.execPath, ["first-job/worker.mjs", "work-next"]));
const root = process.cwd();
const dir = mkdtempSync(join(tmpdir(), "palette-test-"));
try {
  // Never pick up work from the developer's queue.
  mkdirSync(join(dir, "jobs"));
  mkdirSync(join(dir, "first-job"));
  copyFileSync("jobs/palette.ts", join(dir, "jobs/palette.ts"));
  for (const file of ["client.mjs", "worker.mjs", "job.json", "check-job-input.mjs"]) {
    copyFileSync(join("first-job", file), join(dir, "first-job", file));
  }
  process.chdir(dir);

  const home = await send("/");
  const cookie = home.headers.get("set-cookie").split(";")[0];
  const action = (await home.text()).match(/<form [^>]*action="([^"]+)"/)[1];
  assert.equal((await send(action, cookie, "#777777 #777777")).status, 400);
  assert.equal(work().status, "idle");

  const queue = () => send(action, cookie, "#777777 #ffffff");
  const queued = await queue();
  assert.equal(queued.status, 303);
  const path = queued.headers.get("location");
  assert.match(path, /^\/\?report=[a-f0-9]{64}$/);
  assert.equal((await queue()).headers.get("location"), path);
  assert.match(await (await send(path, cookie)).text(), /Report queued/);
  assert.equal(work().status, "succeeded");

  const other = (await send("/")).headers.get("set-cookie").split(";")[0];
  assert.equal((await send(path, other)).status, 503);
  const done = await send(path, cookie);
  assert.match(done.headers.get("cache-control"), /no-store/);
  assert.match(await done.text(), /<td>#777677<\/td>/);
  assert.equal((await queue()).headers.get("location"), path);
  assert.equal(work().status, "idle");
  console.log("Verified replay, pickup, browser separation and corrected text color.");
} finally {
  process.chdir(root);
  rmSync(dir, { recursive: true, force: true });
}
