import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { isMainThread } from 'node:worker_threads'
import { allocate } from './jobs/allocation.mjs'
import { syntheticPlan } from './sim/synthetic.mjs'

export const digest = x => createHash('sha256').update(JSON.stringify(x)).digest('hex')

export function region({ id, data }, index) {
  return allocate({
    v: 1,
    operationKey: 'qb-v1-' + digest([id, data.version, data.seed, index]).slice(0, 48),
    ...syntheticPlan({ seed: data.seed + index, skus: 500, weeks: 12, warehouses: 8, passes: 17_000 }),
  })
}

// Same entry point for a BullMQ sandbox Job and a Piscina { id, data } envelope.
export default async function processJob({ id, data }) {
  assert.equal(isMainThread, false)
  const { LEDGER, ROLE, STOP_AT } = process.env
  const db = new DatabaseSync(LEDGER)
  db.exec('PRAGMA busy_timeout = 2000; PRAGMA synchronous = FULL')
  const record = step => db.prepare('INSERT INTO trace VALUES (?, ?)').run(ROLE, step)
  async function gate(point) {
    if (ROLE !== 'first' || STOP_AT !== point) return
    record('held')
    const released = db.prepare('SELECT 1 FROM release_gate')
    const end = performance.now() + 15_000
    while (!released.get()) {
      assert.ok(performance.now() < end, 'gate timed out')
      await sleep(20)
    }
  }

  try {
    record('entered')
    const key = digest([id, data.version, data.seed])
    const saved = db.prepare('SELECT output FROM reports WHERE operation = ?').get(key)
    if (saved) {
      record('reused')
      return { digest: digest(JSON.parse(saved.output)), reused: true }
    }

    record('compute')
    const first = region({ id, data }, 0)
    record('region-1')
    await gate('mid')
    const output = [first, region({ id, data }, 1)]
    record('region-2')
    // The result and the receipt are one committed row. BullMQ still sees active.
    db.prepare('INSERT INTO reports VALUES (?, ?)').run(key, JSON.stringify(output))
    await gate('published')
    return { digest: digest(output), reused: false }
  } finally {
    db.close()
  }
}
