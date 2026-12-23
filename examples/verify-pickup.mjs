// Node 24.20+. Acceptance check for a first background worker: is an accepted
// request still there, and finished, if the customer never comes back?
// To use it, keep this file next to verify-pickup.test.mjs and edit the test adapter.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

/**
 * Four functions over your own empty, disposable fixture. Never point them at a
 * real service: the check submits work and repeats it. Submit the same synthetic
 * input every time, and let errors throw.
 *
 * @typedef {object} PickupAdapter
 * @property {(id: string) => Promise<string>} submit
 *   Submit under this ID in a new process, wait for that process to exit, then
 *   return the ID it acknowledged. Do not start a worker or retry.
 * @property {() => Promise<string | null>} pickUp
 *   Run one worker pass in a new process and wait for it to exit. Return the ID
 *   the worker found, or null if it found nothing. It gets no ID from the check,
 *   so do not remember one from submit and pass it on.
 * @property {(id: string) => Promise<{ id: string, digest: string }>} read
 *   Read the finished result without creating or repairing anything. Compute the
 *   digest from the saved output.
 * @property {() => Promise<{ pending: number, results: number }>} counts
 *   Count all unfinished requests and all saved results in the fixture.
 */

/**
 * Rejects at the first broken step. The order matters: resending before the
 * first read could recreate a lost request and hide the loss.
 * @param {PickupAdapter} adapter
 * @param {string} expectedDigest Digest of the correct output for your input
 * @returns {Promise<{ id: string, digest: string }>}
 */
export async function verifyPickup(adapter, expectedDigest) {
  assert.ok(typeof expectedDigest === "string" && expectedDigest.length > 0, "Pass the digest of the output you expect.");
  const id = `pickup-${randomUUID()}`;

  async function expectCounts(expected, problem) {
    const { pending, results } = await adapter.counts();
    assert.deepEqual({ pending, results }, expected, `${problem} Found ${pending} pending, ${results} finished.`);
  }
  async function expectResult(when) {
    const saved = await adapter.read(id);
    assert.equal(saved?.id, id, `${when}: the saved result has the wrong ID.`);
    assert.equal(saved.digest, expectedDigest, `${when}: the saved output is wrong.`);
  }

  await expectCounts({ pending: 0, results: 0 }, "Start with an empty fixture.");

  // Submit once. No worker is running, so exactly one request must be waiting.
  assert.equal(await adapter.submit(id), id, "submit acknowledged a different ID.");
  await expectCounts({ pending: 1, results: 0 }, `Expected one waiting request after accepting ${id}.`);

  // The worker has to find the request by itself. Read it before resending.
  assert.equal(await adapter.pickUp(), id, "A new worker did not find the accepted request.");
  await expectResult("After pickup");
  await expectCounts({ pending: 0, results: 1 }, "One request should leave one result.");

  // Only now is a repeat safe to send. It must change nothing.
  assert.equal(await adapter.submit(id), id, "The repeat acknowledged a different ID.");
  await expectCounts({ pending: 0, results: 1 }, "Repeating the ID changed the saved work.");
  assert.equal(await adapter.pickUp(), null, "Repeating the ID gave the worker something to do.");
  await expectResult("After the repeat");
  await expectCounts({ pending: 0, results: 1 }, "The idle pickup changed the saved work.");

  return { id, digest: expectedDigest };
}
