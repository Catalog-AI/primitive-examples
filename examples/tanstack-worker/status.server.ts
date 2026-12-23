import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

// The page can see the stage of this one synthetic exercise. It never receives a row.
export function novemberStatus() {
  if (process.env.LOCAL_EXPORT_DEMO !== '1') return 'off'
  const file = 'first-export/first-export.sqlite'
  if (!existsSync(file)) return 'empty'

  try {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      const row = db.prepare(
        "SELECT month, rows, bytes, sha256 FROM exports WHERE id = 'november'",
      ).get()
      if (!row) return 'empty'
      if (row.month !== '2026-11') return 'unknown'
      if (row.sha256 === null && row.rows === null && row.bytes === null) return 'pending'
      if (
        row.rows === 100_000 && row.bytes === 2_377_880 &&
        row.sha256 === '0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e'
      ) return 'ready'
      return 'unknown'
    } finally {
      db.close()
    }
  } catch {
    return 'unknown'
  }
}
