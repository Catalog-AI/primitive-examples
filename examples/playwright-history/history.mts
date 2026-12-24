import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

type Test = { projectId: string, status: 'expected' | 'unexpected' | 'skipped' | 'flaky' }
type Spec = { id: string, file: string, title: string, tests: Test[] }
type Suite = { title: string, specs: Spec[], suites?: Suite[] }
type Entry = { report: number, spec: string, testIndex: number, flaky: number, unexpected: number, runs: number }

const read = (n: number) => readFileSync(new URL('./reports/' + n + '.json', import.meta.url))
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error(reason)
}

function checkBatch(hashes: string[]) {
  check(Array.isArray(hashes) && hashes.length >= 2 && hashes.length <= 30, 'Expected 2 to 30 fingerprints.')
  check(hashes.every(h => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h)), 'Expected SHA-256 fingerprints.')
}

function checkedReport(n: number, hash: string) {
  const bytes = read(n)
  check(digest(bytes) === hash, 'Restore the original reports/' + n + '.json.')
  return bytes
}

// The CLI only reads and fingerprints files. The worker parses the reports.
if (import.meta.main && process.argv[2] === 'check') {
  const saved: string[] = JSON.parse(readFileSync('batch.json', 'utf8'))
  checkBatch(saved)
  for (const [i, hash] of saved.entries()) checkedReport(i + 1, hash)
  console.log('Original report bytes match batch.json.')
} else if (import.meta.main) {
  const count = Number(process.argv[2])
  check(Number.isInteger(count) && count >= 2 && count <= 30, 'Choose 2 to 30 reports.')
  const hashes = Array.from({ length: count }, (_, i) => digest(read(i + 1)))
  writeFileSync('batch.json', JSON.stringify(hashes), { flag: 'wx', mode: 0o600 })
}

export function history(hashes: string[]) {
  checkBatch(hashes)
  const starts = new Set<number>()
  const cases = new Map<string, Entry>()
  for (const [index, hash] of hashes.entries()) {
    const report = index + 1
    const bytes = checkedReport(report, hash)
    const { suites, stats, errors } = JSON.parse(bytes.toString('utf8'))
    const start = Date.parse(stats.startTime)
    check(errors.length === 0 && Number.isFinite(start), 'Use complete reports without global errors.')
    check(!starts.has(start), 'Use one report per distinct run.')
    starts.add(start)
    const seen = new Set<string>()
    const counts = { expected: 0, unexpected: 0, skipped: 0, flaky: 0 }

    function visit(suite: Suite, parents: string[]) {
      const path = [...parents, suite.title]
      for (const spec of suite.specs) {
        check(typeof spec.id === 'string' && /^[A-Za-z0-9_-]+$/.test(spec.id) &&
          typeof spec.file === 'string' && typeof spec.title === 'string', 'Unexpected Playwright spec.')
        // A project ID can be an empty string or a private path. Keep it out of the result.
        for (const [testIndex, { projectId: project, status }] of spec.tests.entries()) {
          check(typeof project === 'string' && typeof status === 'string' &&
            Object.hasOwn(counts, status), 'Unexpected Playwright project or outcome.')
          // Projects share a spec. Retries are already folded into test.status.
          const key = JSON.stringify([project, spec.file, path, spec.title])
          check(!seen.has(key), 'Use distinct test titles and repeatEach set to 1.')
          seen.add(key)
          counts[status]++
          if (status === 'skipped') continue
          const row = cases.get(key) ?? { report, spec: spec.id, testIndex, flaky: 0, unexpected: 0, runs: 0 }
          row.runs++
          if (status === 'unexpected') row.unexpected++
          if (status === 'flaky') {
            row.flaky++
            row.report = report
            row.spec = spec.id
            row.testIndex = testIndex
          }
          cases.set(key, row)
        }
      }
      for (const child of suite.suites ?? []) visit(child, path)
    }

    for (const suite of suites) visit(suite, [])
    for (const [key, count] of Object.entries(counts)) {
      check(stats[key] === count, 'Report totals disagree with the test outcomes.')
    }
  }
  const recurring = [...cases.values()].filter(row => row.flaky >= 2)
  recurring.sort((a, b) => b.flaky - a.flaky)
  return { reports: hashes.length, recurring: recurring.length, top: recurring.slice(0, 10) }
}
