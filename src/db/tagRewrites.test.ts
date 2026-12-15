// @vitest-environment happy-dom
/**
 * Tag rename, merge and delete on the real SQLite engine. One rewrite touches
 * tag fields and inline #tags in every kind of record, so it must:
 *   - change only that tag (not a longer tag, a heading, a colour, code or a URL)
 *   - treat case, spaces and hyphens as the same tag
 *   - collapse the duplicate a merge creates in a tag field
 *   - keep updated_at, and change nothing at all when it fails part-way
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import Factory from '@/vendor/wa-sqlite/wa-sqlite-async.mjs'
import * as SQLite from '@/vendor/wa-sqlite/sqlite-api.js'
import { query, run, setDbForTests, type DbHandle } from './index'
import { runMigrations } from './migrations'
import { deleteTag, findSpacedTags, getTagUsage, hyphenateSpacedTags, renameTag } from './tags'
import { mergeTags } from './health'
import { parseTags } from '@/lib/tags'

const wasmBinary = readFileSync(path.resolve(__dirname, '../../public/wa-sqlite-async-2.0.10.wasm'))

async function database() {
  const sqlite = SQLite.Factory(await Factory({ wasmBinary }))
  const db = await sqlite.open_v2(':memory:')
  const handle = { sqlite, db, vfs: null, dirHandle: null } as unknown as DbHandle
  await runMigrations(handle)
  setDbForTests(handle)
  await run('PRAGMA foreign_keys = ON')
}

const OLD = '2026-01-05 08:00:00'

/** Inline uses of #risk-log, written several ways, among things that must not change. */
const TEXT = [
  'Logged #risk-log and #Risk-Log, at line end #risk-log',
  '#risk-log at line start, and #risk-log. with a full stop',
  'Not these: #risk-logs #risk-log-2 #riskier #risk word-#risk-log',
  '# risk-log heading, colour #fff, issue #123',
  'Code `#risk-log` and a link [x](https://example.com/#risk-log)',
  '```\n#risk-log\n```',
].join('\n')

const TEXT_RENAMED = [
  'Logged #risk-register and #risk-register, at line end #risk-register',
  '#risk-register at line start, and #risk-register. with a full stop',
  'Not these: #risk-logs #risk-log-2 #riskier #risk word-#risk-log',
  '# risk-log heading, colour #fff, issue #123',
  'Code `#risk-log` and a link [x](https://example.com/#risk-log)',
  '```\n#risk-log\n```',
].join('\n')

async function seed() {
  await run(`INSERT INTO projects (id, work_item, work_desc, latest_status, tags, updated_at)
             VALUES (1, 'P', ?, 'see #risk-log', '["risk-log","audit"]', ?), (2, 'Q', '', '', '["Risk-Log"]', ?)`, [TEXT, OLD, OLD])
  await run(`INSERT INTO tasks (id, title, project_id, description, notes, tags, updated_at)
             VALUES (1, 'T', 1, ?, '#risk-log', '["audit","risk log"]', ?)`, [TEXT, OLD])
  await run(`INSERT INTO work_log_entries (id, project_id, note) VALUES (1, 1, ?)`, [TEXT])
  await run(`INSERT INTO notebook_pages (id, title, body, updated_at) VALUES (1, 'N', ?, ?)`, [TEXT, OLD])
  await run(`INSERT INTO contacts (id, name, notes, whos_who, tags, updated_at) VALUES (1, 'C', ?, '#risk-log', 'audit, risk log', ?)`, [TEXT, OLD])
  await run(`INSERT INTO journal_entries (id, entry_date, body, updated_at) VALUES (1, '2026-01-02', ?, ?)`, [TEXT, OLD])
}

const texts = async () => [
  (await query(`SELECT work_desc FROM projects WHERE id = 1`))[0].work_desc,
  (await query(`SELECT description FROM tasks WHERE id = 1`))[0].description,
  (await query(`SELECT note FROM work_log_entries WHERE id = 1`))[0].note,
  (await query(`SELECT body FROM notebook_pages WHERE id = 1`))[0].body,
  (await query(`SELECT notes FROM contacts WHERE id = 1`))[0].notes,
  (await query(`SELECT body FROM journal_entries WHERE id = 1`))[0].body,
]
const field = async (table: string, id: number) => parseTags((await query(`SELECT tags FROM ${table} WHERE id = ?`, [id]))[0].tags as string)

beforeEach(async () => {
  await database()
  await seed()
})

describe('renaming a tag', () => {
  it('rewrites exactly that tag inline, in every kind of record', async () => {
    await renameTag('risk-log', 'risk register') // stored hyphenated, in the case typed
    for (const t of await texts()) expect(t).toBe(TEXT_RENAMED)
    expect((await query(`SELECT latest_status FROM projects WHERE id = 1`))[0].latest_status).toBe('see #risk-register')
    expect((await query(`SELECT whos_who FROM contacts WHERE id = 1`))[0].whos_who).toBe('#risk-register')
  })

  it('rewrites tag fields however the tag was stored (case, space, old comma list)', async () => {
    await renameTag('risk log', 'risk-register')
    expect(await field('projects', 1)).toEqual(['risk-register', 'audit'])
    expect(await field('projects', 2)).toEqual(['risk-register'])
    expect(await field('tasks', 1)).toEqual(['audit', 'risk-register'])
    expect(await field('contacts', 1)).toEqual(['audit', 'risk-register'])
  })

  it('keeps updated_at on every record it rewrites', async () => {
    await renameTag('risk-log', 'risk-register')
    for (const table of ['projects', 'tasks', 'notebook_pages', 'contacts', 'journal_entries']) {
      expect((await query(`SELECT updated_at FROM ${table} WHERE id = 1`))[0].updated_at, table).toBe(OLD)
    }
  })

  it('afterwards the old tag is gone and the new one has every use', async () => {
    const before = (await getTagUsage()).find(t => t.key === 'risk-log')!.refs.length
    await renameTag('risk-log', 'risk-register')
    const usage = await getTagUsage()
    expect(usage.find(t => t.key === 'risk-log')).toBeUndefined()
    expect(usage.find(t => t.key === 'risk-register')!.refs.length).toBe(before)
  })

  it('the new name keeps the case it was typed in', async () => {
    await renameTag('risk-log', 'Risk Register')
    expect(await field('projects', 2)).toEqual(['Risk-Register'])
  })

  it('a tag nobody uses changes nothing', async () => {
    expect(await renameTag('nothing-here', 'x')).toBe(0)
    for (const t of await texts()) expect(t).toBe(TEXT)
  })
})

describe('merging tags', () => {
  it('renaming onto an existing tag merges, with no duplicate left in a field', async () => {
    await mergeTags(['risk-log'], 'audit')
    expect(await field('projects', 1)).toEqual(['audit'])
    expect(await field('tasks', 1)).toEqual(['audit'])
    expect(await field('contacts', 1)).toEqual(['audit'])
    expect((await query(`SELECT notes FROM tasks WHERE id = 1`))[0].notes).toBe('#audit')
  })

  it('merging a tag into itself (another spelling) does nothing', async () => {
    expect(await mergeTags(['Risk-Log'], 'risk log')).toBe(0)
    expect(await field('projects', 2)).toEqual(['Risk-Log'])
  })
})

describe('deleting a tag', () => {
  it('removes it from fields and leaves the word in text', async () => {
    await deleteTag('risk-log')
    expect(await field('projects', 1)).toEqual(['audit'])
    expect(await field('projects', 2)).toEqual([])
    expect((await query(`SELECT notes FROM tasks WHERE id = 1`))[0].notes).toBe('risk-log')
    const log = (await query(`SELECT note FROM work_log_entries WHERE id = 1`))[0].note as string
    expect(log.split('\n')[0]).toBe('Logged risk-log and Risk-Log, at line end risk-log')
    expect(log.split('\n').slice(2).join('\n')).toBe(TEXT.split('\n').slice(2).join('\n'))
  })
})

describe('a rewrite that fails part-way', () => {
  it('changes nothing at all', async () => {
    // The journal is rewritten last; make that write fail
    await run(`CREATE TRIGGER fail_journal BEFORE UPDATE OF body ON journal_entries BEGIN SELECT RAISE(ABORT, 'disk full'); END`)
    await expect(renameTag('risk-log', 'risk-register')).rejects.toThrow(/disk full/)
    for (const t of (await texts()).slice(0, 5)) expect(t).toBe(TEXT)
    expect(await field('projects', 1)).toEqual(['risk-log', 'audit'])
  })
})

describe('tidying tag fields stored with spaces', () => {
  it('finds them and stores them hyphenated, leaving text alone', async () => {
    expect(await findSpacedTags()).toEqual(['risk log'])
    await hyphenateSpacedTags()
    expect(await field('tasks', 1)).toEqual(['audit', 'risk-log'])
    expect(await field('contacts', 1)).toEqual(['audit', 'risk-log'])
    expect(await findSpacedTags()).toEqual([])
    for (const t of await texts()) expect(t).toBe(TEXT)
    expect((await query(`SELECT updated_at FROM tasks WHERE id = 1`))[0].updated_at).toBe(OLD)
  })
})
