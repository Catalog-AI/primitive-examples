// Exercise the compiled application. No browser, credentials or external network.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { fromCrossJSON, toJSONAsync } from 'seroval'
import app from './dist/server/server.js'

const read = (file) => readFileSync(file, 'utf8')
const bundle = (dir) =>
  readdirSync(dir, { recursive: true })
    .filter((f) => f.endsWith('.js'))
    .map((f) => read(dir + '/' + f))
    .join('\n')
const browser = bundle('dist/client')
const server = bundle('dist/server')
for (const marker of [
  '@primitivesystemsdev/sdk',
  'stock-forecast-session',
  '/v1/jobs/inventory/runs',
  'forecast/',
]) {
  assert.ok(server.includes(marker), marker)
  assert.ok(!browser.includes(marker), marker)
}

const assets = './dist/server/assets/'
const entry = readdirSync(assets).find(
  (f) => f.startsWith('functions-') && f.endsWith('.js'),
)
const functions = Object.values(await import(assets + entry))

const origin = 'http://127.0.0.1:3000'
const wireFetch = globalThis.fetch
const requests = []
globalThis.fetch = async (url, init) => {
  const u = new URL(url)
  assert.equal(u.hostname, '127.0.0.1')
  requests.push({
    path: u.pathname,
    body: init.body,
    key: init.headers['idempotency-key'],
  })
  return wireFetch(url, init)
}

function session() {
  let cookie = ''
  return {
    async call(name, method = 'POST', data) {
      const rpc = functions.find((f) => f.serverFnMeta.name === name)
      assert.ok(browser.includes(rpc.serverFnMeta.id))
      const headers = new Headers({
        origin,
        'x-tsr-serverFn': 'true',
        accept: 'application/json',
      })
      if (cookie) {
        headers.set('cookie', cookie)
      }
      const url = new URL(rpc.url, origin)
      if (data) {
        url.searchParams.set(
          'payload',
          JSON.stringify(await toJSONAsync({ data })),
        )
      }
      const response = await app.fetch(new Request(url, { method, headers }))
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('cache-control'), 'private, no-store')
      const set = response.headers.get('set-cookie')
      if (set) {
        assert.match(set, /HttpOnly/i)
        assert.match(set, /SameSite=Strict/i)
        cookie = set.split(';')[0]
      }
      return fromCrossJSON(await response.json(), { refs: new Map() }).result
    },
    async page() {
      const response = await app.fetch(
        new Request(origin, { headers: { accept: 'text/html', cookie } }),
      )
      assert.equal(response.headers.get('cache-control'), 'private, no-store')
      const text = await response.text()
      assert.doesNotMatch(
        text,
        /run_[a-f0-9]{32}|stock-forecast-session|forecast\//,
      )
      return text
    },
  }
}

const a = session(),
  b = session()
assert.match(await a.page(), /Save this snapshot/)
await a.call('submitForecast')
assert.equal(requests.length, 0)
await a.call('openSession')
await b.call('openSession')
assert.deepEqual(await a.call('readForecast', 'GET'), { state: 'ready' })
await a.call('submitForecast')
assert.deepEqual(await a.call('readForecast', 'GET'), { state: 'uncertain' })
assert.match(await a.page(), /Recover this request/)
assert.equal(requests.length, 1)
await a.call('submitForecast')
assert.equal(requests.length, 2)
assert.deepEqual(requests[0], requests[1])
assert.equal(requests[0].path, '/v1/jobs/inventory/runs')
assert.match(requests[0].key, /^forecast\//)
assert.deepEqual(JSON.parse(requests[0].body), {
  input: { stock: 300, seed: 41, trials: 100000 },
})
assert.deepEqual(await a.call('readForecast', 'GET'), { state: 'running' })
const id = requests.at(-1).path.split('/').at(-1)
assert.match(id, /^run_[0-9a-f]{32}$/)
await a.call('submitForecast')
assert.deepEqual(await b.call('readForecast', 'GET', { runId: id }), {
  state: 'ready',
})
assert.equal(requests.length, 3)
await wait(4050)
assert.deepEqual(await a.call('readForecast', 'GET'), {
  state: 'done',
  stockouts: 49415,
})
assert.match(await a.page(), /ran out of stock in 49,415 of 100,000 simulated months/)
assert.match(await b.page(), /Start forecast/)
assert.ok(requests.slice(2).every((r) => r.path === '/v1/runs/' + id))
console.log(
  'PASS browser bundle, session isolation, same-key recovery, reload, 49,415 stockouts',
)
