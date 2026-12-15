// @vitest-environment happy-dom
/**
 * Upgrading a database from an old version of the app, on the real SQLite
 * engine. Several migrations rebuild tables (copy → drop → rename); with
 * foreign keys on, dropping the old projects table would cascade-delete every
 * task and log entry. These tests start from the very first schema with data
 * in it and check that everything survives every upgrade, that each column
 * the app needs exists afterwards, and that a database missing a column (from
 * a trial build that numbered migrations differently) is repaired.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import Factory from '@/vendor/wa-sqlite/wa-sqlite-async.mjs'
import * as SQLite from '@/vendor/wa-sqlite/sqlite-api.js'
import { exec, query, run, setDbForTests, type DbHandle } from './index'
import { migrations, REQUIRED_COLUMNS, runMigrations } from './migrations'
import { searchAll } from './search'

const wasmBinary = readFileSync(path.resolve(__dirname, '../../public/wa-sqlite-async-2.0.10.wasm'))

async function emptyDatabase(): Promise<DbHandle> {
  const sqlite = SQLite.Factory(await Factory({ wasmBinary }))
  const db = await sqlite.open_v2(':memory:')
  const handle = { sqlite, db, vfs: null, dirHandle: null } as unknown as DbHandle
  setDbForTests(handle)
  return handle
}

/** Applies migrations up to `version` the way an old copy of the app did. */
async function migrateTo(handle: DbHandle, version: number) {
  for (const m of migrations.filter(m => m.version <= version)) {
    await exec(handle.sqlite, handle.db, m.up)
    await exec(handle.sqlite, handle.db, `PRAGMA user_version = ${m.version};`)
  }
}

const columns = async (table: string) => (await query(`SELECT name FROM pragma_table_info('${table}')`)).map(r => r.name as string)

describe('upgrading an old database', () => {
  it('keeps every project, task and log entry through every migration', async () => {
    const handle = await emptyDatabase()
    await migrateTo(handle, 1)
    await run('PRAGMA foreign_keys = ON') // as the app runs
    await run(`INSERT INTO dropdown_options (id, type, label) VALUES (1, 'priority', 'High'), (2, 'product_area', 'Third Party')`)
    await run(`INSERT INTO projects (id, work_item, work_desc, priority_id, product_area_id, stakeholders, created_at, updated_at)
               VALUES (1, 'Vendor review', 'Assess the zebrafish vendor', 1, 2, 'Dana', '2024-01-02 09:00:00', '2024-03-04 10:00:00'),
                      (2, 'Audit plan', '', NULL, NULL, '', '2024-01-02 09:00:00', '2024-01-02 09:00:00')`)
    await run(`INSERT INTO tasks (id, project_id, title, status, due_date) VALUES (1, 1, 'Send letters', 'done', '2024-02-01'), (2, 2, 'Draft scope', 'open', NULL)`)
    await run(`INSERT INTO work_log_entries (id, project_id, note, created_at) VALUES (1, 1, 'Met the vendor', '2024-01-05 12:00:00'), (2, 2, 'Kickoff', '2024-01-06 12:00:00')`)

    await runMigrations(handle)

    const last = Math.max(...migrations.map(m => m.version))
    expect(Number((await query('PRAGMA user_version'))[0].user_version)).toBe(last)
    expect(await query(`SELECT id, work_item, work_desc, priority_id, product_area_id, created_at FROM projects ORDER BY id`)).toEqual([
      { id: 1, work_item: 'Vendor review', work_desc: 'Assess the zebrafish vendor', priority_id: 1, product_area_id: 2, created_at: '2024-01-02 09:00:00' },
      { id: 2, work_item: 'Audit plan', work_desc: '', priority_id: null, product_area_id: null, created_at: '2024-01-02 09:00:00' },
    ])
    expect(await query(`SELECT id, project_id, title, status, due_date FROM tasks ORDER BY id`)).toEqual([
      { id: 1, project_id: 1, title: 'Send letters', status: 'done', due_date: '2024-02-01' },
      { id: 2, project_id: 2, title: 'Draft scope', status: 'open', due_date: null },
    ])
    expect(await query(`SELECT id, project_id, note, created_at FROM work_log_entries ORDER BY id`)).toEqual([
      { id: 1, project_id: 1, note: 'Met the vendor', created_at: '2024-01-05 12:00:00' },
      { id: 2, project_id: 2, note: 'Kickoff', created_at: '2024-01-06 12:00:00' },
    ])
    // An old done task gets a completion date; old text is searchable
    expect((await query(`SELECT completed_at FROM tasks WHERE id = 1`))[0].completed_at).not.toBeNull()
    expect((await searchAll('zebrafish')).map(r => `${r.sourceType}:${r.sourceId}`)).toEqual(['project:1'])
    expect(await query('PRAGMA foreign_key_check')).toEqual([])
  })

  it('ends with every column the app needs', async () => {
    const handle = await emptyDatabase()
    await runMigrations(handle)
    for (const { table, column } of REQUIRED_COLUMNS) expect(await columns(table), `${table}.${column}`).toContain(column)
  })

  it('running again on an up-to-date database changes nothing', async () => {
    const handle = await emptyDatabase()
    await runMigrations(handle)
    await run(`INSERT INTO projects (work_item) VALUES ('Kept')`)
    const schema = await query(`SELECT name, sql FROM sqlite_master ORDER BY name`)
    await runMigrations(handle)
    expect(await query(`SELECT name, sql FROM sqlite_master ORDER BY name`)).toEqual(schema)
    expect((await query(`SELECT work_item FROM projects`)).map(r => r.work_item)).toEqual(['Kept'])
  })

  it('a database missing a needed column (from a trial build) gets it back, data kept', async () => {
    const handle = await emptyDatabase()
    await runMigrations(handle)
    await run(`INSERT INTO notebook_pages (id, title, body) VALUES (1, 'Kept', 'text')`)
    await run(`ALTER TABLE notebook_pages DROP COLUMN template_for`)
    expect(await columns('notebook_pages')).not.toContain('template_for')
    await runMigrations(handle)
    expect(await columns('notebook_pages')).toContain('template_for')
    expect(await query(`SELECT title, body, template_for FROM notebook_pages`)).toEqual([{ title: 'Kept', body: 'text', template_for: '' }])
  })
})
