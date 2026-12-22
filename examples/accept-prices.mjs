// Server-side example for one fixed Jobs project. Derive owner from the
// session. The browser never chooses a run, file, price digest or version.
import { hash } from "node:crypto";
import { preparePriceJob, pricesCsv } from "../jobs/lib/price-audit.ts";
import { checkVersion, spec } from "./price-version.mjs";

const job = spec.name;
const digest = (value) => hash("sha256", value);
const id = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const account = (n) => Number.isSafeInteger(n) && n > 0;

export function isApprovalId(value) {
  return (
    id(value) &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      value,
    )
  );
}

export function setup(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS shops (
      shop INTEGER PRIMARY KEY, owner INTEGER NOT NULL, current TEXT
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS withdraw_on_transfer AFTER UPDATE OF owner ON shops
      WHEN NEW.owner <> OLD.owner BEGIN
        UPDATE shops SET current = NULL WHERE shop = NEW.shop;
      END;
    CREATE TABLE IF NOT EXISTS checks (
      revision TEXT PRIMARY KEY, shop INTEGER NOT NULL, owner INTEGER NOT NULL,
      version TEXT NOT NULL, input_sha TEXT NOT NULL, csv_sha TEXT NOT NULL,
      bytes INTEGER NOT NULL, currency TEXT NOT NULL,
      compared INTEGER NOT NULL, changed INTEGER NOT NULL,
      run TEXT UNIQUE, artifact TEXT UNIQUE, receipt TEXT UNIQUE, csv BLOB,
      CHECK ((csv IS NULL AND artifact IS NULL AND receipt IS NULL) OR
             (run IS NOT NULL AND csv IS NOT NULL AND artifact IS NOT NULL
              AND receipt IS NOT NULL AND length(csv) = bytes))
    ) STRICT;
  `);
}

// The app saves a randomUUID() with the review before accepting a decision.
// A retry must carry that same ID, including after a lost approval reply.
export function approve(db, owner, shop, version, source, revision) {
  if (
    !account(owner) ||
    !account(shop) ||
    !id(version) ||
    !isApprovalId(revision)
  )
    throw Error("Invalid approval.");
  const { inputJson, summary, changes } = preparePriceJob(source);
  if (!inputJson) throw Error("Resolve review items and check the input size.");
  const csv = pricesCsv(changes);
  const inputSha = digest(inputJson);
  const csvSha = digest(csv);
  db.exec("BEGIN IMMEDIATE");
  try {
    if (db.prepare("SELECT 1 FROM checks WHERE revision=?").get(revision)) {
      const same = db
        .prepare(
          `SELECT 1 FROM checks WHERE ${active} AND shop=? AND version=?
          AND input_sha=? AND csv_sha=?`,
        )
        .get(revision, owner, shop, version, inputSha, csvSha);
      if (!same) throw Error("Approval unavailable.");
      db.exec("COMMIT");
      return revision;
    }
    const row = db
      .prepare("UPDATE shops SET current=? WHERE shop=? AND owner=?")
      .run(revision, shop, owner);
    if (row.changes !== 1) throw Error("Shop unavailable.");
    db.prepare(
      `INSERT INTO checks
      (revision, shop, owner, version, input_sha, csv_sha, bytes, currency, compared, changed)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      revision,
      shop,
      owner,
      version,
      inputSha,
      csvSha,
      Buffer.byteLength(csv),
      summary.currency,
      summary.compared,
      summary.changed,
    );
    db.exec("COMMIT");
    return revision;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

const active = `revision=? AND owner=? AND EXISTS (
  SELECT 1 FROM shops s WHERE s.shop=checks.shop
    AND s.owner=checks.owner AND s.current=checks.revision)`;

function current(db, owner, revision, download = false) {
  if (!account(owner) || !id(revision)) return;
  const fields = download
    ? "csv, csv_sha"
    : "revision, owner, version, run, input_sha, csv_sha, bytes, currency, compared, changed, csv IS NOT NULL AS saved";
  return db
    .prepare("SELECT " + fields + " FROM checks WHERE " + active)
    .get(revision, owner);
}

// This is the only operation that can launch a billable job. Retain the
// revision across network errors, restarts and duplicate submit requests.
export async function submit(db, jobs, owner, revision, source) {
  const row = current(db, owner, revision);
  if (!row) return false;
  const { inputJson } = preparePriceJob(source);
  if (!inputJson || digest(inputJson) !== row.input_sha)
    throw Error("Input changed since approval.");
  if (row.run) return true;
  await checkVersion(jobs, row.version);
  const fresh = current(db, owner, revision);
  if (!fresh) return false;
  if (fresh.run) return true;
  const run = await jobs.runs.create(job, {
    input: JSON.parse(inputJson),
    idempotencyKey: "prices/" + revision,
  });
  if (!id(run.id) || run.job !== job || run.versionId !== row.version)
    throw Error("Check the run and active version before proceeding.");
  return (
    db
      .prepare(
        `UPDATE checks SET run=? WHERE ${active}
    AND (run IS NULL OR run=?)`,
      )
      .run(run.id, revision, owner, run.id).changes === 1
  );
}

// A retry may reuse the original export receipt while returning a file from
// a different attempt. Require an unbroken link to the final successful one.
function confirmed(row, run, proof, file) {
  const { trace, verification: v } = proof;
  const effect = "artifact.export_committed";
  const complete = (record) =>
    record?.effect === effect &&
    record.coverage === "complete" &&
    Array.isArray(record.missing) &&
    record.missing.length === 0;
  const attempts = run.attempts;
  const events = trace?.events;
  return (
    proof.runId === row.run &&
    proof.status === "succeeded" &&
    complete(v) &&
    v.verdict === "one_confirmed" &&
    v.observedCount === 1 &&
    trace?.schemaVersion === 1 &&
    trace.runId === row.run &&
    complete(trace) &&
    Array.isArray(attempts) &&
    [1, 2].includes(attempts.length) &&
    new Set(attempts.map((a) => a.id)).size === attempts.length &&
    attempts.at(-1).exitCode === 0 &&
    proof.attemptCount === attempts.length &&
    [proof.attempts, trace.attempts].every(
      (list) =>
        Array.isArray(list) &&
        list.length === attempts.length &&
        list.every(
          (a, i) =>
            id(a.id) &&
            a.id === attempts[i].id &&
            a.exitCode === attempts[i].exitCode,
        ),
    ) &&
    Array.isArray(events) &&
    events.length > 0 &&
    events.length <= attempts.length &&
    new Set(events.map((e) => e.id)).size === events.length &&
    Array.isArray(v.evidence) &&
    v.evidence.length === events.length &&
    events.every(
      (e, i) =>
        id(e.id) &&
        v.evidence.includes(e.id) &&
        e.type === (i === 0 ? "committed" : "suppressed") &&
        e.recordId === run.output.receipt &&
        e.attemptId === attempts.at(i - events.length).id,
    ) &&
    Array.isArray(proof.artifacts) &&
    proof.artifacts.length === 1 &&
    proof.artifacts[0].id === file.id &&
    proof.artifacts[0].size === file.size &&
    proof.artifacts[0].digest === file.digest
  );
}

// Share reads only within one open database and one authorized review.
// Across processes the conditional UPDATE below still decides the winner.
const inflight = new WeakMap();
export async function accept(db, jobs, owner, revision) {
  const row = current(db, owner, revision);
  if (!row?.run || row.saved) return false;
  if (!inflight.has(db)) inflight.set(db, new Map());
  const pending = inflight.get(db);
  if (pending.has(revision)) {
    await pending.get(revision);
    return false;
  }
  const task = save(db, jobs, row);
  pending.set(revision, task);
  try {
    return await task;
  } finally {
    pending.delete(revision);
  }
}

// Only call with an authorized row loaded by the server. Batch processing
// uses the same proof for each part before joining the files.
export async function verifiedPriceFile(jobs, row) {
  const run = await jobs.runs.get(row.run);
  if (run.id !== row.run || run.versionId !== row.version || run.job !== job)
    throw Error("Unexpected run.");
  if (run.status !== "succeeded") return { status: run.status };
  const file = run.artifacts?.[0];
  const out = run.output;
  if (
    out?.currency !== row.currency ||
    out.compared !== row.compared ||
    out.changed !== row.changed ||
    !id(out.receipt) ||
    !id(out.artifactId) ||
    !Array.isArray(run.artifacts) ||
    run.artifacts.length !== 1 ||
    file.id !== out.artifactId ||
    file.name !== "feed-audit.csv" ||
    file.contentType !== "text/csv" ||
    file.digest !== row.csv_sha ||
    file.size !== row.bytes
  )
    throw Error("Report differs from approval.");
  const proof = await jobs.runs.evidence(row.run);
  if (!confirmed(row, run, proof, file))
    throw Error("Cannot confirm this export.");
  const bytes = await jobs.artifacts.downloadVerified(file);
  if (bytes.byteLength !== row.bytes || digest(bytes) !== row.csv_sha)
    throw Error("Downloaded bytes differ from approval.");
  return {
    status: "succeeded",
    bytes,
    artifact: file.id,
    receipt: out.receipt,
  };
}

async function save(db, jobs, row) {
  const { owner, revision } = row;
  const file = await verifiedPriceFile(jobs, row);
  if (file.status !== "succeeded") return false;
  return (
    db
      .prepare(
        `UPDATE checks SET csv=?, artifact=?, receipt=?
    WHERE ${active} AND run=? AND csv IS NULL`,
      )
      .run(file.bytes, file.artifact, file.receipt, revision, owner, row.run)
      .changes === 1
  );
}

export function report(db, owner, revision) {
  const row = current(db, owner, revision, true);
  if (!row?.csv) return null;
  if (digest(row.csv) !== row.csv_sha) throw Error("Stored report changed.");
  return row.csv;
}
