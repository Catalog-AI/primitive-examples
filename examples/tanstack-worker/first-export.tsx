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
  off: {
    title: 'The local demo is off',
    happened: 'This page has not looked for any exports.',
    next: 'To turn it on, follow the local setup in first-export/README.md.',
    commands: '',
  },
  empty: {
    title: 'No November request yet',
    happened: 'This app has no saved November request.',
    next: 'Save it, then build it. Run this from the app root. Other requests are left alone.',
    commands: `node --run worker -- request november 2026-11 &&
node --run worker -- work november`,
  },
  pending: {
    title: 'Request saved, CSV not saved yet',
    happened:
      'The November request is in the local database. You can close the terminal and pick it up later.',
    next: 'Finish it from the app root. This works even if another request was queued first, and is safe to repeat. Two workers may both compute the CSV, but only one result is saved.',
    commands: 'node --run worker -- work november',
  },
  ready: {
    title: 'The November CSV is ready',
    happened:
      'When this page loaded, the saved CSV matched its recorded size and digest. It has 100,000 rows and 2,377,880 bytes.',
    next: 'To save a copy on macOS or Linux, run this from the app root. It checks the saved bytes again and creates first-export/november.csv without replacing an existing file.',
    commands: 'node --run save:csv -- november 2026-11 november.csv',
  },
  unknown: {
    title: 'Could not confirm the November CSV',
    happened:
      'The database may be busy or unreadable, or the saved request or CSV may differ from this example. This page changed nothing.',
    next: 'Try reloading. Check that the app and worker use the same directory. The command below shows the receipt, which can still say succeeded if the CSV changed.',
    commands: 'node --run worker -- status november',
  },
}

function FirstExport() {
  const stage = Route.useLoaderData()
  const { title, happened, next, commands } = stages[stage]
  return (
    <main>
      <h1>November export</h1>
      <h2>{title}</h2>
      <p>{happened}</p>
      <h2>What to do next</h2>
      <p>{next}</p>
      {commands && (
        <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          <code>{commands}</code>
        </pre>
      )}
      {stage !== 'off' && <a href="/first-export">Check again</a>}
    </main>
  )
}
