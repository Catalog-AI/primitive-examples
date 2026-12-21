// Run one container at a time. The host checks outputs before printing each row.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const image =
  "node:24.20.0-bookworm-slim@sha256:ba849c60be29959425b8734d57b8b4b7d56f98edd9504c9af091d5281095a71e";
const source =
  "https://raw.githubusercontent.com/primitivesystemsdev/worker-delay/caaf458b3f3e2c72efb1a0405a23879912c9040c/index.mjs";
const digest =
  "1805b5ce3be69b4c514992dbb5a28706e594a3ba5bf82c60aff50fbd00413571";
const arms = [
  ["idle", 50000, 100000],
  ["inline", 50000, 100000],
  ["thread", 50000, 100000],
  ["pair", 50000, 100000],
  ["thread", 5000, 10000],
  ["pair", 5000, 10000],
  ["thread", 100000, 100000],
  ["pair", 100000, 100000],
];
const [mode = "once", localMonitor, ...rest] = process.argv.slice(2);
assert(
  ["once", "all"].includes(mode) && !rest.length,
  "Usage: node run.mjs [once|all] [path-to-worker-delay-index.mjs]",
);

function docker(...args) {
  return execFileSync("docker", args, {
    encoding: "utf8",
    timeout: 95_000,
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}
const endpoint =
  process.env.DOCKER_CONTEXT || !process.env.DOCKER_HOST
    ? docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}")
    : process.env.DOCKER_HOST;
assert.match(endpoint, /^(unix|npipe):\/\//, "Use a local Docker engine");
assert.equal(
  docker("info", "--format", "{{.CgroupVersion}}"),
  "2",
  "Requires cgroup v2",
);
docker("image", "inspect", image, "--format", "{{.Id}}");

async function getMonitor() {
  if (localMonitor !== undefined) return readFileSync(localMonitor);
  const response = await fetch(source, {
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, 200);
  return Buffer.from(await response.arrayBuffer());
}
const monitor = await getMonitor();
assert.equal(createHash("sha256").update(monitor).digest("hex"), digest);

function trial(folder, [name, quota, period]) {
  return JSON.parse(
    docker(
      "run",
      "--rm",
      "--pull=never",
      "--network",
      "none",
      "--read-only",
      "--user",
      "node",
      "--security-opt",
      "no-new-privileges",
      "--cap-drop",
      "ALL",
      "--memory",
      "384m",
      "--pids-limit",
      "92",
      "--cpu-period",
      String(period),
      "--cpu-quota",
      String(quota),
      "--mount",
      "type=bind,src=" + folder + ",dst=/app,readonly",
      "-w",
      "/app",
      image,
      "timeout",
      "-k",
      "3",
      "70",
      "node",
      "probe.mjs",
      name,
      String(quota),
      String(period),
    ),
  );
}

const stage = mkdtempSync(join(tmpdir(), "plan-timers-"));
try {
  // Only these four public files enter the container.
  assert(!stage.includes(","));
  mkdirSync(join(stage, "jobs"));
  mkdirSync(join(stage, "sim"));
  for (const [dest, src] of [
    ["jobs/allocation.mjs", "../jobs/allocation.mjs"],
    ["sim/synthetic.mjs", "../sim/synthetic.mjs"],
    ["probe.mjs", "./probe.mjs"],
    ["index.mjs", null],
  ]) {
    const file = join(stage, dest);
    writeFileSync(
      file,
      src ? readFileSync(new URL(src, import.meta.url)) : monitor,
      { flag: "wx" },
    );
    chmodSync(file, 0o644);
  }
  for (const dir of ["jobs", "sim", "."]) chmodSync(join(stage, dir), 0o755);
  const ref = trial(stage, ["reference", 100000, 100000]);
  assert.equal(ref.length, 12);
  assert.equal(new Set(ref).size, 12);
  for (const result of ref) assert.match(result, /^[0-9a-f]{64}$/);
  for (
    let rotation = 0;
    rotation < (mode === "all" ? arms.length : 1);
    rotation++
  ) {
    for (const arm of [...arms.slice(rotation), ...arms.slice(0, rotation)]) {
      const row = trial(stage, arm);
      assert.deepEqual(row.digests, arm[0] === "idle" ? [] : ref);
      assert.equal(row.mode, arm[0]);
      assert.equal(row.cpu, arm.slice(1).join(" "));
      assert.equal(row.late.length, 120);
      const sorted = row.late.toSorted((a, b) => a - b);
      assert(sorted.every(Number.isFinite));
      const { mode, cpu, arch, node, step, delta, probeMax, ms } = row;
      assert.equal(step, 17);
      assert(Number.isFinite(ms) && ms > 0 && Number.isFinite(probeMax));
      assert(
        Object.values(delta).every(
          (value) => Number.isSafeInteger(value) && value >= 0,
        ),
      );
      const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1];
      console.log(
        JSON.stringify({
          rotation,
          mode,
          cpu,
          arch,
          node,
          jobs: row.digests.length,
          elapsedMs: Math.round(ms),
          ticks: sorted.length,
          stepMs: step,
          underLoad: mode !== "idle" && ms >= sorted.length * step,
          p95Ms: +p95.toFixed(1),
          over20: sorted.filter((t) => t > 20).length,
          over100: sorted.filter((t) => t > 100).length,
          probeMaxMs: probeMax,
          ...delta,
        }),
      );
    }
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
}
