// The same shape as TanStack CLI's add-on compile. Always read the shared worker.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const addOn = {
  id: 'first-export',
  name: 'SQLite CSV worker',
  version: '0.3.0',
  description: 'Pick up a local Node export after restart and check the saved file in TanStack Start.',
  license: 'MIT',
  type: 'add-on',
  phase: 'add-on',
  category: 'tooling',
  readme: [
    '## Local export worker',
    '',
    'This add-on includes a second route at `/first-export`. Try `node --run test:worker`',
    'before installing app dependencies. [Pick up an export after restart](first-export/README.md).',
  ].join('\n'),
  modes: ['file-router'],
  packageAdditions: {
    scripts: {
      worker: 'cd first-export && node worker.mjs',
      'save:csv': 'cd first-export && node save-csv.mjs',
      'test:worker': 'node --test --test-concurrency=1 first-export/worker.check.mjs first-export/status.check.mjs',
    },
  },
  files: {
    'first-export/LICENSE': read('../../LICENSE'),
    'first-export/README.md': read('worker.md'),
    'first-export/_dot_gitignore': 'first-export.sqlite*\n*.csv\n.save-csv-*.tmp\nnode_modules/\n.env*\n.primitivectl/\n',
    'first-export/save-csv.mjs': read('../first-export/save-csv.mjs'),
    'first-export/status.check.mjs': read('status.check.mjs'),
    'first-export/status.server.ts': read('status.server.ts'),
    'first-export/worker.check.mjs': read('../first-export/worker.test.mjs'),
    'first-export/worker.mjs': read('../first-export/worker.mjs'),
    'src/routes/first-export.tsx': read('first-export.tsx'),
  },
  deletedFiles: [],
}
const output = JSON.stringify(addOn, null, 2)
if (process.argv.length === 2) process.stdout.write(output)
else if (process.argv.length === 3 && process.argv[2] === '--check') {
  assert.ok(read('add-on.json') === output, 'Rebuild add-on.json from the current worker and route')
} else throw Error('Use node build.mjs or node build.mjs --check')
