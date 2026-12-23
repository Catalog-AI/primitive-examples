import { hash } from 'node:crypto'
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { readJobStatus, requestJob } from '../../first-job/client.mjs'
import { parseJobInput } from '../../first-job/check-job-input.mjs'
import { readResult } from '../../result.mts'

declare module 'fastify' {
  interface FastifyRequest {
    reportOwner?: string
  }
}

const path = '/bundle-reports/:digest'
type Route = { Params: { digest: string } }

function jobId (request: FastifyRequest<Route>) {
  return hash('sha256', JSON.stringify(['bundle-v1', request.reportOwner, request.params.digest]))
}

function isManifest (value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const entries = Object.entries(value)
  return entries.length > 0 && entries.length <= 250 && entries.every(([file, sizes]) =>
    file.trim().length > 0 && file.length <= 128 && Array.isArray(sizes) && sizes.length === 2 &&
    sizes.every(bytes => Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= 1_000_000_000)
  )
}

const bundles: FastifyPluginAsync = async (app) => {
  // Keep the original JSON bytes for retries. This parser is local to this plugin.
  app.removeAllContentTypeParsers()
  app.addContentTypeParser<Buffer>('application/json', { parseAs: 'buffer', bodyLimit: 65_536 },
    (_request, bytes, done) => done(null, bytes))

  app.addHook<Route>('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    // An earlier authentication hook must set this from the server session.
    if (typeof request.reportOwner !== 'string' || !request.reportOwner.trim()) return reply.code(401).send()
    if (!/^[a-f0-9]{64}$/.test(request.params.digest)) return reply.code(400).send()
  })

  app.put<Route & { Body: Buffer }>(path, async (request, reply) => {
    const { body, params: { digest } } = request
    if (!Buffer.isBuffer(body)) return reply.code(400).send()
    if (hash('sha256', body) !== digest) return reply.code(409).send({ error: 'file_changed' })
    try {
      if (!isManifest(parseJobInput(body))) return reply.code(400).send()
    } catch {
      return reply.code(400).send()
    }

    const saved = await requestJob(jobId(request), body)
    if (!saved.ok) return reply.code(503).send({ error: 'retry_same_file' })
    const { status } = saved.receipt
    reply.header('Location', `${app.prefix}/bundle-reports/${digest}`)
    return reply.code(status === 'pending' ? 202 : 200).send({ status })
  })

  app.get<Route>(path, async (request, reply) => {
    const saved = await readJobStatus(jobId(request))
    // The client cannot distinguish a missing job from an interrupted lookup.
    if (!saved.ok) return reply.code(503).send({ error: 'status_unavailable' })
    if (saved.receipt.status === 'pending') return reply.code(202).send({ status: 'pending' })

    const result = await readResult(saved.receipt)
    if (!result.ok) return reply.code(503).send({ error: 'result_unavailable' })
    return reply.type('application/json')
      .header('Content-Disposition', 'attachment; filename="bundle-report.json"')
      .header('X-Content-Type-Options', 'nosniff')
      .send(Buffer.from(result.bytes))
  })
}

export default bundles
