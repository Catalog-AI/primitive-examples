// Needs a dist/ build that matches release 1.1.0. Tests change only temporary copies.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  appendFileSync, copyFileSync, linkSync, mkdirSync, mkdtempSync, readFileSync,
  realpathSync, renameSync, rmSync, symlinkSync, truncateSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("./connect.mjs", import.meta.url));
const dist = fileURLToPath(new URL("./dist/", import.meta.url));
const files = ["server.mjs", "comparison.html"];
const windows = process.platform === "win32";
const node = realpathSync.native(process.execPath);

const usage = "Usage: node connect.mjs codex|claude|copilot|zed [directory]\n";
const badPath = "connect: Invalid or unsupported path.\n";
const badFiles = "connect: Both files must match release 1.1.0 and be regular files with no links.\n";

function bundle(t, name = "bundle") {
  const base = mkdtempSync(join(tmpdir(), "worker-planner-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const dir = join(base, name);
  mkdirSync(dir);
  for (const file of files) copyFileSync(join(dist, file), join(dir, file));
  return realpathSync.native(dir);
}

function run(args, cwd) {
  const { error, status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], {
    cwd, encoding: "utf8", timeout: 15_000,
  });
  assert.ifError(error);
  return { status, stdout, stderr };
}

function accepted(args, cwd) {
  const { status, stdout, stderr } = run(args, cwd);
  assert.deepEqual({ status, stderr }, { status: 0, stderr: "" });
  return stdout;
}

function refused(args, stderr) {
  assert.deepEqual(run(args), { status: 1, stdout: "", stderr });
}

const quote = text => `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

test("prints only the requested configuration", t => {
  const dir = bundle(t, windows ? "Plan é 計画 'a'" : "Plan \"é\" \\ 計画 'a'");
  const server = join(dir, "server.mjs");

  assert.equal(accepted(["codex", dir]), [
    "[mcp_servers.worker_planner]",
    `command = ${quote(node)}`,
    `args = [${quote(server)}]`,
    'enabled_tools = ["compare_worker_counts", "choose_worker_placement"]',
    "",
  ].join("\n"));
  assert.deepEqual(JSON.parse(accepted(["claude", dir])), {
    mcpServers: { worker_planner: { command: node, args: [server] } },
  });
  assert.deepEqual(JSON.parse(accepted(["copilot", dir])), {
    mcpServers: { worker_planner: { type: "stdio", command: node, args: [server], tools: ["compare_worker_counts", "choose_worker_placement"] } },
  });
  const zed = JSON.parse(accepted(["zed", dir]));
  assert.deepEqual(zed.context_servers, {
    worker_planner: { command: node, args: [server], remote: false },
  });
  assert.deepEqual(zed.agent, { profiles: { worker_planner: {
    name: "Worker Planner",
    tools: {},
    enable_all_context_servers: false,
    context_servers: { worker_planner: { tools: { compare_worker_counts: true, choose_worker_placement: true } } },
  } } });
});

test("resolves the current, relative and linked directory", t => {
  const dir = bundle(t);
  const link = join(dirname(dir), "link");
  symlinkSync(dir, link, "junction");
  const expected = accepted(["claude", dir]);

  assert.equal(accepted(["claude"], dir), expected);
  assert.equal(accepted(["claude", "bundle"], dirname(dir)), expected);
  assert.equal(accepted(["claude", link]), expected);
});

test("refuses bad arguments", t => {
  const dir = bundle(t);
  for (const args of [[], [""], ["other", dir], ["Codex", dir], ["constructor", dir], ["codex", dir, "extra"]]) {
    refused(args, usage);
  }
  refused(["codex", ""], badPath);
  refused(["codex", join(dir, "missing")], badPath);
  refused(["codex", join(dir, "server.mjs")], badFiles);
});

test("refuses control characters and editor variables in paths", t => {
  for (const name of ["${HOME}", "a\u007fb", ...(windows ? [] : ["a\nb"])]) {
    const dir = bundle(t, name);
    const link = join(dirname(dir), "clean");
    symlinkSync(dir, link, "junction");
    refused(["copilot", dir], badPath);
    refused(["copilot", link], badPath);
  }
});

const changes = {
  "missing file": path => rmSync(path),
  "directory": path => { rmSync(path); mkdirSync(path); },
  "short file": path => truncateSync(path, 100),
  "long file": path => appendFileSync(path, "\n"),
  "changed byte": path => {
    const data = readFileSync(path);
    data[0] ^= 1;
    writeFileSync(path, data);
  },
  "hard link": path => linkSync(path, `${path}.other`),
};
// Windows needs extra privileges for file symlinks and has no mkfifo.
if (!windows) {
  changes["symbolic link"] = path => {
    renameSync(path, `${path}.real`);
    symlinkSync(`${path}.real`, path);
  };
  changes["FIFO"] = path => {
    rmSync(path);
    assert.equal(spawnSync("mkfifo", [path]).status, 0);
  };
}

for (const [name, change] of Object.entries(changes)) {
  test(`refuses a ${name} in place of either file`, t => {
    for (const file of files) {
      const dir = bundle(t);
      change(join(dir, file));
      refused(["codex", dir], badFiles);
      refused(["zed", dir], badFiles);
    }
  });
}
