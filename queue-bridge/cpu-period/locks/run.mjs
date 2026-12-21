// Use only local, disposable containers. No host Redis port or application data.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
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

const [choice = "once", ...rest] = process.argv.slice(2);
assert(
  ["once", "all"].includes(choice) && !rest.length,
  "Usage: node run.mjs [once|all]",
);
const node =
  "node:24.20.0-bookworm-slim@sha256:ba849c60be29959425b8734d57b8b4b7d56f98edd9504c9af091d5281095a71e";
const redis =
  "redis:7.4-alpine@sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe";
const monitor =
  "https://raw.githubusercontent.com/primitivesystemsdev/worker-delay/caaf458b3f3e2c72efb1a0405a23879912c9040c/index.mjs";
const expected = new Map([
  [22, "f52943ce12efc73771044dac7fbd3e9dbf24c3f010e09b130ac2349bce2838f8"],
  [23, "610db8f89af89c69217c3134756c69ed949d38bb2d7f81a43d96ab4fec6eea5a"],
  [24, "ad26cc1f18050cbde4041fd9e90f2d96847bf51b1b20376daaf517554d701b14"],
]);
const docker = (...args) =>
  execFileSync("docker", args, {
    encoding: "utf8",
    timeout: 190000,
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
const endpoint =
  process.env.DOCKER_CONTEXT || !process.env.DOCKER_HOST
    ? docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}")
    : process.env.DOCKER_HOST;
assert.match(
  endpoint,
  /^unix:\/\//,
  "Use a local Docker engine over a Unix socket",
);
assert.equal(
  docker("info", "--format", "{{.CgroupVersion}}"),
  "2",
  "Requires cgroup v2",
);
for (const image of [node, redis])
  docker("image", "inspect", image, "--format", "{{.Id}}");

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
async function stage(temp, dir) {
  for (const child of ["", "jobs", "sim"])
    mkdirSync(join(dir, child), { mode: 0o755 });
  const save = (file, content) => {
    writeFileSync(join(dir, file), content, { flag: "wx" });
    chmodSync(join(dir, file), 0o644);
  };
  for (const file of [
    "package.json",
    "package-lock.json",
    "sim/synthetic.mjs",
    "jobs/allocation.mjs",
  ])
    save(file, src("../../" + file));
  for (const file of ["compute.mjs", "observer.mjs", "measure.mjs"])
    save(file, src(file));
  const base = src("../../jobs/allocation.mjs");
  // One yield per completed week. Preserve the exact state and checksum.
  for (const s of ["export function allocate(", "    hash.update(bytes);"])
    assert.equal(base.split(s).length, 2);
  save(
    "jobs/cooperative.mjs",
    base
      .replace("export function allocate(", "export async function allocate(")
      .replace(
        "    hash.update(bytes);",
        "    hash.update(bytes);\n    await new Promise(resolve=>setImmediate(resolve));",
      ),
  );
  const response = await fetch(monitor, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200);
  const data = Buffer.from(await response.arrayBuffer());
  assert.equal(
    createHash("sha256").update(data).digest("hex"),
    "1805b5ce3be69b4c514992dbb5a28706e594a3ba5bf82c60aff50fbd00413571",
  );
  save("index.mjs", data);
  // Do not mount the user's project, npm configuration, or home directory.
  const mask = process.umask(0o022);
  try {
    execFileSync(
      "npm",
      [
        "ci",
        "--ignore-scripts",
        "--omit=dev",
        "--omit=optional",
        "--no-bin-links",
        "--no-audit",
        "--no-fund",
      ],
      {
        cwd: dir,
        timeout: 150000,
        stdio: ["ignore", "ignore", "inherit"],
        env: {
          HOME: temp,
          PATH: process.env.PATH,
          npm_config_userconfig: join(temp, "userconfig"),
          npm_config_globalconfig: join(temp, "globalconfig"),
          npm_config_registry: "https://registry.npmjs.org/",
          npm_config_update_notifier: "false",
        },
      },
    );
  } finally {
    process.umask(mask);
  }
  for (const child of ["", "jobs", "sim"]) chmodSync(join(dir, child), 0o755);
}

const common = [
  "run",
  "--rm",
  "--pull=never",
  "--read-only",
  "--security-opt=no-new-privileges",
  "--cap-drop=ALL",
  "--pids-limit",
  "64",
];
function trial(dir, seed, quota, mode) {
  const name = "local-queue-" + randomUUID();
  const id = docker(
    ...common,
    "--name",
    name,
    "-d",
    "--user",
    "redis",
    "--memory",
    "96m",
    "--cpus",
    "0.5",
    "--network",
    "none",
    "--tmpfs",
    "/data:rw,nosuid,noexec,size=10m,mode=1777",
    "--entrypoint",
    "timeout",
    redis,
    "-k",
    "3",
    "200",
    "redis-server",
    "--bind",
    "127.0.0.1",
    "--port",
    "6379",
    "--save",
    "",
    "--appendonly",
    "no",
    "--protected-mode",
    "yes",
    "--maxmemory",
    "48mb",
    "--maxmemory-policy",
    "noeviction",
  );
  assert.match(id, /^[0-9a-f]{64}$/);
  try {
    assert.equal(
      docker("inspect", id, "--format", "{{.HostConfig.NetworkMode}}"),
      "none",
    );
    docker(
      "exec",
      id,
      "sh",
      "-ec",
      'for n in 1 2 3 4 5; do if [ "$(redis-cli ping)" = PONG ]; then exit 0; fi; sleep 1; done; exit 1',
    );
    const result = JSON.parse(
      docker(
        ...common,
        "--user",
        "node",
        "--memory",
        "512m",
        "--cpu-period",
        "100000",
        "--cpu-quota",
        String(quota),
        "--network",
        "container:" + id,
        "--tmpfs",
        "/tmp:rw,nosuid,noexec,size=16m,mode=1777",
        "--mount",
        "type=bind,src=" + dir + ",dst=/app,readonly",
        "-w",
        "/app",
        node,
        "timeout",
        "-k",
        "3",
        "170",
        "node",
        "measure.mjs",
        mode,
        String(seed),
        String(quota),
      ),
    );
    assert.deepEqual([result.mode, result.seed, result.q], [mode, seed, quota]);
    assert.equal(result.sha, expected.get(seed));
    assert.equal(result.returnValue, result.sha);
    assert.equal(result.state, "completed");
    assert.equal(result.computes, 1);
    assert.equal(result.writes, 1);
    assert(
      result.samples.some(([, active, ttl]) => active === 1 && ttl > 0),
      "No active lock observed",
    );
    const signal = result.report.signals;
    console.log(
      JSON.stringify({
        seed,
        quota,
        mode,
        starts: result.received.length,
        computes: result.computes,
        writes: result.writes,
        worstDelayMs: result.report.delay.maxLateMs,
        renewals: signal.renewalBatches,
        renewalFailures: signal.lockRenewalFailed,
        stalled: signal.stalled,
        ttlAtWriteMs: result.received[0].ttl,
        missingWhileActive: result.samples.some(
          ([, active, ttl]) => active === 1 && ttl === -2,
        ),
        receiptMs: result.received[0].stored,
        completedMs: result.end,
        sha256: result.sha,
      }),
    );
  } finally {
    if (
      docker(
        "ps",
        "--no-trunc",
        "--filter",
        "id=" + id,
        "--format",
        "{{.ID}}",
      ) === id
    ) {
      assert.equal(docker("inspect", id, "--format", "{{.Name}}"), "/" + name);
      docker("stop", "--time", "3", id);
    }
  }
}

const temp = mkdtempSync(join(tmpdir(), "bullmq-locks-"));
try {
  assert(!temp.includes(","), "Use a temporary directory without commas");
  const dir = join(temp, "app");
  await stage(temp, dir);
  const modes = ["direct", "yield", "thread"];
  if (choice === "once") for (const mode of modes) trial(dir, 22, 15000, mode);
  else {
    const cases = [50000, 25000, 15000].flatMap((q) =>
      modes.map((m) => [q, m]),
    );
    for (let n = 0; n < 3; n++)
      for (const [q, mode] of [...cases.slice(4 * n), ...cases.slice(0, 4 * n)])
        trial(dir, 22 + n, q, mode);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
