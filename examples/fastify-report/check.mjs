import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import Fastify from 'fastify'
import app from './src/app.ts'
import { readJobStatusChecked } from './first-job/client.mjs'
import { jobId } from './src/routes/bundles.ts'

const csv = process.argv[3] === '--csv'
if (process.argv.length > (csv ? 4 : 3)) throw new Error('Only --csv is supported')
const file = csv
  ? Buffer.from([
      'file,before,after',
      '"app,legacy.js",16000,13500',
      'search.js,4200,5300',
      'café.css,0,2200',
      ''
    ].join('\r\n'))
  : readFileSync(new URL('./sizes.json', import.meta.url))
const digest = hash('sha256', file)
const url = '/bundle-reports/' + digest

async function options (payload) {
  if (!payload) return { method: 'GET', url }
  if (!csv) return { method: 'PUT', url, payload, headers: { 'content-type': 'application/json' } }

  // Each retry encodes a new multipart boundary around the same file bytes.
  const form = new FormData()
  const filename = process.argv[2] === 'download' ? 'renamed.csv' : 'sizes.csv'
  form.set('sizes', new File([payload], filename, { type: 'text/csv' }))
  const request = new Request('http://localhost/bundle-reports', { method: 'POST', body: form })
  return {
    method: 'POST', url: '/bundle-reports', headers: Object.fromEntries(request.headers),
    payload: Buffer.from(await request.arrayBuffer())
  }
}

async function inject (owner, payload) {
  const api = Fastify()
  // Test only. The production hook must authenticate the session.
  api.decorateRequest('reportOwner', null)
  api.addHook('onRequest', async request => { request.reportOwner = owner })
  api.register(app)
  try {
    const response = await api.inject(await options(payload))
    assert.equal(response.headers['cache-control'], 'private, no-store')
    return response
  } finally {
    await api.close()
  }
}

// Inspect never calls the upload route. Work selects only this request, even on a shared queue.
async function resume (work) {
  const id = jobId({ reportOwner: 'team-a' }, digest)
  // The ID covers the upload. The worker receives the converted JSON for a CSV.
  const input = csv ? (await import('./src/routes/uploads.ts')).manifest(file) : file
  const saved = await readJobStatusChecked(id, input)
  if (!saved.ok) {
    if (saved.outcome === 'conflict') throw new Error('Conflict. Check the original input and job definition.')
    throw new Error('Request not confirmed. Check the original app directory and queue.')
  }
  if (!work || saved.receipt.status === 'succeeded') return saved.receipt

  const worker = fileURLToPath(new URL('./first-job/worker.mjs', import.meta.url))
  execFileSync(process.execPath, [worker, 'work-checked', id, '--timeout-ms', '30000'], {
    input, cwd: import.meta.dirname, env: {}, stdio: ['pipe', 'ignore', 'inherit']
  })
  const finished = await readJobStatusChecked(id, input)
  if (!finished.ok || finished.receipt.status !== 'succeeded') {
    throw new Error('Completion not confirmed. Inspect the same request again.')
  }
  return finished.receipt
}

if (process.argv[2] === 'inspect' || process.argv[2] === 'work') {
  try {
    console.log(JSON.stringify(await resume(process.argv[2] === 'work')))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
} else if (process.argv[2] === 'save') {
  assert.equal((await inject(null, file)).statusCode, 401)
  if (csv) {
    const duplicate = Buffer.concat([file, Buffer.from('search.js,1,2\r\n')])
    assert.equal((await inject('team-a', duplicate)).statusCode, 400)
  }
  const saved = await inject('team-a', file)
  assert.equal(saved.headers.location, url)
  if (saved.statusCode === 202) {
    assert.deepEqual(saved.json(), { status: 'pending' })
    assert.equal((await inject('team-a')).statusCode, 202)
    console.log('202 pending. Run the worker in a separate process.')
  } else {
    assert.equal(saved.statusCode, 200)
    assert.deepEqual(saved.json(), { status: 'succeeded' })
    console.log('200 already complete. Download the saved report.')
  }
} else if (process.argv[2] === 'download') {
  // Read before retrying. A retry could otherwise hide a lost request.
  const response = await inject('team-a')
  assert.equal(response.statusCode, 200)
  assert.equal(response.headers['content-disposition'], 'attachment; filename="bundle-report.json"')
  assert.deepEqual(response.rawPayload, Buffer.from(JSON.stringify({
    deltaBytes: 800,
    largestIncreases: [{ file: 'café.css', deltaBytes: 2200 }, { file: 'search.js', deltaBytes: 1100 }]
  })))
  const other = await inject('team-b')
  assert.equal(other.statusCode, 503)
  assert.deepEqual(other.json(), { error: 'status_unavailable' })
  if (!csv) assert.equal((await inject('team-a', Buffer.concat([file, Buffer.from(' ')]))).statusCode, 409)
  const replay = await inject('team-a', file)
  assert.equal(replay.statusCode, 200)
  assert.deepEqual(replay.json(), { status: 'succeeded' })
  console.log(response.payload)
} else {
  throw new Error('Use save, inspect, work or download with node check.mjs')
}
