/**
 * Copies a whole SQLite database from one engine to another — used once, to
 * move this browser's working copy from the previous SQLite engine
 * (src/vendor/wa-sqlite-legacy, IndexedDB "myworker-sqlite") into the current
 * one (src/vendor/wa-sqlite, a new IndexedDB database). See db/index.ts.
 *
 * The copy is exact and doesn't depend on the app's schema: every table
 * (including the FTS5 search index and sqlite_sequence, so new ids never reuse
 * old ones), index, trigger and the schema version (PRAGMA user_version) are
 * recreated from sqlite_master. The target is written in one transaction and
 * checked before committing: row counts per table, integrity_check and
 * foreign_key_check. Any failure rolls back and leaves the target empty, so the
 * next start simply tries again; the source is only read.
 */

export type SqlValue = number | string | Uint8Array | null | bigint
export type SqlRow = Record<string, SqlValue>
/** Runs SQL (possibly several statements) with positional parameters. */
export type SqlRunner = (sql: string, params?: SqlValue[]) => Promise<SqlRow[]>

interface SchemaEntry {
  type: 'table' | 'index' | 'trigger' | 'view'
  name: string
  sql: string
}

export interface DatabaseDump {
  userVersion: number
  schema: SchemaEntry[]
  /** Rows per table (including virtual tables), in schema order */
  rows: Record<string, SqlRow[]>
  sequences: SqlRow[]
  /** Broken foreign-key references already in the source (the copy may not add any) */
  fkViolations: number
}

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`

/** Tables SQLite creates itself: internal ones and each virtual table's shadow tables. */
function isInternal(name: string, virtualTables: string[]): boolean {
  return name.startsWith('sqlite_') || virtualTables.some(v => name.startsWith(`${v}_`))
}

export async function readDatabase(run: SqlRunner): Promise<DatabaseDump> {
  const master = await run(`SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rowid`)
  const virtualTables = master
    .filter(m => m.type === 'table' && /^CREATE\s+VIRTUAL\s+TABLE/i.test(String(m.sql)))
    .map(m => String(m.name))
  const schema = master
    .filter(m => !isInternal(String(m.name), virtualTables))
    .map(m => ({ type: m.type, name: String(m.name), sql: String(m.sql) }) as SchemaEntry)

  const rows: Record<string, SqlRow[]> = {}
  for (const t of schema.filter(s => s.type === 'table')) {
    rows[t.name] = await run(`SELECT * FROM ${quote(t.name)}`)
  }
  const hasSequence = (await run(`SELECT 1 FROM sqlite_master WHERE name = 'sqlite_sequence'`)).length > 0
  const sequences = hasSequence ? await run(`SELECT name, seq FROM sqlite_sequence`) : []
  const userVersion = Number((await run('PRAGMA user_version'))[0]?.user_version ?? 0)
  const fkViolations = (await run('PRAGMA foreign_key_check')).length
  return { userVersion, schema, rows, sequences, fkViolations }
}

/** Number of user tables in a database (0 = empty). */
export async function countTables(run: SqlRunner): Promise<number> {
  const rows = await run(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
  return Number(rows[0]?.n ?? 0)
}

/**
 * Recreates `dump` in an empty database. Foreign keys are switched off for
 * the copy (rows go in table by table) and checked before committing.
 */
export async function writeDatabase(run: SqlRunner, dump: DatabaseDump): Promise<void> {
  if (await countTables(run) > 0) throw new Error('The new database is not empty; refusing to copy over it.')

  const byType = (type: SchemaEntry['type']) => dump.schema.filter(s => s.type === type)
  await run('PRAGMA foreign_keys = OFF')
  await run('BEGIN')
  try {
    for (const t of byType('table')) await run(t.sql)
    for (const t of byType('table')) {
      for (const row of dump.rows[t.name] ?? []) {
        const cols = Object.keys(row)
        await run(
          `INSERT INTO ${quote(t.name)} (${cols.map(quote).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
          cols.map(c => row[c]),
        )
      }
    }
    // Inserting rows has already filled sqlite_sequence; replace it with the source's counters
    if (dump.sequences.length > 0) {
      await run('DELETE FROM sqlite_sequence')
      for (const s of dump.sequences) {
        await run(`INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)`, [s.name, s.seq])
      }
    }
    // Indexes, views and triggers after the data, so no trigger fires during the copy
    for (const s of [...byType('index'), ...byType('view'), ...byType('trigger')]) await run(s.sql)
    await run(`PRAGMA user_version = ${Math.trunc(dump.userVersion)}`)

    // Verify before committing
    for (const t of byType('table')) {
      const n = Number((await run(`SELECT COUNT(*) AS n FROM ${quote(t.name)}`))[0]?.n)
      const expected = dump.rows[t.name]?.length ?? 0
      if (n !== expected) throw new Error(`Copy check failed for ${t.name}: ${n} rows, expected ${expected}.`)
    }
    const integrity = String((await run('PRAGMA integrity_check(1)'))[0]?.integrity_check)
    if (integrity !== 'ok') throw new Error(`Copy check failed: integrity_check ${integrity}`)
    const fkProblems = (await run('PRAGMA foreign_key_check')).length
    if (fkProblems > dump.fkViolations) {
      throw new Error(`Copy check failed: ${fkProblems} broken references (the original has ${dump.fkViolations}).`)
    }

    await run('COMMIT')
  } catch (err) {
    await run('ROLLBACK').catch(() => {})
    throw err
  } finally {
    await run('PRAGMA foreign_keys = ON')
  }
}

/** Row counts per table, for logging what was copied. */
export function summarizeDump(dump: DatabaseDump): string {
  return Object.entries(dump.rows).map(([t, r]) => `${t} ${r.length}`).join(', ')
}
