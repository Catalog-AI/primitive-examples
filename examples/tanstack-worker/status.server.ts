import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

const fixtureSha256 =
  '0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e'

// One statement reads one snapshot. The CSV leaves SQLite only when the receipt is
// the fixture's and the stored text is exactly 2,377,880 bytes. typeof and
// octet_length check that first without loading the content.
const query = `SELECT
  month = '2026-11' AND rows IS NULL AND bytes IS NULL AND sha256 IS NULL
    AND typeof(csv) = 'null' AS pending,
  CASE WHEN month = '2026-11' AND rows = 100000 AND bytes = 2377880
    AND sha256 = '${fixtureSha256}'
    AND typeof(csv) = 'text' AND octet_length(csv) = 2377880
  THEN CAST(csv AS BLOB) END AS content
  FROM exports WHERE id = 'november'`

// Returns only a fixed stage name for this one synthetic exercise, never row data.
export function novemberStatus() {
  if (process.env.LOCAL_EXPORT_DEMO !== '1') return 'off'
  const file = 'first-export/first-export.sqlite'
  if (!existsSync(file)) return 'empty'

  try {
    // Wait briefly if a worker is committing its result.
    const db = new DatabaseSync(file, { readOnly: true, timeout: 1_000 })
    try {
      const row = db.prepare(query).get()
      if (!row) return 'empty'
      if (row.pending === 1) return 'pending'
      if (!(row.content instanceof Uint8Array)) return 'unknown'
      const sha256 = createHash('sha256').update(row.content).digest('hex')
      return sha256 === fixtureSha256 ? 'ready' : 'unknown'
    } finally {
      db.close()
    }
  } catch {
    return 'unknown'
  }
}
