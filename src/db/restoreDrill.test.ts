// @vitest-environment happy-dom
/**
 * Restore drill: what you'd rely on after losing a laptop. A data file
 * written by the app (snapshotUserData, as saved to the folder) is restored
 * into an empty database by the real restore code (restoreFromData) on the
 * real SQLite engine, and must export again identically, table by table and
 * column by column.
 *
 * The fixture fills every column of every backed-up table with a non-empty
 * value, and the test checks that it does, so a column added later without a
 * matching change to the restore code fails here instead of being silently
 * dropped from a restore.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import Factory from '@/vendor/wa-sqlite/wa-sqlite-async.mjs'
import * as SQLite from '@/vendor/wa-sqlite/sqlite-api.js'
import { checkSavedCopies, exec, setDbForTests, snapshotUserData, type DbHandle } from './index'
import { runMigrations } from './migrations'
import { restoreFromData } from './importExport'
import { BACKUP_TABLES } from './backupSchema'

const wasmBinary = readFileSync(path.resolve(__dirname, '../../public/wa-sqlite-async-2.0.10.wasm'))

async function freshDatabase() {
  const sqlite = SQLite.Factory(await Factory({ wasmBinary }))
  const db = await sqlite.open_v2(':memory:')
  const run = (sql: string, params: (number | string | null)[] = []) => exec(sqlite, db, sql, params)
  await run('PRAGMA foreign_keys = ON')
  const handle = { sqlite, db, vfs: null, dirHandle: null } as unknown as DbHandle
  await runMigrations(handle)
  setDbForTests(handle)
  return run
}

type Run = Awaited<ReturnType<typeof freshDatabase>>

/** Some of everything, with every column set to a non-empty value somewhere. */
async function fillWithData(run: Run) {
  await run(`DELETE FROM dropdown_options`)
  await run(`INSERT INTO dropdown_options (id, type, label, sort_order, color, is_done, is_hold) VALUES
    (1, 'priority', 'High', 1, '#e11d48', 0, 0),
    (2, 'product_area', 'Operational Risk', 1, '#2563eb', 0, 0),
    (3, 'project_status', 'In flight', 1, '#16a34a', 0, 0),
    (4, 'project_status', 'Done', 2, '#64748b', 1, 0),
    (5, 'project_status', 'Parked', 3, '#a16207', 0, 1)`)
  await run(`INSERT INTO projects (id, work_item, work_desc, rag_status, priority_id, latest_status, product_area_id,
      status_id, due_date, is_archived, archived_at, reviewed_at, status_updated_at, snoozed_until, stakeholders,
      linked_jiras, tags, outcome, business_value, weekly_update, weekly_update_at, created_at, updated_at) VALUES
    (1, 'Vendor risk refresh', '**Scope:** tier-1 vendors\n\n- [[Ana Silva]] owns it #vendor\n\n![](asset://chart.png?w=40)',
      'Amber', 1, 'Waiting on legal ⏳', 2, 3, '2026-12-31', 0, NULL, '2026-12-08 09:00:00', '2026-12-07 10:00:00',
      '2026-12-20', '["Ana Silva","Bo Chen"]', 'RISK-12', '["vendor","q4"]', 'Fewer vendor incidents',
      'Avoids $1.2M exposure', 1, '2026-12-08 11:00:00', '2026-01-02 08:00:00', '2026-12-08 12:00:00'),
    (2, 'Old audit', '', 'Green', NULL, '', NULL, 4, NULL, 1, '2026-06-30 17:00:00', NULL, NULL, NULL, '[]', '',
      '[]', '', '', 0, NULL, '2025-03-01 08:00:00', '2026-06-30 17:00:00')`)
  await run(`INSERT INTO work_log_entries (id, project_id, note, is_system, created_at) VALUES
    (1, 1, 'Met legal; *next* step is the **DPA** review\n\nline two', 0, '2026-12-08 09:30:00'),
    (2, 1, '✓ Completed: Draft questionnaire', 1, '2026-12-08 10:00:00')`)
  await run(`INSERT INTO tasks (id, project_id, product_area_id, title, description, notes, status, owner, start_date,
      due_date, priority_id, is_recurring, tags, pre_archive_status, completed_at, waiting_on, follow_up_date,
      created_at, updated_at) VALUES
    (1, 1, 2, 'Send questionnaire', 'To all **tier-1** vendors', '- [ ] Acme\n- [x] Globex', 'in_progress', 'me',
      '2026-12-01', '2026-12-12', 1, 1, '["vendor"]', 'open', '2026-12-09 15:00:00', 'Bo Chen', '2026-12-15',
      '2026-12-01 08:00:00', '2026-12-09 15:00:00'),
    (2, NULL, 2, 'Inbox task with no project', '', '', 'open', '', NULL, NULL, NULL, 0, '[]', NULL, NULL, '', NULL,
      '2026-12-02 08:00:00', '2026-12-02 08:00:00')`)
  await run(`INSERT INTO project_metrics (id, project_id, label, unit, value, metric_date, note, work_log_id, created_at) VALUES
    (1, 1, 'Exposure avoided', '$', 1200000.5, '2026-12-08', 'Per finance', 1, '2026-12-08 09:31:00')`)
  await run(`INSERT INTO contacts (id, name, role, group_name, notes, tags, whos_who, created_at, updated_at) VALUES
    (1, 'Ana Silva', 'Legal counsel', 'Legal', 'Prefers email', '["legal"]', 'Signs off DPAs', '2026-01-01 08:00:00', '2026-11-01 08:00:00')`)
  await run(`INSERT INTO notebook_pages (id, title, body, starred, pinned, is_home, template_for, created_at, updated_at) VALUES
    (1, 'Ideas', '# Heading\n\n\u00A0\n\n| a | b |\n| --- | --- |\n| **1** | \`2\` |\n\nEmoji 🚀 and [[Vendor risk refresh]]', 1, 1, 1, 'journal',
      '2026-02-01 08:00:00', '2026-12-01 08:00:00')`)
  await run(`INSERT INTO saved_views (id, page, name, data, created_at) VALUES
    (1, 'prime', 'Red only', '{"rag":["Red"]}', '2026-05-01 08:00:00')`)
  await run(`INSERT INTO journal_entries (id, entry_date, body, created_at, updated_at) VALUES
    (1, '2026-12-08', 'Standup with [[Ana Silva]]\\\n\u00A0', '2026-12-08 08:00:00', '2026-12-08 18:00:00')`)
  await run(`INSERT INTO report_presets (id, name, fields, filters, sort_order, intro, outro, created_at, updated_at) VALUES
    (1, 'Weekly to management', '["outcome","value","status","comments"]', '{"areas":[2],"excludedRag":["Green"]}', 1,
      'Hi team, **this week**:', 'Thanks,\nJ',
      '2026-12-01 08:00:00', '2026-12-02 08:00:00')`)
  await run(`INSERT INTO reports (id, title, report_date, preset_id, fields, filters, comments, intro, outro, body, finalized_at,
      created_at, updated_at) VALUES
    (1, 'Weekly to management', '2026-12-04', 1, '["outcome","value","status","comments"]', '{"areas":[2]}',
      '{"1":"Legal sign-off **Friday**"}', 'Hi team:', 'Thanks', '# Weekly to management\n\n### Vendor risk refresh\n\n**Status:** *On track*',
      '2026-12-04 16:00:00', '2026-12-04 09:00:00', '2026-12-04 16:00:00')`)
  await run(`INSERT INTO trash (id, item_type, item_id, title, payload, deleted_at) VALUES
    (1, 'contact', 7, 'Old contact', '{"contact":{"id":7,"name":"Old contact"}}', '2026-12-05 08:00:00')`)
  localStorage.setItem('myworker:app-name', 'Work Notebook')
}

/** The saved file, as it would be read back from disk. */
async function savedFile() {
  return JSON.parse(JSON.stringify(await snapshotUserData())) as Record<string, unknown>
}

describe('restore drill', () => {
  beforeEach(() => localStorage.clear())

  it('the fixture sets every column of every backed-up table', async () => {
    const run = await freshDatabase()
    await fillWithData(run)
    const unset: string[] = []
    for (const { table } of BACKUP_TABLES) {
      for (const { name } of await run(`PRAGMA table_info(${table})`)) {
        const [row] = await run(`SELECT COUNT(*) AS n FROM ${table} WHERE "${name}" IS NOT NULL AND "${name}" NOT IN ('', 0, '[]')`)
        if (!row.n) unset.push(`${table}.${name}`)
      }
    }
    // A new column? Give it a value in fillWithData and make sure restoreFromData restores it.
    expect(unset).toEqual([])
  })

  it('a saved file restores into an empty database and saves again identically', async () => {
    const run = await freshDatabase()
    await fillWithData(run)
    const file = await savedFile()

    localStorage.clear()
    const restored = await freshDatabase()
    await restoreFromData(file)
    const again = await savedFile()

    for (const { key } of BACKUP_TABLES) expect(again[key], key).toEqual(file[key])
    expect(again.localPrefs).toEqual(file.localPrefs)

    // Derived data is rebuilt: search finds restored text, note links are indexed
    expect(await restored(`SELECT source_type, source_id FROM fts_index WHERE fts_index MATCH 'questionnaire' ORDER BY source_type`))
      .toEqual([{ source_type: 'task', source_id: 1 }, { source_type: 'work_log', source_id: 2 }])
    expect((await restored(`SELECT COUNT(*) AS n FROM notebook_links`))[0].n).toBeGreaterThan(0)
    // New records continue after the restored ids
    await restored(`INSERT INTO projects (work_item) VALUES ('After restore')`)
    expect((await restored(`SELECT id FROM projects WHERE work_item = 'After restore'`))[0].id).toBe(3)
  })

  it('restoring over different data replaces it completely', async () => {
    const run = await freshDatabase()
    await fillWithData(run)
    const file = await savedFile()
    await run(`INSERT INTO contacts (name) VALUES ('Added after the save')`)
    await run(`UPDATE projects SET work_item = 'Renamed after the save' WHERE id = 1`)
    await run(`DELETE FROM journal_entries`)

    await restoreFromData(file)
    const again = await savedFile()
    for (const { key } of BACKUP_TABLES) expect(again[key], key).toEqual(file[key])
  })

  it('a damaged file changes nothing', async () => {
    const run = await freshDatabase()
    await fillWithData(run)
    const before = await savedFile()
    const damaged = { ...before, projects: [{ id: 'not a number' }] }
    await expect(restoreFromData(damaged)).rejects.toThrow()
    const after = await savedFile()
    for (const { key } of BACKUP_TABLES) expect(after[key], key).toEqual(before[key])
  })
})

/** A storage folder: file name → text, with subfolders as nested objects. */
type Tree = { [name: string]: string | Tree }
function fakeFolder(tree: Tree): FileSystemDirectoryHandle {
  const notFound = () => new DOMException('Not found', 'NotFoundError')
  return {
    name: 'folder',
    async getFileHandle(name: string) {
      const text = tree[name]
      if (typeof text !== 'string') throw notFound()
      return { name, async getFile() { return { lastModified: 1, async text() { return text } } } }
    },
    async getDirectoryHandle(name: string) {
      const sub = tree[name]
      if (!sub || typeof sub === 'string') throw notFound()
      return fakeFolder(sub)
    },
    async *values() {
      for (const [name, v] of Object.entries(tree)) yield { kind: typeof v === 'string' ? 'file' : 'directory', name }
    },
  } as unknown as FileSystemDirectoryHandle
}

describe('checking saved copies (Settings → Data)', () => {
  it('reads back the data file and every snapshot, and names a damaged one', async () => {
    const run = await freshDatabase()
    await fillWithData(run)
    const text = JSON.stringify(await snapshotUserData())
    const { getDb } = await import('./index')
    setDbForTests({
      ...getDb(),
      dirHandle: fakeFolder({
        'myworker-data.json': text,
        MyWorkerSnapshots: {
          'myworker-2026-12-09.json': text,
          'myworker-2026-12-08.json': text.slice(0, 500),
          'notes.txt': 'not a snapshot',
        },
      }),
    })
    const results = await checkSavedCopies()
    expect(results.map(r => [r.name, r.ok])).toEqual([
      ['myworker-data.json', true],
      ['myworker-2026-12-09.json', true],
      ['myworker-2026-12-08.json', false],
    ])
    expect(results[0]).toMatchObject({ ok: true, records: 11 })
  })
})
