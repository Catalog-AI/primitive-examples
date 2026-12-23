import { createFileRoute } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import { novemberStatus } from '../../first-export/status.server'

const readExport = createServerFn({ method: 'GET' }).handler(() => {
  setResponseHeader('Cache-Control', 'private, no-store')
  return novemberStatus()
})

export const Route = createFileRoute('/first-export')({
  loader: () => readExport(),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  component: FirstExport,
})

const stages = {
  off: 'The local demo is off. See first-export/README.md.',
  empty: 'Save the November request from the project root.',
  pending: 'Request saved. Finish it from a new terminal.',
  ready: 'The saved receipt matches the November fixture. 100,000 rows, 2,377,880 bytes.',
  unknown: 'Could not confirm this example. Check the local request and database.',
}

function FirstExport() {
  const stage = Route.useLoaderData()
  return (
    <main>
      <h1>November export</h1>
      <p>{stages[stage]}</p>
      {stage === 'empty' && <pre>node --run worker -- request november 2026-11</pre>}
      {stage === 'pending' && <pre>node --run worker -- work november</pre>}
      {stage === 'ready' && <pre>node --run worker -- status november</pre>}
      {stage !== 'off' && <a href="/first-export">Check again</a>}
    </main>
  )
}
