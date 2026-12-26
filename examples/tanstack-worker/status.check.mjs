import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { novemberStatus } from './status.server.ts'

function openDemo(t) {
  const original = process.cwd()
  const flag = process.env.LOCAL_EXPORT_DEMO
  const root = mkdtempSync(join(tmpdir(), 'worker-page-'))
  const dir = join(root, 'first-export')
  const file = join(dir, 'first-export.sqlite')
  const worker = (...args) => execFileSync(process.execPath, [
    join(import.meta.dirname, 'worker.mjs'), ...args,
  ], { cwd: dir, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 })
  const output = join(dir, 'november.csv')
  const save = () => execFileSync(process.execPath, [
    join(import.meta.dirname, 'save-csv.mjs'), 'november', '2026-11', 'november.csv',
  ], { cwd: dir, encoding: 'utf8', stdio: 'pipe' })
  const change = (sql) => {
    const db = new DatabaseSync(file)
    try {
      db.exec(sql)
    } finally {
      db.close()
    }
  }

  t.after(() => {
    if (flag === undefined) delete process.env.LOCAL_EXPORT_DEMO
    else process.env.LOCAL_EXPORT_DEMO = flag
    process.chdir(original)
    rmSync(root, { recursive: true, force: true })
  })
  mkdirSync(dir)
  process.chdir(root)
  process.env.LOCAL_EXPORT_DEMO = '1'
  return { file, worker, change, save, output }
}

test('the read-only view recognizes only the November sample', (t) => {
  const { file, worker, change, save, output } = openDemo(t)
  assert.equal(novemberStatus(), 'empty')
  assert.ok(!existsSync(file))
  worker('request', 'other', '2026-10')
  assert.equal(novemberStatus(), 'empty')
  worker('request', 'november', '2026-11')
  assert.equal(novemberStatus(), 'pending')
  assert.throws(save, /pending/)
  assert.ok(!existsSync(output))
  worker('work', 'november')
  const before = readFileSync(file)
  assert.equal(novemberStatus(), 'ready')
  assert.deepEqual(readFileSync(file), before)
  const receipt = JSON.parse(save())
  assert.equal(receipt.status, 'saved')
  assert.equal(receipt.bytes, 2_377_880)
  assert.equal(readFileSync(output, 'utf8'), worker('csv', 'november'))
  writeFileSync(output, 'keep')
  assert.throws(save, /already exists/)
  assert.equal(readFileSync(output, 'utf8'), 'keep')
  assert.deepEqual(readFileSync(file), before)
  delete process.env.LOCAL_EXPORT_DEMO
  assert.equal(novemberStatus(), 'off')
  process.env.LOCAL_EXPORT_DEMO = '1'
  change("UPDATE exports SET sha256 = 'changed' WHERE id = 'november'")
  assert.equal(novemberStatus(), 'unknown')
  // A CSV without its receipt is a partial result, not a pending request.
  change("UPDATE exports SET rows = NULL, bytes = NULL, sha256 = NULL WHERE id = 'november'")
  assert.equal(novemberStatus(), 'unknown')
})

test('a same-sized CSV change is not ready and earlier work stays pending', (t) => {
  const { file, worker, change, save, output } = openDemo(t)
  worker('request', 'other', '2026-10')
  worker('request', 'november', '2026-11')
  const receipt = worker('work', 'november')
  assert.equal(novemberStatus(), 'ready')

  const size = Buffer.byteLength(worker('csv', 'november'))
  change("UPDATE exports SET csv = 'X' || substr(csv, 2) WHERE id = 'november'")
  assert.equal(Buffer.byteLength(worker('csv', 'november')), size)
  assert.equal(worker('status', 'november'), receipt)

  const before = readFileSync(file)
  assert.equal(novemberStatus(), 'unknown')
  assert.deepEqual(readFileSync(file), before)
  assert.throws(save, /SHA-256/)
  assert.ok(!existsSync(output))
  assert.equal(JSON.parse(worker('status', 'other')).status, 'pending')
})
