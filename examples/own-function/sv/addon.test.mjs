// A dry run of the add-on callbacks and a real local worker. No Svelte install.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import addon from "./index.mjs";
import { workerState } from "./files/invoice.server.js";

test("install once, save in one process and read in another", t => {
  const root = mkdtempSync(join(tmpdir(), "kit report "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "app");
  const routes = join(cwd, "src/routes");
  mkdirSync(routes, { recursive: true });
  writeFileSync(join(cwd, "package.json"), '{"type":"module","private":true}');
  writeFileSync(join(routes, "+page.svelte"), "<p>Home</p>");
  const additions = [];
  const install = () => addon.run({
    dependencyVersion: name => {
      assert.equal(name, "@types/node");
      return undefined;
    },
    cwd,
    cancel: reason => assert.fail(reason),
    sv: {
      devDependency(name, version) {
        additions.push([name, version]);
      },
      file(path, edit) {
        assert.match(path, /^src\/routes\/first-worker\//);
        mkdirSync(join(routes, "first-worker"), { recursive: true });
        writeFileSync(join(cwd, path), edit(""), { flag: "wx" });
      }
    }
  });
  const checkKit = version => addon.setup({
    cwd, isKit: true, directory: { kitRoutes: "src/routes" },
    dependencyVersion: name => name === "@sveltejs/kit" ? version : undefined,
    unsupported: reason => assert.fail(reason)
  });
  assert.throws(() => checkKit("2.0.0"), /SvelteKit 3/);
  checkKit("3.7.0");
  const sibling = join(root, "invoice-worker");
  writeFileSync(sibling, "occupied");
  assert.throws(install, /existing invoice-worker/);
  assert.equal(readFileSync(sibling, "utf8"), "occupied");
  rmSync(sibling);
  const node = (dir, ...args) => execFileSync(process.execPath, args, {
    cwd: dir, encoding: "utf8", timeout: 30_000,
  });
  install();
  assert.throws(install, /unused/);
  assert.deepEqual(additions, [["@types/node", "^24.0.0"]]);
  assert.equal(readFileSync(join(routes, "+page.svelte"), "utf8"), "<p>Home</p>");

  const visit = action => JSON.parse(node(cwd, "--input-type=module", "-e", `
    import { invoice } from "./src/routes/first-worker/invoice.server.js";
    console.log(JSON.stringify(await invoice(process.argv[1] === "save")));
  `, action));
  assert.equal(workerState(cwd), "missing");
  assert.equal(visit("save").ok, false);
  assert(!existsSync(sibling));
  node(root, fileURLToPath(new URL("../../first-worker.mjs", import.meta.url)), "--init", "--example");
  assert.equal(workerState(cwd), "ready");
  assert.equal(visit("check").ok, false);
  assert.equal(visit("save").ok, true); // Lose the first reply.
  assert.match(visit("save").message, /Waiting/);
  assert.match(visit("check").message, /Waiting/);
  const worker = "../invoice-worker/first-job/worker.mjs";
  node(cwd, worker, "work-next", "--id", "svelte-demo-1");
  assert.deepEqual(visit("check"), { ok: true, message: "3 invoices total 250 cents." });
  assert.deepEqual(JSON.parse(node(cwd, worker, "work-next")), { status: "idle" });
});
