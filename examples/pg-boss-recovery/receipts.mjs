import { identify } from "./operation.mjs";

export const schema = `
  CREATE TABLE label_receipts (
    key text PRIMARY KEY, digest text NOT NULL,
    generation integer NOT NULL DEFAULT 1, lease_until timestamptz, label uuid,
    CHECK ((label IS NULL) = (lease_until IS NOT NULL))
  )
`;

// Each query commits independently. Never keep a transaction open over HTTP.
export async function reserve(pool, input) {
  const { key, digest } = identify(input);
  const { rows } = await pool.query(`
    INSERT INTO label_receipts(key, digest, lease_until)
    VALUES ($1, $2, clock_timestamp() + interval '5 seconds')
    ON CONFLICT(key) DO UPDATE SET generation = label_receipts.generation + 1,
      lease_until = clock_timestamp() + interval '5 seconds'
    WHERE label_receipts.digest = EXCLUDED.digest AND label_receipts.label IS NULL
      AND label_receipts.lease_until <= clock_timestamp()
    RETURNING *
  `, [key, digest]);
  if (rows.length) return rows[0];

  const { rows: [current] } = await pool.query("SELECT * FROM label_receipts WHERE key = $1", [key]);
  if (current.digest !== digest) throw new Error("operation input changed");
  if (current.label) return current;
  throw new Error("lease busy");
}

export async function confirm(pool, claim, receipt) {
  if (receipt.key !== claim.key || receipt.digest !== claim.digest || !receipt.label) {
    throw new Error("receipt does not match operation");
  }
  const { rowCount } = await pool.query(`
    UPDATE label_receipts SET label = $4, lease_until = NULL
    WHERE key = $1 AND digest = $2 AND generation = $3
      AND label IS NULL AND lease_until > clock_timestamp()
  `, [claim.key, claim.digest, claim.generation, receipt.label]);
  if (rowCount !== 1) throw new Error("stale lease");
}

export async function resolveLabel(pool, input, claim, signal) {
  const { key, digest } = identify(input);
  if (key !== claim.key || digest !== claim.digest) throw new Error("operation input changed");
  if (claim.label) return { label: claim.label, source: "local" };

  const timeout = AbortSignal.timeout(3000);
  const options = {
    headers: { "idempotency-key": key, "content-type": "application/json" },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  };
  const url = "http://carrier:8080/labels";
  // A previous attempt may have committed remotely. Only an authoritative
  // miss permits a resubmission, always with the same provider key.
  let response = claim.generation > 1 ? await fetch(url, options) : null;
  let source = "lookup";
  if (!response || response.status === 404) {
    await response?.body?.cancel();
    response = await fetch(url, { ...options, method: "POST", body: JSON.stringify(input) });
    source = "submission";
  }
  if (!response.ok) throw new Error(`carrier returned ${response.status}`);
  const receipt = await response.json();
  await confirm(pool, claim, receipt);
  return { label: receipt.label, source };
}
