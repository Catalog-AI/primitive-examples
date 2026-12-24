import { mkdirSync, writeFileSync } from 'node:fs'

mkdirSync('reports', { mode: 0o700 })
for (const [day, desktop, mobile] of [
  [1, 'flaky', 'unexpected'],
  [2, 'expected', 'flaky'],
  [3, 'flaky', 'skipped'],
]) {
  const tests = [{ projectId: 'desktop', status: desktop }, { projectId: 'mobile', status: mobile }]
  const spec = { id: 'sample-checkout', file: 'cart.spec.ts', title: 'pay', tests }
  const stats = { startTime: '2026-01-0' + day + 'T00:00:00.000Z', expected: 0, unexpected: 0, skipped: 0, flaky: 0 }
  for (const test of tests) stats[test.status]++
  const suites = [{ title: spec.file, specs: [], suites: [{ title: 'cart', specs: [spec] }] }]
  writeFileSync('reports/' + day + '.json', JSON.stringify({ stats, suites, errors: [] }), { flag: 'wx' })
}
