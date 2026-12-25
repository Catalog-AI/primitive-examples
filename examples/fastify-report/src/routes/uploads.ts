import { hash } from 'node:crypto'
import { parse } from 'csv-parse/sync'
import type { FastifyPluginAsync } from 'fastify'
import { requireOwner, saveManifest } from './bundles.ts'

export function manifest (bytes: Uint8Array) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  const [header, ...rows] = parse(text)
  if (header?.length !== 3 || header[0] !== 'file' || header[1] !== 'before' || header[2] !== 'after' ||
      !rows.length || rows.length > 250) throw Error('Check the columns and row count.')
  const sizes = new Map<string, number[]>()
  for (const [file, before, after] of rows) {
    if (sizes.has(file) || !/^\d{1,10}$/.test(before) || !/^\d{1,10}$/.test(after)) {
      throw Error('Use one row per file with integer byte counts.')
    }
    sizes.set(file, [Number(before), Number(after)])
  }
  return Buffer.from(JSON.stringify(Object.fromEntries(sizes)))
}

const uploads: FastifyPluginAsync = async (app) => {
  app.addHook('onRequest', requireOwner)
  // Bound the whole form before asking Node to parse it in memory.
  app.removeAllContentTypeParsers()
  app.addContentTypeParser<Buffer>('multipart/form-data', { parseAs: 'buffer', bodyLimit: 73_728 },
    (_request, bytes, done) => done(null, bytes))

  app.post<{ Body: Buffer }>('/bundle-reports', async (request, reply) => {
    const type = request.headers['content-type']
    if (!type || !Buffer.isBuffer(request.body)) return reply.code(400).send()
    let bytes: Uint8Array
    let body: Buffer
    try {
      const form = await new Response(new Uint8Array(request.body), { headers: { 'Content-Type': type } }).formData()
      const file = form.get('sizes')
      if (!(file instanceof File) || [...form].length !== 1) return reply.code(400).send()
      if (file.size > 65_536) return reply.code(413).send()
      bytes = new Uint8Array(await file.arrayBuffer())
      body = manifest(bytes)
    } catch {
      return reply.code(400).send()
    }
    // Multipart boundaries and filenames can change on retry.
    return saveManifest(request, reply, hash('sha256', bytes), body)
  })
}

export default uploads
