/**
 * The SQLite engines themselves, run for real (WASM in Node, in-memory
 * databases): the current engine supports everything the app needs, and a
 * database made by the previous engine copies across exactly
 * (engineMigration.ts), which is what every existing user's first start on
 * the new engine does.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import Factory from '@/vendor/wa-sqlite/wa-sqlite-async.mjs'
import * as SQLite from '@/vendor/wa-sqlite/sqlite-api.js'
import LegacyFactory from '@/vendor/wa-sqlite-legacy/wa-sqlite-async.mjs'
import * as LegacySQLite from '@/vendor/wa-sqlite-legacy/sqlite-api.js'
import { exec, type DbHandle } from './index'
import { runMigrations } from './migrations'
import { readDatabase, writeDatabase, type SqlRunner } from './engineMigration'

const wasm = (file: string) => readFileSync(path.resolve(__dirname, '../../public', file))

async function open(engine: 'current' | 'legacy') {
  const module = engine === 'current'
    ? await Factory({ wasmBinary: wasm('wa-sqlite-async-2.0.10.wasm') })
    : await LegacyFactory({ wasmBinary: wasm('wa-sqlite-legacy-async.wasm') })
  const sqlite = (engine === 'current' ? SQLite : LegacySQLite).Factory(module)
  const db = await sqlite.open_v2(':memory:')
  const run: SqlRunner = (sql, params) => exec(sqlite, db, sql, (params ?? []) as (number | string | null)[])
  await run('PRAGMA foreign_keys = ON')
  const handle = { sqlite, db, vfs: null, dirHandle: null } as unknown as DbHandle
  return { run, handle }
}

/** A database on the previous engine with the app's schema and some of everything. */
async function legacyDatabaseWithData() {
  const legacy = await open('legacy')
  await runMigrations(legacy.handle)
  const { run } = legacy
  await run(`INSERT INTO projects (work_item, outcome, business_value) VALUES ('Alpha', 'Fewer incidents', 'Saves $1M'), ('Beta', '', ''), ('Gamma', '', '')`)
  await run(`INSERT INTO tasks (project_id, title, due_date) VALUES (1, 'Draft policy', '2026-12-01'), (2, 'Review', NULL)`)
  await run(`INSERT INTO work_log_entries (project_id, note) VALUES (1, 'Met with **risk** team about [[Beta]]')`)
  await run(`INSERT INTO notebook_pages (title, body) VALUES ('Ideas', '- one\n- two #idea')`)
  await run(`INSERT INTO project_metrics (project_id, label, unit, value, metric_date) VALUES (1, 'Money saved', '$', 85000, '2026-12-01')`)
  await run(`INSERT INTO fts_index (content, source_type, source_id, project_id) VALUES ('quarterly reporting review', 'project', 1, 1)`)
  // A deleted row, so the id counters differ from MAX(id)
  await run(`DELETE FROM projects WHERE id = 3`)
  return legacy
}

describe('current SQLite engine', () => {
  it('is SQLite 3.53 with FTS5', async () => {
    const { run } = await open('current')
    const [row] = await run(`SELECT sqlite_version() AS v, sqlite_compileoption_used('ENABLE_FTS5') AS fts5`)
    expect(row.v).toBe('3.53.0')
    expect(row.fts5).toBe(1)
  })

  it('runs every app migration and full-text search', async () => {
    const { run, handle } = await open('current')
    await runMigrations(handle)
    expect(Number((await run('PRAGMA user_version'))[0].user_version)).toBeGreaterThanOrEqual(35)
    await run(`INSERT INTO fts_index (content, source_type, source_id, project_id) VALUES ('quarterly reporting review', 'project', 1, 1)`)
    const hits = await run(`SELECT source_id FROM fts_index WHERE fts_index MATCH ?`, ['report*'])
    expect(hits).toEqual([{ source_id: 1 }])
  })
})

describe('copying a database from the previous engine', () => {
  it('copies schema, rows, id counters and search index exactly', async () => {
    const legacy = await legacyDatabaseWithData()
    const dump = await readDatabase(legacy.run)
    const current = await open('current')
    await writeDatabase(current.run, dump)

    const copied = await readDatabase(current.run)
    expect(copied.userVersion).toBe(dump.userVersion)
    // Same schema; tables are created before their indexes and triggers, so the order differs
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
    expect([...copied.schema].sort(byName)).toEqual([...dump.schema].sort(byName))
    expect(copied.rows).toEqual(dump.rows)
    expect(copied.sequences).toEqual(dump.sequences)
    expect(copied.rows.projects.map(p => p.work_item)).toEqual(['Alpha', 'Beta'])

    // Search, triggers and foreign keys work on the copy
    expect(await current.run(`SELECT source_id FROM fts_index WHERE fts_index MATCH 'report*'`)).toEqual([{ source_id: 1 }])
    await current.run(`UPDATE projects SET updated_at = '2000-01-01' WHERE id = 1`)
    await current.run(`UPDATE projects SET latest_status = 'On track' WHERE id = 1`)
    expect((await current.run(`SELECT updated_at FROM projects WHERE id = 1`))[0].updated_at).not.toBe('2000-01-01')
    await expect(current.run(`INSERT INTO tasks (project_id, title) VALUES (99, 'orphan')`)).rejects.toThrow()

    // New ids continue after the deleted one rather than reusing it
    await current.run(`INSERT INTO projects (work_item) VALUES ('Delta')`)
    expect((await current.run(`SELECT id FROM projects WHERE work_item = 'Delta'`))[0].id).toBe(4)

    // The app's migrations see an up-to-date database
    await runMigrations(current.handle)
    expect(Number((await current.run('PRAGMA user_version'))[0].user_version)).toBe(dump.userVersion)
  })

  it('refuses to copy over a database that already has data', async () => {
    const legacy = await legacyDatabaseWithData()
    const current = await open('current')
    await runMigrations(current.handle)
    await expect(writeDatabase(current.run, await readDatabase(legacy.run))).rejects.toThrow(/not empty/)
  })

  it('leaves the new database empty when the copy fails', async () => {
    const legacy = await legacyDatabaseWithData()
    const dump = await readDatabase(legacy.run)
    dump.rows.projects.push({ id: 10, no_such_column: 'x' })
    const current = await open('current')
    await expect(writeDatabase(current.run, dump)).rejects.toThrow()
    expect(await current.run(`SELECT name FROM sqlite_master`)).toEqual([])
    expect(Number((await current.run('PRAGMA user_version'))[0].user_version)).toBe(0)
  })
})
