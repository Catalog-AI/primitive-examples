import assert from 'node:assert/strict'
import { hash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import Fastify from 'fastify'
import app from './src/app.ts'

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
const url = '/bundle-reports/' + hash('sha256', file)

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

if (process.argv[2] === 'save') {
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
  throw new Error('Run node check.mjs save or node check.mjs download')
}
