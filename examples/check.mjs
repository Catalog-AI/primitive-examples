// Node 24. Run in this folder or from the root. The child processes exercise
// local SQLite only. This test never invokes a shell or a hosted job.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { deepStrictEqual } from 'node:assert'
const script = fileURLToPath(new URL('./worker-crash.mjs', import.meta.url))
const sha256 = '0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e'
for (const duplicate of [false, true]) {
  const argv = [script, ...(duplicate ? ['--duplicate'] : [])]
  const result = JSON.parse(execFileSync(process.execPath, argv, {
    encoding: 'utf8', timeout: 30000, env: {}
  }))
  deepStrictEqual(result, {exits: [42, 0], writes: duplicate ? 2 : 1, rows: 100000, sha256})
  console.log(duplicate ? 'Changed key' : 'Stable key', result)
}
