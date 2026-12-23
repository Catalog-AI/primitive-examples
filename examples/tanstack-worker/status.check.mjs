import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { novemberStatus } from './status.server.ts'

test('the read-only view recognizes only the November sample', (t) => {
  const original = process.cwd()
  const flag = process.env.LOCAL_EXPORT_DEMO
  const root = mkdtempSync(join(tmpdir(), 'worker-page-'))
  const dir = join(root, 'first-export')
  const file = join(dir, 'first-export.sqlite')
  const worker = (...args) => execFileSync(process.execPath, [
    join(import.meta.dirname, 'worker.mjs'), ...args,
  ], { cwd: dir })

  t.after(() => {
    if (flag === undefined) delete process.env.LOCAL_EXPORT_DEMO
    else process.env.LOCAL_EXPORT_DEMO = flag
    process.chdir(original)
    rmSync(root, { recursive: true, force: true })
  })
  mkdirSync(dir)
  process.chdir(root)
  process.env.LOCAL_EXPORT_DEMO = '1'
  assert.equal(novemberStatus(), 'empty')
  assert.ok(!existsSync(file))
  worker('request', 'other', '2026-10')
  assert.equal(novemberStatus(), 'empty')
  worker('request', 'november', '2026-11')
  assert.equal(novemberStatus(), 'pending')
  worker('work', 'november')
  const before = readFileSync(file)
  assert.equal(novemberStatus(), 'ready')
  assert.deepEqual(readFileSync(file), before)
  delete process.env.LOCAL_EXPORT_DEMO
  assert.equal(novemberStatus(), 'off')
  process.env.LOCAL_EXPORT_DEMO = '1'
  const db = new DatabaseSync(file)
  try {
    db.exec("UPDATE exports SET sha256 = 'changed' WHERE id = 'november'")
  } finally {
    db.close()
  }
  assert.equal(novemberStatus(), 'unknown')
})
