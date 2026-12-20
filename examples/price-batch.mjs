// One explicit action per part. No scheduler, project key, HTTP server or
// network client here. Pass the authenticated owner's server-side Jobs client.
import { hash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { preparePriceParts, pricesCsv } from "../jobs/lib/price-audit.ts";
import { preparedReport } from "../jobs/prepared-prices.mjs";
import { setup, verifiedPriceFile } from "./accept-prices.mjs";

const digest = (value) => hash("sha256", value);
const read = (ext) =>
  readFileSync(new URL("../jobs/prepared-prices." + ext, import.meta.url));
const spec = JSON.parse(read("json"));
const moduleDigest = digest(read("mjs"));
const header = Buffer.from(pricesCsv([]));
const valid = (n) => Number.isSafeInteger(n) && n > 0;
const id = (v) => typeof v === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(v);

function join(parts) {
  const buffers = [header];
  for (const csv of parts) {
    const bytes = Buffer.from(csv);
    if (!bytes.subarray(0, header.length).equals(header))
      throw Error("Missing price report header.");
    buffers.push(bytes.subarray(header.length));
  }
  return Buffer.concat(buffers);
}

// Keep exact projected inputs in memory on the server. Rebuild this plan
// from the approved snapshot after a restart. Only summary is public.
export function planPrices(source) {
  const { summary, changes, parts } = preparePriceParts(source);
  const whole = pricesCsv(changes);
  const reports = parts.map((input) => preparedReport(JSON.parse(input)));
  if (
    !join(reports.map((r) => r.csv)).equals(Buffer.from(whole)) ||
    reports.reduce((n, r) => n + r.compared, 0) !== summary.compared
  )
    throw Error("The parts did not reproduce the original comparison.");
  const manifest = parts.map((text, i) => {
    const { csv, compared, changed } = reports[i];
    return {
      inputSha256: digest(text),
      inputBytes: Buffer.byteLength(text),
      compared,
      changed,
      csv_sha: digest(csv),
      bytes: Buffer.byteLength(csv),
    };
  });
  const approval = digest(JSON.stringify([moduleDigest, spec, manifest]));
  const review = Object.freeze({
    approval,
    currency: summary.currency,
    compared: summary.compared,
    changed: summary.changed,
    runs: parts.length,
    bytes: Buffer.byteLength(whole),
    reportSha256: digest(whole),
    largestInputBytes: Math.max(...manifest.map((m) => m.inputBytes)),
    timeoutSeconds: spec.timeoutSeconds,
    maxAttempts: spec.maxAttempts,
  });
  return {
    review,
    approve(db, owner, shop, target) {
      return recordBatch(db, owner, shop, target, review, manifest);
    },
    async submitPart(db, jobs, owner, batch, part) {
      const row = lookup(db, owner, batch, part);
      if (!row) return false;
      if (
        row.approval !== approval ||
        row.input_sha !== manifest[part - 1].inputSha256
      )
        throw Error("Batch input changed.");
      if (row.run) return true;
      const me = await checkProject(jobs, row);
      if (!me.scopes.includes("run")) throw Error("Need run scope.");
      const { items } = await jobs.jobs.list();
      const active = items.find((item) => item.name === spec.name);
      const v = active?.versions.find((v) => v.id === row.version);
      if (
        !v?.active ||
        active.activeVersionId !== row.version ||
        v.digest !== moduleDigest ||
        v.timeoutSeconds !== spec.timeoutSeconds ||
        v.maxAttempts !== spec.maxAttempts ||
        !isDeepStrictEqual(v.inputSchema, spec.inputSchema)
      )
        throw Error("Check the active job version.");
      const quote = await jobs.estimate({
        timeoutSeconds: spec.timeoutSeconds,
        maxAttempts: spec.maxAttempts,
      });
      const hold = quote.maxCreditMicroUsd;
      if (
        !valid(quote.reservedSeconds) ||
        quote.reservedSeconds < spec.timeoutSeconds * spec.maxAttempts ||
        !Number.isSafeInteger(quote.microUsdPerSecond) ||
        quote.microUsdPerSecond < 0 ||
        (me.backend === "aws" && !quote.microUsdPerSecond) ||
        !Number.isSafeInteger(hold) ||
        hold < 0 ||
        hold !== quote.reservedSeconds * quote.microUsdPerSecond ||
        hold > Math.floor(row.maximum / review.runs)
      )
        throw Error("Credit estimate exceeds approval or is unknown.");
      const fresh = lookup(db, owner, batch, part);
      if (!fresh) return false;
      if (fresh.run) return true;
      const run = await jobs.runs.create(spec.name, {
        input: JSON.parse(parts[part - 1]),
        idempotencyKey: "price-batch/" + batch + "/" + part,
      });
      if (!id(run.id) || run.job !== spec.name || run.versionId !== row.version)
        throw Error("Unexpected receipt. Check Runs before proceeding.");
      return (
        db
          .prepare(
            `UPDATE price_parts SET run=? WHERE ${activePart}
        AND (run IS NULL OR run=?)`,
          )
          .run(run.id, batch, part, owner, run.id).changes === 1
      );
    },
  };
}

export function setupBatches(db) {
  setup(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS price_batches (
      batch TEXT PRIMARY KEY, shop INTEGER NOT NULL, owner INTEGER NOT NULL,
      workspace TEXT NOT NULL, project TEXT NOT NULL, environment TEXT NOT NULL,
      version TEXT NOT NULL, maximum INTEGER NOT NULL,
      approval TEXT NOT NULL, runs INTEGER NOT NULL, currency TEXT NOT NULL,
      report_sha TEXT NOT NULL, total_bytes INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS price_parts (
      batch TEXT NOT NULL REFERENCES price_batches(batch),
      part INTEGER NOT NULL, input_sha TEXT NOT NULL, csv_sha TEXT NOT NULL,
      bytes INTEGER NOT NULL, compared INTEGER NOT NULL, changed INTEGER NOT NULL,
      run TEXT UNIQUE, artifact TEXT UNIQUE, receipt TEXT UNIQUE, csv BLOB,
      PRIMARY KEY (batch,part),
      CHECK ((csv IS NULL AND artifact IS NULL AND receipt IS NULL) OR
             (run IS NOT NULL AND csv IS NOT NULL AND artifact IS NOT NULL
              AND receipt IS NOT NULL AND length(csv)=bytes))
    ) STRICT;
  `);
}

function recordBatch(db, owner, shop, target, review, manifest) {
  const {
    approvalId: batch,
    workspaceId,
    projectId,
    environment,
    versionId,
    maximumCreditMicroUsd,
  } = target;
  if (
    !valid(owner) ||
    !valid(shop) ||
    !id(batch) ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      batch,
    ) ||
    ![workspaceId, projectId, environment, versionId].every(id) ||
    !Number.isSafeInteger(maximumCreditMicroUsd) ||
    maximumCreditMicroUsd < 0 ||
    target.approval !== review.approval ||
    !review.runs
  )
    throw Error("Invalid batch approval.");
  db.exec("BEGIN IMMEDIATE");
  try {
    // A repeated approval can only recover the same current decision.
    if (db.prepare("SELECT 1 FROM price_batches WHERE batch=?").get(batch)) {
      const existing = db
        .prepare(
          `SELECT 1 FROM price_batches b ${current}
        WHERE b.batch=? AND b.shop=? AND b.owner=? AND b.approval=?
        AND b.workspace=? AND b.project=? AND b.environment=? AND b.version=? AND b.maximum=?`,
        )
        .get(
          batch,
          shop,
          owner,
          review.approval,
          workspaceId,
          projectId,
          environment,
          versionId,
          maximumCreditMicroUsd,
        );
      if (!existing) throw Error("Approval unavailable.");
      db.exec("COMMIT");
      return batch;
    }
    if (
      db
        .prepare("UPDATE shops SET current=? WHERE shop=? AND owner=?")
        .run(batch, shop, owner).changes !== 1
    )
      throw Error("Shop unavailable.");
    db.prepare(
      `INSERT INTO price_batches
      (batch,shop,owner,workspace,project,environment,version,maximum,
       approval,runs,currency,report_sha,total_bytes)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      batch,
      shop,
      owner,
      workspaceId,
      projectId,
      environment,
      versionId,
      maximumCreditMicroUsd,
      review.approval,
      review.runs,
      review.currency,
      review.reportSha256,
      review.bytes,
    );
    const save = db.prepare(`INSERT INTO price_parts
      (batch,part,input_sha,csv_sha,bytes,compared,changed) VALUES (?,?,?,?,?,?,?)`);
    manifest.forEach((m, i) =>
      save.run(
        batch,
        i + 1,
        m.inputSha256,
        m.csv_sha,
        m.bytes,
        m.compared,
        m.changed,
      ),
    );
    db.exec("COMMIT");
    return batch;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// Recheck the owner after I/O. A shop can change hands while waiting on a
// response. Only the first unfinished part can launch or store a new file.
const current = `JOIN shops s ON b.shop=s.shop AND b.owner=s.owner AND b.batch=s.current`;
const activePart = `batch=? AND part=? AND EXISTS (
  SELECT 1 FROM price_batches b ${current}
  WHERE b.batch=price_parts.batch AND b.owner=?) AND
  part-1=(SELECT count(*) FROM price_parts p
    WHERE p.batch=price_parts.batch AND p.part<price_parts.part AND p.csv IS NOT NULL)`;

function lookup(db, owner, batch, part) {
  if (!valid(owner) || !id(batch) || !valid(part)) return;
  return db
    .prepare(
      `SELECT price_parts.*, b.workspace,b.project,b.environment,b.currency,
      b.version,b.maximum,b.approval
    FROM price_parts JOIN price_batches b USING(batch)
    WHERE ${activePart}`,
    )
    .get(batch, part, owner);
}

async function checkProject(jobs, row) {
  const me = await jobs.me();
  if (
    me.projectId !== row.project ||
    me.workspaceId !== row.workspace ||
    me.environment !== row.environment ||
    !["aws", "local-docker"].includes(me.backend) ||
    !Array.isArray(me.scopes) ||
    !me.scopes.includes("read")
  )
    throw Error("Check the project and environment.");
  return me;
}

export function batchStatus(db, owner, batch) {
  if (!valid(owner) || !id(batch)) return null;
  const state = db
    .prepare(
      `SELECT b.runs,count(p.csv) AS saved,count(p.run) AS submitted
    FROM price_batches b ${current} JOIN price_parts p ON b.batch=p.batch
    WHERE b.batch=? AND b.owner=? GROUP BY b.batch`,
    )
    .get(batch, owner);
  if (!state) return null;
  const { runs, saved, submitted } = state;
  return {
    runs,
    saved,
    next: saved === runs ? null : saved + 1,
    waiting: submitted > saved,
  };
}

export async function collectPart(db, jobs, owner, batch, part) {
  const row = lookup(db, owner, batch, part);
  if (!row?.run || row.csv) return null;
  await checkProject(jobs, row);
  const file = await verifiedPriceFile(jobs, row);
  if (!lookup(db, owner, batch, part)) return null;
  if (file.status !== "succeeded") return file.status;
  const result = db
    .prepare(
      `UPDATE price_parts SET csv=?,artifact=?,receipt=?
    WHERE ${activePart} AND run=? AND csv IS NULL`,
    )
    .run(file.bytes, file.artifact, file.receipt, batch, part, owner, row.run);
  return result.changes === 1 ? "saved" : null;
}

export function priceBatchReport(db, owner, batch) {
  if (!valid(owner) || !id(batch)) return null;
  const rows = db
    .prepare(
      `SELECT b.runs,b.report_sha,b.total_bytes,p.part,p.csv,p.csv_sha
    FROM price_batches b ${current} JOIN price_parts p ON b.batch=p.batch
    WHERE b.batch=? AND b.owner=? ORDER BY p.part`,
    )
    .all(batch, owner);
  if (rows.length !== rows[0]?.runs || rows.some((r) => !r.csv)) return null;
  const csv = join(
    rows.map((r, i) => {
      if (r.part !== i + 1 || digest(r.csv) !== r.csv_sha)
        throw Error("Stored part changed.");
      return r.csv;
    }),
  );
  if (csv.length !== rows[0].total_bytes || digest(csv) !== rows[0].report_sha)
    throw Error("Combined report changed.");
  return csv;
}
