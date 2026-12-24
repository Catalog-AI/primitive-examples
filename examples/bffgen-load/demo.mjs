import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { loadInput } from './load.mjs'

// Run from the root of an existing, trusted BFFGen Node app.
const { aggregate } = createRequire(import.meta.url)(resolve('src/utils/upstream.js'))
const wave = 'wave-7'
const vehicle = { wave, capacityGrams: 10000 }
const parcels = [6200, 5500, 4500, 3000].map((grams, i) => ({ id: 'parcel-' + i, grams }))

// Exercise the app's generated aggregate with two in-memory upstreams.
function source(as, data, required, status = 200) {
  return {
    as, required, path: '/' + as + '/:wave',
    upstream: {
      name: as,
      async send(path) {
        assert.equal(path, '/' + as + '/' + wave)
        const headers = new Headers({ 'content-type': 'application/json' })
        return { status, headers, body: Buffer.from(JSON.stringify(data)) }
      },
    },
  }
}

async function snapshot(orders, status) {
  const req = { method: 'GET', params: { wave }, headers: {} }
  const reply = {
    header() { return this },
    status(code) { this.code = code; return this },
    send(body) { this.body = body; return this },
  }
  await aggregate(req, reply, [source('vehicle', vehicle, true), source('orders', orders, false, status)])
  return reply
}

const partial = await snapshot({}, 404)
assert.equal(partial.code, 200)
assert.equal(partial.body.sources.orders, 'UPSTREAM_CLIENT_ERROR')
assert.throws(() => loadInput(wave, partial.code, partial.body), /Wait for both/)

const complete = await snapshot({ wave, parcels })
const input = loadInput(wave, complete.code, complete.body)
assert.deepEqual(input, { limit: 10000, grams: [6200, 5500, 4500, 3000] })
writeFileSync(new URL('./wave-7.json', import.meta.url), JSON.stringify(input), { flag: 'wx', mode: 0o600 })
console.log('Skipped the partial 200. Saved only the complete weights in wave-7.json.')
