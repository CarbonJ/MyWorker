/**
 * The SQLite engine itself, run for real (WASM in Node, in-memory database):
 * it is the expected version and supports everything the app needs.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import Factory from '@/vendor/wa-sqlite/wa-sqlite-async.mjs'
import * as SQLite from '@/vendor/wa-sqlite/sqlite-api.js'
import { exec, type DbHandle } from './index'
import { runMigrations } from './migrations'

const wasm = (file: string) => readFileSync(path.resolve(__dirname, '../../public', file))

async function open() {
  const module = await Factory({ wasmBinary: wasm('wa-sqlite-async-2.0.10.wasm') })
  const sqlite = SQLite.Factory(module)
  const db = await sqlite.open_v2(':memory:')
  const run = (sql: string, params: (number | string | null)[] = []) => exec(sqlite, db, sql, params)
  await run('PRAGMA foreign_keys = ON')
  const handle = { sqlite, db, vfs: null, dirHandle: null } as unknown as DbHandle
  return { run, handle }
}

describe('current SQLite engine', () => {
  it('is SQLite 3.53 with FTS5', async () => {
    const { run } = await open()
    const [row] = await run(`SELECT sqlite_version() AS v, sqlite_compileoption_used('ENABLE_FTS5') AS fts5`)
    expect(row.v).toBe('3.53.0')
    expect(row.fts5).toBe(1)
  })

  it('runs every app migration and full-text search', async () => {
    const { run, handle } = await open()
    await runMigrations(handle)
    expect(Number((await run('PRAGMA user_version'))[0].user_version)).toBeGreaterThanOrEqual(35)
    await run(`INSERT INTO fts_index (content, source_type, source_id, project_id) VALUES ('quarterly reporting review', 'project', 1, 1)`)
    const hits = await run(`SELECT source_id FROM fts_index WHERE fts_index MATCH ?`, ['report*'])
    expect(hits).toEqual([{ source_id: 1 }])
  })
})
