// Checks that a request saved under one Node version can be finished under another.
// Use a trusted checkout and two Node executables on macOS or Linux.
// From the repository root, run
//
//   NODE_BEFORE=/path/to/old/bin/node NODE_AFTER=/path/to/new/bin/node \
//     node --test examples/first-worker-package/check-node-switch.mjs
//
// Set WORKER_CLI to the absolute path of a trusted installed CLI to test a package.
// Both callers use the same worker files. This covers a runtime change only.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const cli = process.env.WORKER_CLI ?? fileURLToPath(new URL("../first-worker.mjs", import.meta.url));
assert(isAbsolute(cli), "Use the absolute path to a trusted CLI.");
const nodes = ["NODE_BEFORE", "NODE_AFTER"].map((name) => {
  const path = process.env[name];
  assert(path && isAbsolute(path), `Set ${name} to the absolute path of a trusted Node binary.`);
  return { name, path };
});

const report = '{"count":3,"total":250}';
const done = JSON.stringify({ id: "invoice-1", status: "succeeded", bytes: 23, sha256: hash("sha256", report) });
const pending = (id) => JSON.stringify({ id, status: "pending" });
const queue = (...ids) => JSON.stringify({ ids, more: false });

for (const [origin, other] of [nodes, nodes.toReversed()]) {
  test(`${other.name} finishes a request saved by ${origin.name}`, (t) => {
    const dir = mkdtempSync(join(tmpdir(), "switch-node-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const app = join(dir, "invoice-worker");
    const env = { HOME: dir, TMPDIR: dir, LC_ALL: "C" };

    const run = (node, cwd, args, input) => {
      const child = spawnSync(node.path, args, {
        cwd, env, input, encoding: "utf8", timeout: 30000, killSignal: "SIGKILL",
      });
      assert(!child.error, `${node.name} could not complete a command (${child.error?.code})`);
      return child;
    };
    const work = (node, args, input) => run(node, app, ["first-job/worker.mjs", ...args], input);
    // Compare without an assertion diff so a failure never prints the reply.
    const expect = (node, args, line, input) => {
      const child = work(node, args, input);
      const label = `${node.name} ${args.join(" ")}`;
      assert.equal(child.status, 0, `${label} failed`);
      assert(child.stdout === line + "\n", `${label} printed an unexpected reply`);
    };

    const versions = [origin, other].map((node) => {
      const version = run(node, dir, ["--version"]).stdout.trim();
      assert.match(version, /^v\d+\.\d+\.\d+/, `${node.name} is not a Node binary`);
      t.diagnostic(`${node.name} is ${version}`);
      return version;
    });
    assert.notEqual(versions[0], versions[1], "Choose two different Node versions.");

    assert.equal(run(origin, dir, [cli, "--init", "--example"]).status, 0, "Could not create the example");
    const sample = readFileSync(join(app, "sample.json"));
    const waiting = "[10, 20]\n";
    expect(origin, ["request", "waiting-1"], pending("waiting-1"), waiting);
    // Discard this reply as if the caller lost it. The queue shows what was saved.
    assert.equal(work(origin, ["request", "invoice-1"], sample).status, 0);
    expect(origin, ["pending"], queue("waiting-1", "invoice-1"));

    // Recover the lost receipt after the switch, then finish only that request.
    expect(other, ["request", "invoice-1"], pending("invoice-1"), sample);
    expect(other, ["work-next", "--id", "invoice-1"], done);

    // Switch back. Dropping the final line break keeps the JSON value but changes the bytes.
    const conflict = work(origin, ["request", "invoice-1"], sample.subarray(0, -1));
    assert.equal(conflict.status, 1, "Changed bytes must be refused");
    assert(conflict.stdout === "", "A conflict must not print a receipt");
    assert(conflict.stderr.includes("This ID already belongs to another request."), "Expected an ID conflict");

    // Both versions must agree on the finished request and the untouched one.
    for (const node of [origin, other]) {
      expect(node, ["request", "invoice-1"], done, sample);
      expect(node, ["result", "invoice-1"], report);
      expect(node, ["request", "waiting-1"], pending("waiting-1"), waiting);
      expect(node, ["pending"], queue("waiting-1"));
    }
  });
}
