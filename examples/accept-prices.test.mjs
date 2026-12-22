// Use the SDK declared by this checkout. Only the loopback server is contacted.
import assert from "node:assert/strict";
import { hash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import project from "../package.json" with { type: "json" };
import { complete, receipt } from "./price-fixtures.mjs";
import { preparePriceJob } from "../jobs/lib/price-audit.ts";
import { accept, approve, report, setup, submit } from "./accept-prices.mjs";

const dependencies = { ...project.dependencies, ...project.devDependencies };
const clients = ["@primitivesystemsdev/sdk", "@primitivesystems/sdk"].filter(
  (name) => Object.hasOwn(dependencies, name),
);
assert.equal(
  clients.length,
  1,
  "Declare exactly one SDK in the project root. See docs/accept-prices.md.",
);
const { Jobs } = await import(clients[0]);

const owner = 7,
  shop = 12,
  version = "ver_approved";
const source = {
  currency: "USD",
  catalog: "sku,price,note\nA,12,private\nB,18.95,private\n",
  feed: "sku,price\nB,19.95\nA,12\n",
};
const csv = "sku,expected_cents,actual_cents\nB,1895,1995\n";
const input = JSON.parse(preparePriceJob(source).inputJson);
function listing() {
  const read = (ext) =>
    readFileSync(new URL("../jobs/prepared-prices." + ext, import.meta.url));
  const active = {
    ...JSON.parse(read("json")),
    id: version,
    active: true,
    digest: hash("sha256", read("mjs")),
  };
  return {
    items: [
      { name: receipt.job, activeVersionId: version, versions: [active] },
    ],
  };
}
function open(path = ":memory:") {
  const db = new DatabaseSync(path);
  setup(db);
  db.exec("INSERT OR IGNORE INTO shops(shop, owner) VALUES (12,7), (13,8)");
  return db;
}

test("one saved report across a lost submission, two attempts, duplicate completion and a reopened database", async (t) => {
  const temp = mkdtempSync(join(tmpdir(), "example-prices-"));
  const path = join(temp, "shop.sqlite");
  let db = open(path);
  t.after(() => {
    db.close();
    rmSync(temp, { recursive: true, force: true });
  });
  const decision = randomUUID();
  const rev = approve(db, owner, shop, version, source, decision);
  let checks = 0,
    posts = 0,
    reads = 0,
    downloads = 0,
    fixture,
    corrupt = true;
  const server = createServer(async (req, res) => {
    try {
      const send = (value) => res.end(JSON.stringify(value));
      if (req.method === "POST") {
        assert.equal(req.url, "/v1/jobs/prepared-prices/runs");
        assert.equal(req.headers["idempotency-key"], "prices/" + rev);
        let body = "";
        for await (const chunk of req) body += chunk;
        assert.deepEqual(JSON.parse(body), { input });
        assert.ok(!body.includes("private"));
        if (++posts === 1) {
          fixture = await complete(input);
          return req.socket.destroy();
        }
        return send(receipt);
      }
      assert.equal(req.method, "GET");
      if (req.url === "/v1/jobs") {
        checks++;
        return send(listing());
      }
      reads++;
      if (req.url === "/v1/runs/run_A") return send(fixture.run);
      if (req.url === "/v1/runs/run_A/evidence") return send(fixture.proof);
      assert.equal(req.url, "/v1/artifacts/art_2/download");
      downloads++;
      const bytes = Buffer.from(fixture.bytes);
      if (corrupt) bytes[bytes.length - 2] ^= 1;
      res.end(bytes);
    } catch (e) {
      res.statusCode = 500;
      res.end();
      throw e;
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const jobs = new Jobs({
    baseUrl: "http://127.0.0.1:" + server.address().port,
    apiKey: "loopback-fixture",
    retries: 0,
  });
  await assert.rejects(submit(db, jobs, owner, rev, source), {
    code: "UNREACHABLE",
  });
  db.close();
  db = open(path);
  assert.equal(approve(db, owner, shop, version, source, decision), rev);
  assert.equal(await submit(db, jobs, owner, rev, source), true);
  assert.equal(await submit(db, jobs, owner, rev, source), true);
  await assert.rejects(
    submit(db, jobs, owner, rev, { ...source, currency: "GBP" }),
    /Input changed/,
  );
  assert.equal(posts, 2);
  assert.equal(checks, 2);
  assert.equal(await accept(db, jobs, 8, rev), false);
  assert.equal(reads, 0);
  await assert.rejects(accept(db, jobs, owner, rev), {
    code: "DIGEST_MISMATCH",
  });
  assert.equal(report(db, owner, rev), null);
  corrupt = false;
  const results = await Promise.all(
    Array.from({ length: 4 }, () => accept(db, jobs, owner, rev)),
  );
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(downloads, 2);
  db.close();
  db = open(path);
  assert.equal(await accept(db, jobs, owner, rev), false);
  assert.equal(reads, 6);
  assert.equal(report(db, 8, rev), null);
  assert.equal(Buffer.from(report(db, owner, rev)).toString(), csv);
  const row = db
    .prepare("SELECT run,artifact,receipt FROM checks WHERE revision=?")
    .get(rev);
  assert.deepEqual(
    { ...row },
    { run: "run_A", artifact: "art_2", receipt: "exp_A" },
  );
  db.exec("UPDATE shops SET owner=8 WHERE shop=12");
  assert.equal(report(db, owner, rev), null);
  assert.equal(report(db, 8, rev), null);
  db.exec("UPDATE shops SET owner=7 WHERE shop=12");
  assert.equal(report(db, owner, rev), null);
  assert.equal(await accept(db, jobs, owner, rev), false);
  assert.equal(reads, 6);
});

test("repeating approval while a reply is in flight keeps one request key", async (t) => {
  const db = open();
  t.after(() => db.close());
  const decision = randomUUID();
  const review = () => approve(db, owner, shop, version, source, decision);
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  const keys = [];
  const jobs = {
    jobs: { list: listing },
    runs: {
      async create(name, request) {
        assert.equal(name, receipt.job);
        assert.deepEqual(request.input, input);
        keys.push(request.idempotencyKey);
        if (keys.length === 1) {
          started.resolve();
          await pending.promise;
        }
        return receipt;
      },
    },
  };
  const first = submit(db, jobs, owner, review(), source);
  await Promise.race([started.promise, first]);
  assert.equal(await submit(db, jobs, owner, review(), source), true);
  pending.resolve();
  assert.equal(await first, true);
  assert.equal(await submit(db, jobs, owner, review(), source), true);
  assert.deepEqual(keys, ["prices/" + decision, "prices/" + decision]);
  assert.deepEqual(
    db
      .prepare("SELECT run FROM checks")
      .all()
      .map((r) => r.run),
    [receipt.id],
  );
});

test("approval retries cannot replace a decision or restore withdrawn access", (t) => {
  const db = open();
  t.after(() => db.close());
  const decide = (key) => approve(db, owner, shop, version, source, key);
  for (const key of [undefined, "", "review", [randomUUID()]])
    assert.throws(() => decide(key), /Invalid approval/);
  const first = decide(randomUUID());
  const changed = {
    ...source,
    catalog: source.catalog.replace("12", "13"),
    feed: source.feed.replace("12", "13"),
  };
  for (const args of [
    [owner, shop, version, changed],
    [owner, shop, "ver_other", source],
    [8, 13, version, source],
  ])
    assert.throws(() => approve(db, ...args, first), /unavailable/);
  assert.equal(decide(first), first);
  const next = decide(randomUUID());
  assert.notEqual(next, first);
  assert.throws(() => decide(first), /unavailable/);
  assert.equal(decide(next), next);
  db.exec(
    "UPDATE shops SET owner=8 WHERE shop=12; UPDATE shops SET owner=7 WHERE shop=12;",
  );
  assert.throws(() => decide(next), /unavailable/);
  assert.equal(
    db.prepare("SELECT current FROM shops WHERE shop=12").get().current,
    null,
  );
  assert.equal(db.prepare("SELECT count(*) n FROM checks").get().n, 2);
});

test("stop before a launch on an unverifiable deployment or a withdrawn approval", async (t) => {
  const db = open();
  t.after(() => db.close());
  const revision = approve(db, owner, shop, version, source, randomUUID());
  let posts = 0;
  const check = (list) =>
    submit(
      db,
      {
        jobs: { list },
        runs: {
          create: async () => {
            posts++;
            return receipt;
          },
        },
      },
      owner,
      revision,
      source,
    );
  for (const change of [
    (job) => job.versions.pop(),
    (job) => (job.activeVersionId = "ver_changed"),
    (job) => (job.versions[0].active = false),
    (job) => (job.versions[0].digest = "changed"),
    (job) => job.versions[0].inputSchema.required.pop(),
    (job) => job.versions[0].timeoutSeconds++,
    (job) => job.versions[0].maxAttempts++,
  ]) {
    const snapshot = listing();
    change(snapshot.items[0]);
    await assert.rejects(
      check(() => snapshot),
      /active job version/,
    );
  }
  await assert.rejects(
    check(() => {
      throw Error("Offline");
    }),
    /Offline/,
  );
  assert.equal(
    await check(() => {
      db.exec("UPDATE shops SET owner=8 WHERE shop=12");
      return listing();
    }),
    false,
  );
  assert.equal(posts, 0);
});

function client(record) {
  return {
    jobs: { list: listing },
    runs: {
      create: async () => receipt,
      get: async () => record.run,
      evidence: async () => record.proof,
    },
    artifacts: { downloadVerified: async () => record.bytes },
  };
}

test("owner and approved input are checked before submitting, even for identical CSVs", async (t) => {
  const db = open();
  t.after(() => db.close());
  assert.throws(
    () => approve(db, 8, shop, version, source, randomUUID()),
    /unavailable/,
  );
  assert.throws(
    () =>
      approve(
        db,
        owner,
        shop,
        version,
        {
          ...source,
          feed: "sku,price\nB,19.95\nB,19.95\n",
        },
        randomUUID(),
      ),
    /review/,
  );
  const rev = approve(db, owner, shop, version, source, randomUUID());
  const changed = {
    ...source,
    catalog: source.catalog.replace("12", "13"),
    feed: source.feed.replace("12", "13"),
  };
  assert.equal(
    (await complete(JSON.parse(preparePriceJob(changed).inputJson))).run
      .artifacts[0].digest,
    hash("sha256", csv),
  );
  assert.equal(await submit(db, {}, 8, rev, source), false);
  assert.equal(await submit(db, {}, owner, rev + "x", source), false);
  await assert.rejects(submit(db, {}, owner, rev, changed), /Input changed/);
  for (const other of [
    { id: "bad/id" },
    { job: "other" },
    { versionId: "ver_replaced" },
  ]) {
    const jobs = {
      jobs: { list: listing },
      runs: { create: async () => ({ ...receipt, ...other }) },
    };
    await assert.rejects(
      submit(db, jobs, owner, rev, source),
      /active version/,
    );
  }
  assert.equal(db.prepare("SELECT run FROM checks").get().run, null);
  const jobs = {
    jobs: { list: listing },
    runs: {
      create: async () => {
        approve(db, owner, shop, version, changed, randomUUID());
        return receipt;
      },
    },
  };
  assert.equal(await submit(db, jobs, owner, rev, source), false);
  assert.equal(
    db.prepare("SELECT count(*) n FROM checks WHERE run IS NOT NULL").get().n,
    0,
  );
});

test("a valid run still needs the reviewed version, result, receipt, evidence and bytes", async (t) => {
  const db = open();
  t.after(() => db.close());
  const rev = approve(db, owner, shop, version, source, randomUUID());
  const good = await complete(input);
  assert.equal(await submit(db, client(good), owner, rev, source), true);
  for (const change of [
    ({ run }) => (run.id = "run_other"),
    ({ run }) => (run.versionId = "ver_other"),
    ({ run }) => (run.job = "inventory"),
    ({ run }) => run.output.compared++,
    ({ run }) => (run.output.changed = 0),
    ({ run }) => (run.output.currency = "CAD"),
    ({ run }) => (run.output.receipt = "exp_other"),
    ({ run }) => (run.output.artifactId = "art_1"),
    ({ run }) => run.artifacts.push(run.artifacts[0]),
    ({ run }) => (run.artifacts[0].name = "other.csv"),
    ({ run }) => (run.artifacts[0].contentType = "text/plain"),
    ({ run }) => run.artifacts[0].size++,
    ({ run }) =>
      (run.artifacts[0].digest = hash("sha256", csv.replace("1995", "1996"))),
    ({ proof }) => (proof.runId = "run_other"),
    ({ proof }) => (proof.trace.runId = "run_other"),
    ({ proof }) => proof.trace.events.shift(),
    ({ proof }) => (proof.verification.evidence[1] = "evt_other"),
    ({ proof }) => (proof.trace.events[1].id = "evt_1"),
    ({ proof }) => (proof.verification.missing = ""),
    ({ run }) => (run.attempts[1].id = run.attempts[0].id),
    ({ proof }) => (proof.trace.events[1].type = "committed"),
    ({ proof }) => (proof.trace.events[1].recordId = "exp_other"),
    ({ proof }) => (proof.trace.events[0].attemptId = "attempt_2"),
    ({ proof }) => (proof.trace.coverage = "partial"),
    ({ proof }) => (proof.trace.attempts[1].exitCode = 42),
    ({ proof }) => (proof.verification.verdict = "unknown"),
    ({ proof }) => (proof.verification.effect = "application.effect"),
    ({ proof }) => (proof.verification.missing = ["commit_evidence"]),
    ({ proof }) => (proof.artifacts[0].id = "art_1"),
    ({ bytes }) => (bytes[0] ^= 1),
  ]) {
    const bad = structuredClone(good);
    change(bad);
    await assert.rejects(
      accept(db, client(bad), owner, rev),
      /Unexpected|approval|confirm/,
      String(change),
    );
    assert.equal(report(db, owner, rev), null);
  }
  for (const status of ["running", "failed", "cancelled", "timed_out"])
    assert.equal(
      await accept(db, client({ run: { ...good.run, status } }), owner, rev),
      false,
    );
  assert.equal(await accept(db, client(good), owner, rev), true);
  db.exec("UPDATE checks SET csv=zeroblob(bytes)");
  assert.throws(() => report(db, owner, rev), /Stored report/);
});

test("recheck the shop and revision at write, including identical replacement prices", async (t) => {
  for (const replace of [
    (db) => approve(db, owner, shop, version, source, randomUUID()),
    (db) => db.exec("UPDATE shops SET owner=8 WHERE shop=12"),
    (db) => db.exec("UPDATE shops SET current=NULL WHERE shop=12"),
  ]) {
    const db = open();
    t.after(() => db.close());
    const rev = approve(db, owner, shop, version, source, randomUUID());
    const record = await complete(input, false);
    const jobs = client(record);
    await submit(db, jobs, owner, rev, source);
    jobs.artifacts.downloadVerified = async () => {
      replace(db);
      return record.bytes;
    };
    assert.equal(await accept(db, jobs, owner, rev), false);
    assert.equal(
      db.prepare("SELECT count(*) n FROM checks WHERE csv IS NOT NULL").get().n,
      0,
    );
  }
});

test("independent database handles race to save one header-only comparison", async (t) => {
  const temp = mkdtempSync(join(tmpdir(), "example-prices-"));
  const path = join(temp, "shops.sqlite");
  const a = open(path),
    b = open(path);
  t.after(() => {
    a.close();
    b.close();
    rmSync(temp, { recursive: true, force: true });
  });
  const same = { ...source, feed: source.feed.replace("19.95", "18.95") };
  const rev = approve(a, owner, shop, version, same, randomUUID());
  const jobs = client(
    await complete(JSON.parse(preparePriceJob(same).inputJson), false),
  );
  await submit(a, jobs, owner, rev, same);
  const results = await Promise.all(
    [a, b].map((db) => accept(db, jobs, owner, rev)),
  );
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(
    Buffer.from(report(b, owner, rev)).toString(),
    "sku,expected_cents,actual_cents\n",
  );
});
