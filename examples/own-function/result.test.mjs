import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { hash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const cli = fileURLToPath(new URL("../first-worker.mjs", import.meta.url));
const refused = { ok: false };
const accepted = data => ({ ok: true, bytes: new Uint8Array(Buffer.from(data)) });
const receiptFor = data => ({
  id: "sample-1", status: "succeeded", bytes: Buffer.byteLength(data), sha256: hash("sha256", data),
});

async function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "own result "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (...args) => execFileSync(process.execPath, args, { cwd: root, timeout: 15_000, env: {} });
  writeFileSync(join(root, "report.mts"), `
    import { appendFileSync } from "node:fs";
    export function report({ text, repeat }: { text: string; repeat: number }) {
      appendFileSync(new URL("./calls", import.meta.url), "1");
      return text.repeat(repeat);
    }`);
  run(cli, "--init", "--from", "./report.mts#report");
  copyFileSync(new URL("./result.mts", import.meta.url), join(root, "result.mts"));
  const { readResult } = await import(pathToFileURL(join(root, "result.mts")).href);
  const client = await import(pathToFileURL(join(root, "first-job/client.mjs")).href);
  const command = (...args) => JSON.parse(run("first-job/worker.mjs", ...args));

  async function request(id, input) {
    const reply = await client.requestJob(id, Buffer.from(JSON.stringify(input)));
    assert.deepEqual(reply, { ok: true, receipt: { id, status: "pending" } });
    return reply.receipt;
  }
  return {
    readResult, command, request,
    calls: () => readFileSync(join(root, "calls"), "utf8"),
    started: join(root, "started"),
    replaceWorker: script => writeFileSync(join(root, "first-job/worker.mjs"), script),
    async finish(id, input) {
      await request(id, input);
      command("work-next", "--id", id);
      const reply = await client.readJobStatus(id);
      assert.equal(reply.ok && reply.receipt.status, "succeeded");
      return reply.receipt;
    },
  };
}

test("a succeeded receipt returns the original bytes and never calculates", async t => {
  const app = await fixture(t);
  const text = 'São Paulo, 東京 🚲 "quoted"\n';
  const receipt = await app.finish("sample-1", { text, repeat: 1 });
  const other = await app.finish("sample-2", { text: "other", repeat: 1 });
  const pending = await app.request("waiting", { text, repeat: 1 });

  const changing = { ...receipt };
  const reply = app.readResult(changing);
  Object.assign(changing, other);
  assert.deepEqual(await reply, accepted(JSON.stringify(text)));

  for (const forged of [
    { ...receipt, bytes: receipt.bytes - 1 },
    { ...receipt, bytes: receipt.bytes + 1 },
    { ...receipt, sha256: other.sha256 },
    { ...receipt, id: other.id },
    { ...receipt, id: "missing" },
    { ...receipt, id: pending.id },
    pending,
  ]) {
    assert.deepEqual(await app.readResult(forged), refused);
  }
  assert.equal(app.calls(), "11");
  assert.deepEqual(app.command("pending"), { ids: ["waiting"], more: false });
});

test("a multibyte result of exactly 256 KiB is accepted", async t => {
  const app = await fixture(t);
  const receipt = await app.finish("largest", { text: "é", repeat: 131_071 });
  assert.equal(receipt.bytes, 262_144);
  const result = await app.readResult(receipt);
  assert(result.ok);
  assert(Buffer.from(JSON.stringify("é".repeat(131_071))).equals(result.bytes));
});

test("invalid receipts and options never start the worker", async t => {
  const app = await fixture(t);
  const receipt = receiptFor("5");
  app.replaceWorker(`
    import { writeFileSync } from "node:fs";
    writeFileSync(new URL("../started", import.meta.url), "yes");
    console.log("5");`);
  for (const value of [
    undefined, null, "sample-1", {},
    ...[undefined, "pending", "failed"].map(status => ({ ...receipt, status })),
    ...[undefined, "", "--id", "../sample-1", "bad id", "sample-1\n", "b".repeat(65), ["sample-1"]]
      .map(id => ({ ...receipt, id })),
    ...[undefined, "1", 0, -1, 1.5, NaN, Infinity, 262_145].map(bytes => ({ ...receipt, bytes })),
    ...[undefined, "bad", receipt.sha256.toUpperCase(), `${receipt.sha256}\n`, [receipt.sha256]]
      .map(sha256 => ({ ...receipt, sha256 })),
  ]) {
    assert.deepEqual(await app.readResult(value), refused);
  }
  for (const timeoutMs of [0, -1, 1.5, "100", Infinity, 60_001]) {
    assert.deepEqual(await app.readResult(receipt, { timeoutMs }), refused);
  }
  assert(!existsSync(app.started));
  assert.deepEqual(await app.readResult(receipt), accepted("5"));
  assert(existsSync(app.started));
});

test("only a clean exit with exactly the verified JSON and one newline is accepted", async t => {
  const app = await fixture(t);
  const json = '{"city":"São Paulo"}';
  const receipt = receiptFor(json);
  const print = data => `process.stdout.write(Buffer.from("${Buffer.from(data).toString("base64")}", "base64"));`;

  process.env.RESULT_TEST_PRIVATE = "private";
  t.after(() => { delete process.env.RESULT_TEST_PRIVATE; });
  app.replaceWorker(`
    if (process.env.RESULT_TEST_PRIVATE || process.argv.slice(2).join() !== "result,sample-1") process.exit(1);
    console.error("a warning longer than the result ".repeat(10));
    ${print(`${json}\n`)}`);
  assert.deepEqual(await app.readResult(receipt), accepted(json));

  for (const output of [
    "", json, `${json}\r\n`, `${json}\n\n`, ` ${json}\n`, `log\n${json}\n`, `${json} `,
    `${json.replace("Paulo", "Pedro")}\n`,
  ]) {
    app.replaceWorker(print(output));
    assert.deepEqual(await app.readResult(receipt), refused, JSON.stringify(output));
  }

  // These match the receipt's length and hash but are not UTF-8 JSON.
  for (const data of [Buffer.from([0x22, 0xff, 0x22]), Buffer.from("not json"), Buffer.from("\ufeff5")]) {
    app.replaceWorker(print(Buffer.concat([data, Buffer.from("\n")])));
    assert.deepEqual(await app.readResult(receiptFor(data)), refused);
  }

  app.replaceWorker('console.log("5".repeat(262145))');
  assert.deepEqual(await app.readResult(receiptFor("5".repeat(262_144))), refused);
  app.replaceWorker(`${print(`${json}\n`)} console.error("private detail"); process.exitCode = 1;`);
  assert.deepEqual(await app.readResult(receipt), refused);
  app.replaceWorker(`${print(`${json}\n`)} setInterval(() => {}, 10_000);`);
  assert.deepEqual(await app.readResult(receipt, { timeoutMs: 300 }), refused);
});
