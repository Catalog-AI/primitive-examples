import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { Queue } from 'bullmq'
import { digest, region } from './processor.mjs'

const password = process.env.REDIS_PASSWORD
assert.ok(password, 'REDIS_PASSWORD is required')
const connection = { host: '127.0.0.1', port: 6379, password }
const root = mkdtempSync('/tmp/rollout-')
const input = { id: 'two-regions', data: { version: 1, seed: 20 } }
const expected = [region(input, 0), region(input, 1)]

async function until(label, check) {
  const end = performance.now() + 12_000
  while (!(await check())) {
    assert.ok(performance.now() < end, 'timed out: ' + label)
    await sleep(20)
  }
}

async function exercise(mode, scenario) {
  const graceful = scenario === 'drain'
  const published = scenario === 'kill-published'
  const name = 'rollout-' + randomUUID()
  const queue = new Queue(name, { connection })
  const path = root + '/' + name + '.sqlite'
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout = 2000;
    CREATE TABLE trace (role TEXT, step TEXT);
    CREATE TABLE reports (operation TEXT PRIMARY KEY, output TEXT NOT NULL);
    CREATE TABLE release_gate (go INTEGER);
  `)
  const reports = () => db.prepare('SELECT * FROM reports').all()
  const events = step => db.prepare('SELECT role FROM trace WHERE step=? ORDER BY rowid')
    .all(step).map(row => row.role)
  const processes = []
  function start(role) {
    const child = fork(new URL('./consumer.mjs', import.meta.url),
      [name, mode, path, role, published ? 'published' : 'mid'],
      { env: { REDIS_PASSWORD: password }, timeout: 30_000, killSignal: 'SIGKILL' })
    const messages = []
    child.on('message', message => messages.push(message))
    const proc = { child, messages, exited: once(child, 'exit') }
    processes.push(proc)
    return proc
  }

  try {
    const job = await queue.add('allocate', input.data, { jobId: input.id, attempts: 1 })
    const first = start('first')
    await until('in-flight gate', () => events('held').length)
    assert.equal(await job.getState(), 'active')
    assert.deepEqual(events('region-1'), ['first'])
    assert.equal(reports().length, published ? 1 : 0)

    first.child.kill(graceful ? 'SIGTERM' : 'SIGKILL')
    if (graceful) await until('drain', () => first.messages.includes('draining'))
    else assert.deepEqual(await first.exited, [null, 'SIGKILL'])

    const next = start('replacement')
    await until('replacement', () => next.messages.includes('ready'))
    if (graceful) {
      // Prove the closing worker still renews the lease while both are alive.
      const seen = first.messages.length
      await until('renewal', () => first.messages.slice(seen).includes('renewed'))
      assert.equal(await job.getState(), 'active')
      db.exec('INSERT INTO release_gate VALUES (1)')
      assert.deepEqual(await first.exited, [0, null])
    }
    await until('completion', async () => (await job.getState()) === 'completed')
    next.child.kill('SIGTERM')
    assert.deepEqual(await next.exited, [0, null])

    const final = await queue.getJob(job.id)
    const { attemptsStarted, attemptsMade, stalledCounter, returnvalue } = final
    const handlers = events('entered')
    const computes = events('compute')
    const both = ['first', 'replacement']
    assert.deepEqual(handlers, graceful ? ['first'] : both)
    assert.deepEqual(computes, graceful || published ? ['first'] : both)
    assert.deepEqual(events('region-1'), computes)
    assert.deepEqual(events('region-2'), [graceful || published ? 'first' : 'replacement'])
    assert.deepEqual(events('reused'), published ? ['replacement'] : [])
    assert.equal(attemptsStarted, handlers.length)
    assert.equal(attemptsMade, 1)
    assert.equal(stalledCounter, graceful ? 0 : 1)
    assert.equal(reports().length, 1)
    assert.deepEqual(JSON.parse(reports()[0].output), expected)
    assert.deepEqual(returnvalue, { digest: digest(expected), reused: published })
    console.log(JSON.stringify({
      mode, scenario, attemptsStarted, attemptsMade, stalledCounter,
      handlers, computes, regionCalls: computes.length + 1, reused: returnvalue.reused,
      reports: reports().length, outputMatches: true,
    }))
  } finally {
    for (const { child } of processes) {
      if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
    }
    await Promise.all(processes.map(proc => proc.exited))
    db.close()
    await queue.close()
  }
}

for (const mode of ['sandbox', 'piscina']) {
  for (const scenario of ['drain', 'kill-mid', 'kill-published']) {
    await exercise(mode, scenario)
  }
}
