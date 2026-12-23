import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { openSession, readForecast, submitForecast } from '../functions'

export const Route = createFileRoute('/')({
  loader: () => readForecast(),
  component: Forecast,
})

function Forecast() {
  const report = Route.useLoaderData()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const next = {
    new: ['Save this snapshot', openSession],
    ready: ['Start forecast', submitForecast],
    uncertain: ['Recover this request', submitForecast],
    running: ['Check status', undefined],
    review: ['Check status', undefined],
    done: ['', undefined],
    stopped: ['', undefined],
  } as const
  const [label, action] = next[report.state]

  async function advance() {
    setBusy(true)
    try {
      if (!failed) {
        await action?.()
      }
      await router.invalidate()
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main
      style={{
        maxWidth: 580,
        margin: '12vh auto',
        padding: 24,
        font: '18px/1.6 system-ui',
        color: '#192c37',
      }}
    >
      <small>INVENTORY · LOCAL SIMULATION</small>
      <h1>Will 300 units cover the month?</h1>
      <p>
        One stock snapshot, 100,000 simulated months. The test service drops the
        first reply after accepting the request.
      </p>
      <p role="status">
        {failed
          ? 'The app lost contact. Check the saved request before trying again.'
          : report.state === 'done'
            ? 'The store ran out of stock in ' +
              report.stockouts.toLocaleString('en-US') +
              ' of 100,000 simulated months.'
            : {
                new: 'Save the snapshot in this browser session before starting.',
                ready:
                  'Snapshot saved. You can leave and come back in this session.',
                uncertain:
                  'No receipt arrived. Recover with the original key and input.',
                running:
                  'The forecast is running. Check again in a few seconds.',
                stopped:
                  'The run ended without a result. No new run was started.',
                review:
                  'The result could not be confirmed. Check the same run again.',
              }[report.state]}
      </p>
      {(label || failed) && (
        <button
          type="button"
          disabled={busy}
          onClick={advance}
          style={{
            padding: '12px 20px',
            background: '#145647',
            color: 'white',
            border: 0,
            borderRadius: 6,
            font: 'inherit',
          }}
        >
          {busy ? 'Checking…' : failed ? 'Check saved request' : label}
        </button>
      )}
    </main>
  )
}
