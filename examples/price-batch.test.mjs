import assert from "node:assert/strict";
import { hash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { approve as approveSingle } from "./accept-prices.mjs";
import {
  planPrices,
  setupBatches,
  collectPart,
  priceBatchReport,
  batchStatus,
} from "./price-batch.mjs";
import { receipt, complete, largeCatalog } from "./price-fixtures.mjs";
import {
  preparePriceParts,
  preparePriceJob,
  jobInputBytes,
} from "../jobs/lib/price-audit.ts";
const owner = 7,
  shop = 12;
const small = {
  currency: "USD",
  catalog: "sku,price_cents\nB,1950\nA,9\n",
  feed: "sku,price_cents\nA,10\nB,1950\n",
};
const site = { workspaceId: "ws", projectId: "pr", environment: "dev" };
const spec = JSON.parse(
  readFileSync(new URL("../jobs/prepared-prices.json", import.meta.url)),
);
const deployed = {
  ...spec,
  active: true,
  id: receipt.versionId,
  digest: hash(
    "sha256",
    readFileSync(new URL("../jobs/prepared-prices.mjs", import.meta.url)),
  ),
};
const target = (p) => ({
  approvalId: randomUUID(),
  ...site,
  versionId: deployed.id,
  approval: p.review.approval,
  maximumCreditMicroUsd: p.review.runs * 18000,
});
function open(path = ":memory:") {
  const db = new DatabaseSync(path);
  setupBatches(db);
  db.exec("INSERT OR IGNORE INTO shops (shop,owner) VALUES (12,7),(13,8)");
  return db;
}

// The job runs in memory. No project, credit, external requests or files from a shop.
function service() {
  const records = new Map(),
    keys = new Map(),
    requests = [];
  const quote = {
    reservedSeconds: 180,
    microUsdPerSecond: 100,
    maxCreditMicroUsd: 18000,
  };
  const jobs = {
    me: async () => ({ ...site, backend: "aws", scopes: ["read", "run"] }),
    estimate: async (params) => {
      assert.deepEqual(params, { maxAttempts: 2, timeoutSeconds: 30 });
      return { ...quote };
    },
    jobs: {
      list: async () => ({
        items: [
          {
            name: deployed.name,
            activeVersionId: deployed.id,
            versions: [structuredClone(deployed)],
          },
        ],
      }),
    },
    runs: {
      async create(name, { input, idempotencyKey: key }) {
        assert.equal(name, spec.name);
        const text = JSON.stringify(input);
        assert.ok(Buffer.byteLength(text) <= jobInputBytes);
        assert.ok(!text.includes("gid://"));
        requests.push(key);
        if (!keys.has(key)) {
          const tag = "p" + (keys.size + 1) + "_";
          const value = await complete(input, !keys.size, tag);
          records.set(value.run.id, value);
          keys.set(key, { text, id: value.run.id });
        }
        const prior = keys.get(key);
        assert.equal(text, prior.text);
        return { ...receipt, id: prior.id };
      },
      get: async (id) => records.get(id).run,
      evidence: async (id) => records.get(id).proof,
    },
    artifacts: {
      async downloadVerified(file) {
        return Array.from(records.values()).find(
          (f) => f.run.artifacts[0].id === file.id,
        ).bytes;
      },
    },
  };
  return { jobs, quote, keys, requests, records };
}

test("50,000 products, lost submission and commit replies, reopen twice, only one complete CSV", async (t) => {
  const source = largeCatalog();
  assert.equal(preparePriceJob(source).inputJson, null);
  let plan = planPrices(source);
  assert.equal(plan.review.runs, 7);
  assert.equal(plan.review.largestInputBytes, 262118);
  assert.equal(plan.review.compared, 50000);
  assert.equal(plan.review.changed, 2500);
  assert.equal(plan.review.bytes, 52557);
  assert.equal(
    plan.review.reportSha256,
    "75c2dc1628adcfd302a9b08c7a01ff6951a9c35ba5ac4631e25650a4f597ee4f",
  );
  const dir = mkdtempSync(join(tmpdir(), "price-parts-")),
    path = join(dir, "shop.db");
  let db = open(path);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const confirmed = target(plan);
  const batch = plan.approve(db, owner, shop, confirmed);
  const { jobs, keys, requests, records } = service();
  const create = jobs.runs.create;
  jobs.runs.create = async (...args) => {
    await create(...args);
    throw Error("Submission reply lost");
  };
  assert.equal(await plan.submitPart(db, jobs, owner, batch, 2), false);
  await assert.rejects(
    plan.submitPart(db, jobs, owner, batch, 1),
    /reply lost/,
  );
  assert.equal(requests.length, 1);
  jobs.runs.create = create;
  for (let part = 1; part <= 7; part++) {
    if (part === 1 || part === 4) {
      db.close();
      db = open(path);
      plan = planPrices(source);
    }
    assert.equal(plan.approve(db, owner, shop, confirmed), batch);
    assert.deepEqual(batchStatus(db, owner, batch), {
      saved: part - 1,
      runs: 7,
      next: part,
      waiting: false,
    });
    assert.equal(await plan.submitPart(db, jobs, owner, batch, part), true);
    assert.equal(await plan.submitPart(db, jobs, owner, batch, part), true);
    assert.equal(
      await plan.submitPart(db, jobs, owner, batch, part + 1),
      false,
    );
    const key = "price-batch/" + batch + "/" + part;
    assert.equal(requests.at(-1), key);
    const value = records.get(keys.get(key).id);
    value.run.status = "running";
    assert.equal(await collectPart(db, jobs, owner, batch, part), "running");
    assert.equal(priceBatchReport(db, owner, batch), null);
    assert.equal(batchStatus(db, owner, batch).waiting, true);
    value.run.status = "succeeded";
    const saves = await Promise.all(
      [1, 2].map(() => collectPart(db, jobs, owner, batch, part)),
    );
    assert.equal(saves.filter((s) => s === "saved").length, 1);
    assert.equal(await collectPart(db, null, owner, batch, part), null);
  }
  assert.equal(keys.size, 7);
  assert.equal(requests.length, 8);
  assert.deepEqual(batchStatus(db, owner, batch), {
    saved: 7,
    runs: 7,
    next: null,
    waiting: false,
  });
  assert.equal(
    hash("sha256", priceBatchReport(db, owner, batch)),
    plan.review.reportSha256,
  );
  assert.equal(priceBatchReport(db, 8, batch), null);
  db.exec("UPDATE price_parts SET csv=zeroblob(bytes) WHERE part=4");
  assert.throws(() => priceBatchReport(db, owner, batch), /Stored part/);
});

test("size in UTF-8, reverse order, zero changes, and global validation before any split", () => {
  const rows = Array.from(
    { length: 1500 },
    (_, i) => "木".repeat(65) + i + ",199",
  );
  const table = (lines) => "sku,price_cents\n" + lines.join("\n") + "\n";
  const sample = {
    currency: "CAD",
    catalog: table(rows),
    feed: table(rows.toReversed()),
  };
  const { parts } = preparePriceParts(sample);
  assert.ok(parts.length >= 3);
  for (const text of parts) {
    assert.ok(Buffer.byteLength(text) <= jobInputBytes);
    const part = JSON.parse(text);
    assert.equal(part.catalog, part.feed);
  }
  const p = planPrices(sample);
  assert.equal(p.review.runs, parts.length);
  assert.equal(p.review.changed, 0);
  assert.equal(
    p.review.bytes,
    Buffer.byteLength("sku,expected_cents,actual_cents\n"),
  );
  assert.throws(
    () => planPrices({ ...sample, feed: sample.feed + rows.at(-1) + "\n" }),
    /Resolve/,
  );
  assert.throws(
    () => planPrices({ ...sample, catalog: table(rows.slice(1)) }),
    /Resolve/,
  );
  assert.throws(
    () =>
      planPrices({
        ...sample,
        catalog: sample.catalog.replace(",199", ",USD"),
      }),
    /Resolve/,
  );
});

test("no submission with changed input, stale scope, wrong environment, version, bytecode, schema, or an invalid quote", async (t) => {
  const db = open();
  t.after(() => db.close());
  const p = planPrices(small);
  const approve = (overrides) =>
    p.approve(db, owner, shop, { ...target(p), ...overrides });
  for (const x of [
    { approval: "x" },
    { versionId: null },
    { maximumCreditMicroUsd: -1 },
    { maximumCreditMicroUsd: 0.25 },
  ])
    assert.throws(() => approve(x), /Invalid/);
  const { jobs, requests, quote } = service();
  const tight = approve({ maximumCreditMicroUsd: 17999 });
  await assert.rejects(p.submitPart(db, jobs, owner, tight, 1), /Credit/);
  const batch = approve();
  assert.equal(await p.submitPart(db, null, owner, tight, 1), false);
  assert.equal(await p.submitPart(db, null, 8, batch, 1), false);
  assert.equal(batchStatus(db, 8, batch), null);
  assert.throws(() => p.approve(db, 8, shop, target(p)), /unavailable/);
  const other = planPrices({ ...small, feed: small.feed.replace("10", "11") });
  await assert.rejects(
    other.submitPart(db, jobs, owner, batch, 1),
    /input changed/,
  );
  const me = await jobs.me();
  for (const change of [
    { scopes: ["read"] },
    { backend: "unrecognized" },
    { workspaceId: "other" },
    { projectId: "other" },
    { environment: "prod" },
  ]) {
    await assert.rejects(
      p.submitPart(
        db,
        { ...jobs, me: async () => ({ ...me, ...change }) },
        owner,
        batch,
        1,
      ),
      /scope|project/,
    );
  }
  for (const change of [
    { active: false },
    { id: "new" },
    { digest: "new" },
    { maxAttempts: 3 },
    { timeoutSeconds: 31 },
    { inputSchema: {} },
  ]) {
    const state = await jobs.jobs.list();
    Object.assign(state.items[0].versions[0], change);
    await assert.rejects(
      p.submitPart(
        db,
        { ...jobs, jobs: { list: async () => state } },
        owner,
        batch,
        1,
      ),
      /active job/,
    );
  }
  for (const change of [
    { microUsdPerSecond: 0, maxCreditMicroUsd: 0 },
    { reservedSeconds: 1, maxCreditMicroUsd: 100 },
    { maxCreditMicroUsd: 0 },
    { maxCreditMicroUsd: undefined },
    { microUsdPerSecond: 101, maxCreditMicroUsd: 18180 },
  ])
    await assert.rejects(
      p.submitPart(
        db,
        { ...jobs, estimate: async () => ({ ...quote, ...change }) },
        owner,
        batch,
        1,
      ),
      /Credit/,
    );
  assert.equal(requests.length, 0);
  const ok = await p.submitPart(
    db,
    {
      ...jobs,
      estimate: async () => {
        db.exec("UPDATE shops SET owner=8 WHERE shop=12");
        return quote;
      },
    },
    owner,
    batch,
    1,
  );
  assert.equal(ok, false);
  assert.equal(requests.length, 0);
});

test("stop on a mismatched receipt, failed run, incomplete proof or transfer during the download", async (t) => {
  const db = open();
  t.after(() => db.close());
  const p = planPrices(small);
  const batch = p.approve(db, owner, shop, target(p));
  const { jobs, records, requests } = service();
  const changed = {
    ...jobs,
    runs: { create: async () => ({ ...receipt, versionId: "new" }) },
  };
  await assert.rejects(
    p.submitPart(db, changed, owner, batch, 1),
    /Unexpected receipt/,
  );
  assert.equal(batchStatus(db, owner, batch).waiting, false);
  assert.ok(await p.submitPart(db, jobs, owner, batch, 1));
  const [result] = records.values();
  const collect = () => collectPart(db, jobs, owner, batch, 1);
  result.run.status = "failed";
  assert.equal(await collect(), "failed");
  assert.ok(await p.submitPart(db, jobs, owner, batch, 1));
  assert.equal(requests.length, 1);
  result.run.status = "succeeded";
  result.proof.verification.coverage = "partial";
  await assert.rejects(collect(), /confirm/);
  result.proof.verification.coverage = "complete";
  assert.equal(priceBatchReport(db, owner, batch), null);
  jobs.artifacts.downloadVerified = async () => {
    db.exec(
      "UPDATE shops SET owner=8 WHERE shop=12; UPDATE shops SET owner=7 WHERE shop=12;",
    );
    return result.bytes;
  };
  assert.equal(await collect(), null);
  assert.equal(batchStatus(db, owner, batch), null);
  assert.equal(
    db.prepare("SELECT count(csv) AS files FROM price_parts").get().files,
    0,
  );
});

test("lost approval reply cannot change the destination, amount, or revive a superseded approval", (t) => {
  const db = open();
  t.after(() => db.close());
  const plan = planPrices(small);
  const confirmed = target(plan);
  const approve = (changes) =>
    plan.approve(db, owner, shop, { ...confirmed, ...changes });
  const first = approve();
  assert.equal(approve(), first);
  assert.throws(() => approve({ approvalId: undefined }), /Invalid/);
  for (const change of [
    { projectId: "elsewhere" },
    { maximumCreditMicroUsd: 99999 },
    { versionId: "new" },
    { environment: "prod" },
  ]) {
    assert.throws(() => approve(change), /unavailable/);
  }
  assert.throws(() => plan.approve(db, 8, 13, confirmed), /unavailable/);
  const second = approve({ approvalId: randomUUID() });
  assert.throws(() => approve(), /unavailable/);
  assert.ok(batchStatus(db, owner, second));
  db.exec(
    "UPDATE shops SET owner=8 WHERE shop=12; UPDATE shops SET owner=7 WHERE shop=12;",
  );
  assert.throws(() => approve({ approvalId: second }), /unavailable/);
  assert.equal(batchStatus(db, owner, second), null);
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM price_batches").get().n,
    2,
  );
});

test("one decision cannot authorize both a single report and a batch", (t) => {
  const db = open();
  t.after(() => db.close());
  const plan = planPrices(small);
  const single = (key) =>
    approveSingle(db, owner, shop, deployed.id, small, key);
  const batch = (key) =>
    plan.approve(db, owner, shop, { ...target(plan), approvalId: key });
  const original = single(randomUUID());
  const current = batch(randomUUID());
  assert.throws(() => batch(original), /unavailable/);
  assert.throws(() => single(current), /unavailable/);
  assert.throws(() => single(original), /unavailable/);
  assert.equal(batch(current), current);
  assert.ok(batchStatus(db, owner, current));
});

test("a batch with no changed prices still returns one header, and a new approval revokes access", async (t) => {
  const db = open();
  t.after(() => db.close());
  const p = planPrices({ ...small, feed: small.catalog });
  const batch = p.approve(db, owner, shop, target(p));
  const { jobs } = service();
  await p.submitPart(db, jobs, owner, batch, 1);
  assert.equal(await collectPart(db, jobs, owner, batch, 1), "saved");
  assert.equal(
    priceBatchReport(db, owner, batch).toString(),
    "sku,expected_cents,actual_cents\n",
  );
  db.exec("UPDATE price_batches SET report_sha='wrong'");
  assert.throws(() => priceBatchReport(db, owner, batch), /Combined/);
  p.approve(db, owner, shop, target(p));
  assert.equal(priceBatchReport(db, owner, batch), null);
});
