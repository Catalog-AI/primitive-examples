// From the repository root, run node --test examples/invoice-openapi/check.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const spec = JSON.parse(readFileSync(new URL("./openapi.json", import.meta.url), "utf8"));
const post = spec.paths["/invoices"].post;
const confirmPath = "/invoices/requests/confirm";
const confirmation = spec.paths[confirmPath].post;
const get = spec.paths["/invoices/{id}"].get;
const json = "application/json";
const input = post.requestBody.content[json];
const invoice = input.example;

function resolve(node) {
  if (!node.$ref) return node;
  assert.match(node.$ref, /^#\/components\//);
  return node.$ref.slice(2).split("/").reduce((value, key) => value[key], spec);
}

// Just the shapes used in this file. All object fields are required.
function accepts(schema, value) {
  const rule = resolve(schema);
  switch (rule.type) {
    case "object":
      assert.equal(rule.additionalProperties, false);
      assert.deepEqual([...rule.required].sort(), Object.keys(rule.properties).sort());
      return value !== null && typeof value === "object" && !Array.isArray(value) &&
        Object.keys(value).length === rule.required.length &&
        rule.required.every((key) => Object.hasOwn(value, key) && accepts(rule.properties[key], value[key]));
    case "array":
      return Array.isArray(value) && value.length >= rule.minItems && value.length <= rule.maxItems &&
        value.every((item) => accepts(rule.items, item));
    case "integer":
      return Number.isSafeInteger(value) && value >= rule.minimum && value <= rule.maximum;
    case "string":
      return typeof value === "string" &&
        (rule.enum ? rule.enum.includes(value) : new RegExp(rule.pattern, "u").test(value));
    default:
      assert.fail(`Unexpected schema type ${rule.type}`);
  }
}

async function setup(t) {
  const root = mkdtempSync(join(tmpdir(), "invoice-api-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (cwd, ...args) =>
    execFileSync(process.execPath, args, { cwd, env: {}, encoding: "utf8", timeout: 30_000 });
  const cli = fileURLToPath(new URL("../first-worker.mjs", import.meta.url));
  run(root, cli, "--init", "--example");
  const app = join(root, "invoice-worker");
  const worker = (...args) => JSON.parse(run(app, "first-job/worker.mjs", ...args));
  const { handleInvoiceRequest } = await import(pathToFileURL(join(app, "route.mjs")));

  // Invoke the generated Web handler directly. No network request is made.
  const seen = new Set();
  async function call(path, init, owner, status, expected) {
    const operation = init.method === "POST" ? spec.paths[path].post : get;
    const response = await handleInvoiceRequest(new Request(`https://app.example${path}`, init), owner);
    const label = `${operation.operationId} ${status}`;
    assert.equal(response.status, status, label);
    const { content, headers } = resolve(operation.responses[status]);
    assert.equal(response.headers.get("content-type"), json);
    const body = await response.json();
    assert.ok(accepts(content[json].schema, body), label);
    assert.deepEqual(body, expected ?? content[json].example, label);
    for (const [name, ref] of Object.entries(headers)) {
      const header = resolve(ref);
      assert.equal(header.required, true);
      assert.ok(accepts(header.schema, response.headers.get(name)), `${label} ${name}`);
    }
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("location"), body.statusUrl ?? null);
    seen.add(label);
    return body;
  }
  const send = path => (status, body = invoice, { owner = "alice", type = json, expected } = {}) =>
    call(path, {
      method: "POST", headers: { "content-type": type },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }, owner, status, expected);
  const poll = (status, path, owner = "alice", expected) => call(path, { method: "GET" }, owner, status, expected);
  return { app, worker, submit: send("/invoices"), confirm: send(confirmPath), poll, seen };
}

test("follow the documented invoice through every declared response", async (t) => {
  const { app, worker, submit, confirm, poll, seen } = await setup(t);
  assert.equal(post.operationId, "submitInvoice");
  assert.equal(post.requestBody.required, true);
  const link = post.responses[202].links.ReadInvoice;
  assert.equal(link.operationId, "getInvoice");
  assert.equal(get.operationId, link.operationId);
  assert.deepEqual(link.parameters, { id: "$request.body#/id" });
  assert.equal(confirmation.operationId, "confirmInvoice");
  assert.deepEqual(confirmation.requestBody, post.requestBody);
  assert.deepEqual(confirmation.responses[200].links.ReadInvoice, link);
  assert.deepEqual(confirmation.responses[200].headers, post.responses[202].headers);
  const [id] = get.parameters;
  assert.equal(id.in, "path");
  assert.equal(id.name, "id");
  assert.equal(id.required, true);
  assert.ok(accepts(id.schema, invoice.id));
  assert.ok(accepts(input.schema, invoice));

  const queue = join(app, "first-job/requests.sqlite");
  await confirm(503);
  assert.equal(existsSync(queue), false, "A check must not create a queue");
  const { statusUrl } = await submit(202);
  assert.equal(statusUrl, `/invoices/${invoice.id}`);
  const pending = readFileSync(queue);
  await confirm(200, JSON.stringify(invoice, null, 2));
  await confirm(503, invoice, { owner: "bob" });
  await confirm(503, { ...invoice, id: "missing" });
  await confirm(409, { ...invoice, cents: [...invoice.cents].reverse() });
  assert.deepEqual(readFileSync(queue), pending);
  await poll(202, statusUrl);
  await poll(503, statusUrl, "bob");
  await poll(503, "/invoices/missing");
  await poll(503, "/invoices/requests"); // Still a valid invoice ID.
  await submit(409, { ...invoice, cents: [...invoice.cents].reverse() });
  assert.equal(worker("work-next").status, "succeeded");
  const done = { statusUrl, status: "succeeded" };
  await confirm(200, invoice, { expected: done });
  await poll(200, statusUrl);

  // Simulate an unconfirmed save by hiding only the disposable app's job definition.
  const config = join(app, "first-job/job.json");
  renameSync(config, config + ".away");
  try {
    await submit(503);
    await confirm(503);
  } finally {
    renameSync(config + ".away", config);
  }
  await submit(202);
  await submit(409, { ...invoice, cents: [1] });
  await poll(200, statusUrl);
  await poll(503, statusUrl, "bob");
  assert.deepEqual(worker("pending").ids, []);

  // A second account can reuse this ID. A lost reply must recover its own result.
  const second = { ...invoice, cents: [7] };
  await submit(202, second, { owner: "bob" });
  assert.equal(worker("work-next").status, "succeeded");
  await submit(202, second, { owner: "bob" });
  await confirm(200, second, { owner: "bob", expected: done });
  await confirm(409, invoice, { owner: "bob" });
  await poll(200, statusUrl, "bob", { status: "succeeded", result: { count: 1, total: 7 } });
  await poll(200, statusUrl);
  assert.deepEqual(worker("pending").ids, []);

  for (const send of [submit, confirm]) {
    await send(400, "{");
    await send(401, invoice, { owner: "" });
    await send(413, JSON.stringify(invoice).padEnd(16_385));
    await send(415, invoice, { type: "text/plain" });
  }
  await poll(401, statusUrl, "");
  await poll(404, "/invoices/Bad-ID");
  const declared = [post, confirmation, get].flatMap((op) =>
    Object.keys(op.responses).map((status) => `${op.operationId} ${status}`));
  assert.deepEqual([...seen].sort(), declared.sort());
});

test("reject invalid inputs and preserve a total larger than a 32-bit integer", async (t) => {
  const { worker, submit, poll } = await setup(t);
  const fields = resolve(input.schema).properties;
  const { minItems, maxItems, items } = fields.cents;
  const smallest = { id: "0", cents: [0] };
  const largest = { id: "a".repeat(64), cents: Array(1000).fill(100_000_000) };
  assert.deepEqual([minItems, maxItems, items.minimum, items.maximum], [1, 1000, 0, 100_000_000]);
  assert.equal(spec.components.schemas.InvoiceResult.properties.total.format, "int64");
  for (const bad of [
    null, [], { id: "a" }, { cents: [1] }, { ...invoice, owner: "bob" },
    ...["", "-a", "A", "a".repeat(65)].map((id) => ({ id, cents: [1] })),
    ...[[], ["1"], [1.5], [-1], [100_000_001], Array(1001).fill(1)].map((cents) => ({ id: "a", cents })),
  ]) {
    assert.equal(accepts(input.schema, bad), false);
    await submit(400, bad);
  }
  // JSON Schema sees parsed numbers, so it cannot distinguish 1.0 from 1.
  for (const number of ["1.0", "1e2", "-0", "1.00000000000000000001"]) {
    await submit(400, `{"id":"a","cents":[${number}]}`);
  }
  assert.deepEqual(worker("pending").ids, []);

  for (const body of [smallest, largest]) {
    assert.ok(accepts(input.schema, body));
    const expected = { statusUrl: `/invoices/${body.id}` };
    await submit(202, JSON.stringify(body).padEnd(16_384), { type: "application/json; charset=utf-8", expected });
    assert.equal(worker("work-next").status, "succeeded");
    const result = { count: body.cents.length, total: body.cents.reduce((sum, n) => sum + n, 0) };
    await poll(200, expected.statusUrl, "alice", { status: "succeeded", result });
  }
});
