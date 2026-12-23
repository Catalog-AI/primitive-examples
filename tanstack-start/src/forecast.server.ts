import '@tanstack/react-start/server-only'
import { randomUUID } from 'node:crypto'
import {
  getCookie,
  setCookie,
  setResponseHeader,
} from '@tanstack/react-start/server'
import { localJobs } from './simulator.server'

const session = 'stock-forecast-session'
const input = { stock: 300, seed: 41, trials: 100000 }
type Forecast = { requestKey: string; sent: boolean; runId?: string }
const owners = new Map<string, Forecast>()

function current() {
  setResponseHeader('Cache-Control', 'private, no-store')
  return owners.get(getCookie(session) ?? '')
}

// Bind a single stock snapshot to a server-issued session before any submission.
export function prepare() {
  if (current()) {
    return
  }
  if (owners.size >= 100) {
    throw new Error('Restart the local example to reset sessions.')
  }
  const owner = randomUUID()
  owners.set(owner, { requestKey: 'forecast/' + randomUUID(), sent: false })
  setCookie(session, owner, { httpOnly: true, sameSite: 'strict', path: '/' })
}

export async function submit() {
  const row = current()
  if (!row || row.runId) {
    return
  }
  row.sent = true
  try {
    const jobs = await localJobs()
    const run = await jobs.runs.create('inventory', {
      input,
      idempotencyKey: row.requestKey,
    })
    if (
      run.job === 'inventory' &&
      typeof run.id === 'string' &&
      /^run_[a-f0-9]{32}$/.test(run.id)
    ) {
      row.runId ??= run.id
    }
  } catch {
    // Keep the original request key. A missing reply leaves acceptance uncertain.
  }
}

export async function view() {
  const row = current()
  if (!row) {
    return { state: 'new' } as const
  }
  if (!row.runId) {
    return { state: row.sent ? 'uncertain' : 'ready' } as const
  }
  try {
    const jobs = await localJobs()
    const run = await jobs.runs.get(row.runId)
    if (run.id === row.runId && run.job === 'inventory') {
      if (
        ['queued', 'starting', 'running', 'retry_wait'].includes(run.status)
      ) {
        return { state: 'running' } as const
      }
      if (['failed', 'timed_out', 'cancelled'].includes(run.status)) {
        return { state: 'stopped' } as const
      }
      if (run.status === 'succeeded') {
        const output = run.output as {
          stockouts?: unknown
          trials?: unknown
        } | null
        const n = output?.stockouts
        if (
          output?.trials === input.trials &&
          typeof n === 'number' &&
          Number.isSafeInteger(n) &&
          n >= 0 &&
          n <= input.trials
        ) {
          return { state: 'done', stockouts: n } as const
        }
      }
    }
  } catch {
    // Do not send raw upstream errors or use a new submission to check status.
  }
  return { state: 'review' } as const
}
