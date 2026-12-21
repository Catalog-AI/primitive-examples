import { fileURLToPath } from 'node:url'
import { Worker } from 'bullmq'
import { Piscina } from 'piscina'

const [queue, mode, LEDGER, ROLE, STOP_AT] = process.argv.slice(2)
const env = { LEDGER, ROLE, STOP_AT }
const filename = fileURLToPath(new URL('./processor.mjs', import.meta.url))
const pool = mode === 'piscina'
  ? new Piscina({ filename, env, minThreads: 1, maxThreads: 1, maxQueue: 1 })
  : null
const processor = pool ? ({ id, data }) => pool.run({ id, data }) : filename
const worker = new Worker(queue, processor, {
  connection: { host: '127.0.0.1', port: 6379, password: process.env.REDIS_PASSWORD },
  concurrency: 1, lockDuration: 1500, stalledInterval: 250, maxStalledCount: 1,
  useWorkerThreads: !pool, workerThreadsOptions: { env },
})

worker.on('failed', (_, error) => console.error('Job failed:', error.message))
worker.on("locksRenewed", () => process.send("renewed"))
worker.once('closing', () => process.send('draining'))
process.once('SIGTERM', async () => {
  await worker.close()
  await pool?.close()
  process.disconnect()
})
await worker.waitUntilReady()
process.send('ready')
