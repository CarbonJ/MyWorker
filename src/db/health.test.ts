// @vitest-environment happy-dom
/**
 * Data Health on the real SQLite engine: the checks find what they should and
 * nothing else, and each fix changes only what it says — through the Trash for
 * removals, never touching today's or future Journal entries (they hold links
 * to notes not written yet).
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import Factory from '@/vendor/wa-sqlite/wa-sqlite-async.mjs'
import * as SQLite from '@/vendor/wa-sqlite/sqlite-api.js'
import { query, run, setDbForTests, type DbHandle } from './index'
import { runMigrations } from './migrations'
import {
  closeTasksOfArchivedProjects, createNoteForLink, findBrokenLinks, findDoubledQuotes, findDuplicateContacts, findEmptyNotes,
  findOpenTasksInArchivedProjects, findUnusedOptions, repairDoubledQuotesIn, repointLinks, trashNotes, unlinkLinks,
} from './health'
import { getBacklinks } from './notebook'
import { getTrashItems, restoreFromTrash } from './trash'
import { reopenProject } from './projects'
import { localToday } from '@/lib/utils'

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
const TEXT = 'Met about [[Vendr Review]] and [[Vendor Review]]; code `[[Vendr Review]]`.'

beforeEach(async () => {
  await database()
  await run(`INSERT INTO projects (id, work_item, updated_at) VALUES (1, 'Vendor Review', ?)`, [OLD])
  await run(`INSERT INTO tasks (id, title, project_id, notes, updated_at) VALUES (1, 'T', 1, ?, ?)`, [TEXT, OLD])
  await run(`INSERT INTO work_log_entries (id, project_id, note) VALUES (1, 1, ?)`, [TEXT])
  await run(`INSERT INTO journal_entries (id, entry_date, body) VALUES (1, '2026-01-02', ?), (2, ?, ?), (3, '2999-01-01', ?)`,
    [TEXT, localToday(), TEXT, TEXT])
})

describe('broken links', () => {
  it('lists links that point at nothing, with a likely match, ignoring code and today\'s Journal', async () => {
    const broken = await findBrokenLinks()
    expect(broken.map(b => b.name)).toEqual(['Vendr Review'])
    expect(broken[0].suggestion?.name).toBe('Vendor Review')
    expect(broken[0].refs.map(r => `${r.sourceType}:${r.id}`).sort()).toEqual(['journal:1', 'task:1', 'worklog:1'])
  })

  it('repointing fixes past records and leaves today\'s and future Journal entries alone', async () => {
    const changed = await repointLinks('Vendr Review', 'Vendor Review')
    expect(changed).toBe(3)
    const fixed = 'Met about [[Vendor Review]] and [[Vendor Review]]; code `[[Vendr Review]]`.'
    expect((await query(`SELECT notes FROM tasks WHERE id = 1`))[0].notes).toBe(fixed)
    expect((await query(`SELECT body FROM journal_entries WHERE id = 1`))[0].body).toBe(fixed)
    expect((await query(`SELECT body FROM journal_entries WHERE id IN (2, 3) ORDER BY id`)).map(r => r.body)).toEqual([TEXT, TEXT])
    expect((await query(`SELECT updated_at FROM tasks WHERE id = 1`))[0].updated_at).toBe(OLD)
    expect(await findBrokenLinks()).toEqual([])
  })

  it('unlinking leaves the words as plain text', async () => {
    await unlinkLinks('Vendr Review')
    expect((await query(`SELECT note FROM work_log_entries WHERE id = 1`))[0].note)
      .toBe('Met about Vendr Review and [[Vendor Review]]; code `[[Vendr Review]]`.')
    expect((await query(`SELECT body FROM journal_entries WHERE id = 2`))[0].body).toBe(TEXT)
  })

  it('creating the missing note makes the links work, and the note shows them as backlinks', async () => {
    await run(`INSERT INTO notebook_pages (id, title, body) VALUES (5, 'Ideas', 'see [[Vendr Review]]')`)
    const id = await createNoteForLink('Vendr Review')
    expect(await findBrokenLinks()).toEqual([])
    expect((await getBacklinks('page', id)).map(b => b.pageId)).toEqual([5])
  })
})

describe('open tasks in archived projects', () => {
  it('are found, and closing them can be undone by reopening the project', async () => {
    await run(`INSERT INTO tasks (id, title, project_id, status) VALUES (2, 'Added late', 1, 'in_progress'), (3, 'Done', 1, 'done')`)
    await run(`UPDATE projects SET is_archived = 1 WHERE id = 1`)
    const found = await findOpenTasksInArchivedProjects()
    expect(found.map(t => t.id)).toEqual([2, 1])
    await closeTasksOfArchivedProjects(found.map(t => t.id))
    expect(await findOpenTasksInArchivedProjects()).toEqual([])
    await reopenProject(1)
    const statuses = await query(`SELECT id, status FROM tasks ORDER BY id`)
    expect(statuses.map(r => `${r.id}:${r.status}`)).toEqual(['1:open', '2:in_progress', '3:done'])
  })

  it('a task in an active project is never closed by this fix', async () => {
    await closeTasksOfArchivedProjects([1])
    expect((await query(`SELECT status FROM tasks WHERE id = 1`))[0].status).toBe('open')
  })
})

describe('empty notes', () => {
  it('lists empty pages (not the Home page or a template) and moves chosen ones to the Trash', async () => {
    await run(`INSERT INTO notebook_pages (id, title, body, is_home, template_for) VALUES
      (10, 'Empty', '  ', 0, ''), (11, 'Home', '', 1, ''), (12, 'Template', '', 0, 'journal'), (13, 'Linked', '', 0, ''), (14, 'Full', 'x', 0, '')`)
    await run(`INSERT INTO work_log_entries (id, project_id, note) VALUES (2, 1, 'see [[linked]]')`)
    const empty = await findEmptyNotes()
    expect(empty.map(n => `${n.title}:${n.linkedTo}`).sort()).toEqual(['Empty:false', 'Linked:true'])
    await trashNotes([10])
    expect((await query(`SELECT id FROM notebook_pages WHERE id = 10`)).length).toBe(0)
    const [item] = await getTrashItems()
    expect(item.title).toBe('Empty')
    await restoreFromTrash(item.id)
    expect((await query(`SELECT title FROM notebook_pages WHERE id = 10`))[0].title).toBe('Empty')
  })
})

describe('duplicates and unused values', () => {
  it('contacts that differ only by case, spacing or punctuation are grouped', async () => {
    await run(`INSERT INTO contacts (id, name) VALUES (1, 'Dana Lee'), (2, 'dana  lee'), (3, 'Dana-Lee'), (4, 'Dan Lee')`)
    const groups = await findDuplicateContacts()
    expect(groups.length).toBe(1)
    expect(groups[0].contacts.map(c => c.id).sort()).toEqual([1, 2, 3])
  })

  it('unused values leave out used ones, linked areas, and the done and on-hold statuses', async () => {
    await run(`DELETE FROM dropdown_options`) // start from no values (a new database has defaults)
    await run(`INSERT INTO dropdown_options (id, type, label, sort_order, is_done, is_hold) VALUES
      (101, 'priority', 'High', 0, 0, 0), (102, 'priority', 'Unused priority', 1, 0, 0),
      (103, 'product_area', 'Linked Area', 0, 0, 0), (104, 'product_area', 'Unused Area', 1, 0, 0), (105, 'product_area', 'Task Area', 2, 0, 0),
      (106, 'project_status', 'Done', 0, 1, 0), (107, 'project_status', 'On hold', 1, 0, 1), (108, 'project_status', 'Unused status', 2, 0, 0)`)
    await run(`UPDATE projects SET priority_id = 101 WHERE id = 1`)
    await run(`INSERT INTO tasks (id, title, project_id, product_area_id) VALUES (9, 'Area task', NULL, 105)`)
    await run(`INSERT INTO work_log_entries (id, project_id, note) VALUES (3, 1, 'for [[Linked Area]]')`)
    expect((await findUnusedOptions()).map(o => o.label).sort()).toEqual(['Unused Area', 'Unused priority', 'Unused status'])
  })
})

describe('quotes damaged by the line-break bug', () => {
  const DAMAGED = 'Before\n\n> > > > Decision: go\\\n> > with [[Vendor Review]]\n\nAfter'
  const REPAIRED = 'Before\n\n> Decision: go\\\n> with [[Vendor Review]]\n\nAfter'
  const NESTED = '> > deliberately nested, no line break'

  beforeEach(async () => {
    await run(`UPDATE projects SET work_desc = ? WHERE id = 1`, [DAMAGED])
    await run(`UPDATE tasks SET notes = ? WHERE id = 1`, [DAMAGED])
    await run(`UPDATE tasks SET updated_at = ? WHERE id = 1`, [OLD])
    await run(`INSERT INTO notebook_pages (id, title, body, updated_at) VALUES (20, 'Nested', ?, ?), (21, 'Code', ?, ?)`,
      [NESTED, OLD, '```\n> > a\\\n> b\n```', OLD])
    await run(`UPDATE journal_entries SET body = ?`, [DAMAGED])
  })

  it('lists each damaged record with a before / after preview, not today\'s Journal, nested quotes or code', async () => {
    const found = await findDoubledQuotes()
    expect(found.map(f => `${f.ref.sourceType}:${f.ref.id}`).sort()).toEqual(['journal:1', 'project:1', 'task:1'])
    expect(found[0].before).toBe('> > > > Decision: go\\\n> > with [[Vendor Review]]')
    expect(found[0].after).toBe('> Decision: go\\\n> with [[Vendor Review]]')
  })

  it('repairs only the chosen records, keeping their dates and links', async () => {
    expect(await repairDoubledQuotesIn([{ sourceType: 'task', id: 1 }, { sourceType: 'journal', id: 1 }])).toBe(2)
    expect((await query(`SELECT notes, updated_at FROM tasks WHERE id = 1`))[0]).toEqual({ notes: REPAIRED, updated_at: OLD })
    expect((await query(`SELECT body FROM journal_entries WHERE id = 1`))[0].body).toBe(REPAIRED)
    expect((await query(`SELECT work_desc FROM projects WHERE id = 1`))[0].work_desc).toBe(DAMAGED)
    expect((await findDoubledQuotes()).map(f => `${f.ref.sourceType}:${f.ref.id}`)).toEqual(['project:1'])
    expect((await findBrokenLinks()).map(b => b.name)).not.toContain('Vendor Review')
  })

  it('never rewrites today\'s or future Journal entries, even when asked', async () => {
    expect(await repairDoubledQuotesIn([{ sourceType: 'journal', id: 2 }, { sourceType: 'journal', id: 3 }])).toBe(0)
    expect((await query(`SELECT body FROM journal_entries WHERE id IN (2, 3)`)).map(r => r.body)).toEqual([DAMAGED, DAMAGED])
  })

  it('a deliberately nested quote and code are never changed, even if chosen', async () => {
    expect(await repairDoubledQuotesIn([{ sourceType: 'note', id: 20 }, { sourceType: 'note', id: 21 }])).toBe(0)
    expect((await query(`SELECT body FROM notebook_pages WHERE id = 20`))[0].body).toBe(NESTED)
  })

  it('a repair that fails part-way changes nothing', async () => {
    await run(`CREATE TRIGGER fail_journal BEFORE UPDATE OF body ON journal_entries BEGIN SELECT RAISE(ABORT, 'disk full'); END`)
    await expect(repairDoubledQuotesIn([{ sourceType: 'task', id: 1 }, { sourceType: 'journal', id: 1 }])).rejects.toThrow(/disk full/)
    expect((await query(`SELECT notes FROM tasks WHERE id = 1`))[0].notes).toBe(DAMAGED)
  })
})
