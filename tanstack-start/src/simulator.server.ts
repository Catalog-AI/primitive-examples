import '@tanstack/react-start/server-only'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { Jobs } from '@primitivesystemsdev/sdk'

type Run = { id: string; body: string; readyAt: number }

// A private, disposable HTTP fixture. Never read an API key or URL from a form.
async function listen() {
  const token = randomUUID()
  const accepted = new Map<string, Run>()
  const server = createServer(async (req, res) => {
    const json = (status: number, value: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(value))
    }
    if (req.headers.authorization !== 'Bearer ' + token) {
      return json(401, {})
    }
    const versionId = 'ver_' + 'a'.repeat(32)
    const job = 'inventory'
    if (req.method === 'POST' && req.url === '/v1/jobs/inventory/runs') {
      const key = req.headers['idempotency-key']
      if (typeof key !== 'string' || !key) {
        return json(400, {})
      }
      let body = ''
      try {
        for await (const chunk of req) {
          body += chunk
        }
      } catch {
        return res.destroy()
      }
      const prior = accepted.get(key)
      if (!prior) {
        if (
          body !==
          JSON.stringify({ input: { stock: 300, seed: 41, trials: 100000 } })
        ) {
          return json(400, {})
        }
        const id = 'run_' + randomUUID().replaceAll('-', '')
        accepted.set(key, { id, body, readyAt: Date.now() + 4000 })
        return res.destroy() // Accepted, but the app never sees this reply.
      }
      if (prior.body !== body) {
        return json(409, {})
      }
      return json(202, { id: prior.id, job, versionId, status: 'queued' })
    }
    const run = [...accepted.values()].find(
      (r) => req.url === '/v1/runs/' + r.id,
    )
    if (req.method !== 'GET' || !run) {
      return json(404, {})
    }
    const done = Date.now() >= run.readyAt
    return json(200, {
      id: run.id,
      job,
      versionId,
      status: done ? 'succeeded' : 'running',
      output: done
        ? { trials: 100000, stockouts: 49415, totalShortfall: 1319085 }
        : null,
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  server.unref()
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('No loopback port')
  }
  return new Jobs({
    baseUrl: 'http://127.0.0.1:' + address.port,
    apiKey: token,
    retries: 0,
  })
}

let fixture: Promise<Jobs> | undefined
export const localJobs = () => (fixture ??= listen())
