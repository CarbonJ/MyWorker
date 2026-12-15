// @vitest-environment happy-dom
/**
 * Renames and link upkeep on the real SQLite engine. Renaming a project,
 * contact, notebook page or area rewrites every [[link]] to it, everywhere the
 * app keeps text; renaming a contact also follows them onto stakeholder lists
 * and "Waiting on". These rewrites touch many records at once, so they must:
 *   - change exactly the links meant (not names inside other words, not code)
 *   - leave every other character of every record alone
 *   - keep each record's updated_at (upkeep is not an edit)
 *   - keep backlinks and "mentioned in" working afterwards
 *   - refuse when the target would be ambiguous
 *   - never touch a finished report (kept exactly as sent)
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import Factory from '@/vendor/wa-sqlite/wa-sqlite-async.mjs'
import * as SQLite from '@/vendor/wa-sqlite/sqlite-api.js'
import { query, run, setDbForTests, type DbHandle } from './index'
import { runMigrations } from './migrations'
import { updateProject, getProjectById } from './projects'
import { updateContact } from './contacts'
import { updateNotebookPage, getBacklinks, rebuildAllLinks } from './notebook'
import { updateDropdownOption } from './dropdownOptions'
import { getMentions, renameWikiLinks } from './links'
import { getTaskById } from './tasks'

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

/** Every text column the app keeps links in, with a link to "Vendor Review" written in several ways. */
const LINKED = [
  'See [[Vendor Review]] today.',
  'Lower case [[vendor review]] and spaced [[ Vendor Review ]].',
  'Not this: [[Vendor Reviews]] or [[Old Vendor Review]] or Vendor Review.',
  'Code `[[Vendor Review]]` and',
  '```\n[[Vendor Review]]\n```',
  'Escaped \\[\\[Vendor Review\\]\\] too.',
].join('\n')

async function seed() {
  await run(`INSERT INTO dropdown_options (id, type, label, sort_order) VALUES (10, 'product_area', 'Third Party', 0)`)
  await run(`INSERT INTO projects (id, work_item, work_desc, latest_status, stakeholders, updated_at)
             VALUES (1, 'Vendor Review', 'Assess vendors', 'On track', '[]', ?),
                    (2, 'Audit Plan', ?, 'Blocked by [[Vendor Review]]', '[{"name":"Dana Lee","role":"Sponsor"},{"name":"dana lee","role":""}]', ?)`,
    [OLD, LINKED, OLD])
  await run(`INSERT INTO tasks (id, title, project_id, description, notes, waiting_on, updated_at)
             VALUES (1, 'Chase vendor', 2, ?, 'Ask [[Dana Lee]]', 'Dana Lee', ?),
                    (2, 'Other', 2, '', '', 'DANA LEE', ?),
                    (3, 'Unrelated', NULL, '', '', 'Dana Leeson', ?)`,
    [LINKED, OLD, OLD, OLD])
  await run(`INSERT INTO work_log_entries (id, project_id, note, created_at) VALUES (1, 2, ?, ?)`, [LINKED, OLD])
  await run(`INSERT INTO notebook_pages (id, title, body, updated_at) VALUES (1, 'Meeting notes', ?, ?), (2, 'Risk Register', 'Mentions [[Third Party]]', ?)`, [LINKED, OLD, OLD])
  await run(`INSERT INTO contacts (id, name, notes, whos_who, updated_at) VALUES (1, 'Dana Lee', ?, '', ?)`, [LINKED, OLD])
  await run(`INSERT INTO journal_entries (id, entry_date, body, updated_at) VALUES (1, '2026-01-02', ?, ?)`, [LINKED, OLD])
  await rebuildAllLinks()
}

/** LINKED after renaming Vendor Review → Supplier Review: only the real links change. */
const RENAMED = [
  'See [[Supplier Review]] today.',
  'Lower case [[Supplier Review]] and spaced [[Supplier Review]].',
  'Not this: [[Vendor Reviews]] or [[Old Vendor Review]] or Vendor Review.',
  'Code `[[Vendor Review]]` and',
  '```\n[[Vendor Review]]\n```',
  'Escaped \\[\\[Supplier Review\\]\\] too.',
].join('\n')

async function allText() {
  return {
    projectDesc: (await query(`SELECT work_desc FROM projects WHERE id = 2`))[0].work_desc,
    projectStatus: (await query(`SELECT latest_status FROM projects WHERE id = 2`))[0].latest_status,
    task: (await query(`SELECT description FROM tasks WHERE id = 1`))[0].description,
    log: (await query(`SELECT note FROM work_log_entries WHERE id = 1`))[0].note,
    note: (await query(`SELECT body FROM notebook_pages WHERE id = 1`))[0].body,
    contact: (await query(`SELECT notes FROM contacts WHERE id = 1`))[0].notes,
    journal: (await query(`SELECT body FROM journal_entries WHERE id = 1`))[0].body,
  }
}

beforeEach(async () => {
  await database()
  await seed()
})

describe('renaming a project', () => {
  it('rewrites exactly its links in every kind of text, nothing else', async () => {
    await updateProject({ id: 1, workItem: 'Supplier Review' })
    const t = await allText()
    for (const key of ['projectDesc', 'task', 'log', 'note', 'contact', 'journal'] as const) {
      expect(t[key], key).toBe(RENAMED)
    }
    expect(t.projectStatus).toBe('Blocked by [[Supplier Review]]')
  })

  it('keeps every other record\'s updated_at (upkeep is not an edit)', async () => {
    await updateProject({ id: 1, workItem: 'Supplier Review' })
    expect((await query(`SELECT updated_at FROM projects WHERE id = 2`))[0].updated_at).toBe(OLD)
    expect((await query(`SELECT updated_at FROM tasks WHERE id = 1`))[0].updated_at).toBe(OLD)
    expect((await query(`SELECT updated_at FROM notebook_pages WHERE id = 1`))[0].updated_at).toBe(OLD)
    expect((await query(`SELECT updated_at FROM contacts WHERE id = 1`))[0].updated_at).toBe(OLD)
    expect((await query(`SELECT updated_at FROM journal_entries WHERE id = 1`))[0].updated_at).toBe(OLD)
  })

  it('keeps backlinks and "mentioned in" pointing at the renamed project', async () => {
    expect((await getBacklinks('project', 1)).map(b => b.pageId)).toEqual([1])
    await updateProject({ id: 1, workItem: 'Supplier Review' })
    expect((await getBacklinks('project', 1)).map(b => b.pageId)).toEqual([1])
    const mentions = await getMentions('Supplier Review')
    expect(mentions.map(m => `${m.sourceType}:${m.id}`).sort())
      .toEqual(['contact:1', 'journal:1', 'project:2', 'task:1', 'worklog:1'])
    expect(await getMentions('Vendor Review')).toEqual([])
  })

  it('a note that already linked to the new name becomes a backlink straight away', async () => {
    await run(`INSERT INTO notebook_pages (id, title, body) VALUES (6, 'Plans', 'Next: [[Supplier Review]]')`)
    await rebuildAllLinks() // as at startup: the link points at nothing yet
    await updateProject({ id: 1, workItem: 'Supplier Review' })
    expect((await getBacklinks('project', 1)).map(b => b.pageId).sort()).toEqual([1, 6])
  })

  it('a change of case only leaves links as written; they still find the project', async () => {
    await updateProject({ id: 1, workItem: 'vendor REVIEW' })
    expect((await allText()).log).toBe(LINKED)
    expect((await getBacklinks('project', 1)).map(b => b.pageId)).toEqual([1])
    expect((await getMentions('vendor REVIEW')).length).toBe(5)
  })

  it('other fields edited at the same time are kept', async () => {
    await updateProject({ id: 1, workItem: 'Supplier Review', latestStatus: 'Renamed', ragStatus: 'Amber' })
    const p = (await getProjectById(1))!
    expect([p.workItem, p.latestStatus, p.ragStatus]).toEqual(['Supplier Review', 'Renamed', 'Amber'])
  })
})

describe('when a rename would be ambiguous, links are left alone', () => {
  it('another record still has the old name', async () => {
    await run(`INSERT INTO contacts (id, name) VALUES (2, 'Vendor Review')`)
    await updateProject({ id: 1, workItem: 'Supplier Review' })
    expect((await allText()).log).toBe(LINKED)
  })

  it('the new name is already taken by something else', async () => {
    await run(`INSERT INTO notebook_pages (id, title, body) VALUES (3, 'Supplier Review', '')`)
    await updateProject({ id: 1, workItem: 'Supplier Review' })
    expect((await allText()).log).toBe(LINKED)
  })

  it('renaming from or to nothing, or from "Untitled", does nothing', async () => {
    expect(await renameWikiLinks('', 'X')).toBe(0)
    expect(await renameWikiLinks('Vendor Review', '  ')).toBe(0)
    await run(`INSERT INTO notebook_pages (id, title, body) VALUES (4, 'Draft', 'see [[Untitled]]')`)
    expect(await renameWikiLinks('Untitled', 'Draft 2')).toBe(0)
    expect((await query(`SELECT body FROM notebook_pages WHERE id = 4`))[0].body).toBe('see [[Untitled]]')
  })
})

describe('renaming a contact', () => {
  it('follows them onto stakeholder lists, "Waiting on" and [[links]]', async () => {
    await updateContact({ id: 1, name: 'Dana Smith' })
    const stakeholders = JSON.parse((await query(`SELECT stakeholders FROM projects WHERE id = 2`))[0].stakeholders as string)
    expect(stakeholders[0]).toEqual({ name: 'Dana Smith', role: 'Sponsor' })
    expect((await getTaskById(1))!.waitingOn).toBe('Dana Smith')
    expect((await getTaskById(2))!.waitingOn).toBe('Dana Smith') // any case
    expect((await getTaskById(3))!.waitingOn).toBe('Dana Leeson') // a longer name is someone else
    expect((await getTaskById(1))!.notes).toBe('Ask [[Dana Smith]]')
  })

  it('stakeholder and waiting-on upkeep keeps updated_at', async () => {
    await updateContact({ id: 1, name: 'Dana Smith' })
    expect((await query(`SELECT updated_at FROM projects WHERE id = 2`))[0].updated_at).toBe(OLD)
    expect((await query(`SELECT updated_at FROM tasks WHERE id IN (1, 2)`)).map(r => r.updated_at)).toEqual([OLD, OLD])
  })

  it('a name saved with stray spaces is trimmed before anything is rewritten', async () => {
    await updateContact({ id: 1, name: '  Dana Lee  ' })
    expect((await query(`SELECT name FROM contacts WHERE id = 1`))[0].name).toBe('Dana Lee')
    expect((await getTaskById(1))!.notes).toBe('Ask [[Dana Lee]]')
  })
})

describe('renaming a notebook page or an area', () => {
  it('a page title change rewrites links to the page', async () => {
    await run(`INSERT INTO notebook_pages (id, title, body) VALUES (5, 'Playbook', '')`)
    await run(`INSERT INTO work_log_entries (id, project_id, note) VALUES (2, 1, 'Follow the [[playbook]]')`)
    await updateNotebookPage(5, 'Vendor Playbook', '')
    expect((await query(`SELECT note FROM work_log_entries WHERE id = 2`))[0].note).toBe('Follow the [[Vendor Playbook]]')
  })

  it('saving a page without changing its title rewrites nothing', async () => {
    await updateNotebookPage(1, 'Meeting notes', LINKED + '\nmore')
    expect((await allText()).log).toBe(LINKED)
  })

  it('an area rename rewrites links to the area and keeps the backlink', async () => {
    expect((await getBacklinks('area', 10)).map(b => b.pageId)).toEqual([2])
    await updateDropdownOption(10, 'Third Parties', 0)
    expect((await query(`SELECT body FROM notebook_pages WHERE id = 2`))[0].body).toBe('Mentions [[Third Parties]]')
    expect((await getBacklinks('area', 10)).map(b => b.pageId)).toEqual([2])
  })

  it('renaming a priority or status (not linkable) rewrites nothing', async () => {
    await run(`INSERT INTO dropdown_options (id, type, label, sort_order) VALUES (20, 'priority', 'Vendor Review', 0)`)
    await run(`DELETE FROM projects WHERE id = 1`) // so the priority is the only "Vendor Review"
    await updateDropdownOption(20, 'Supplier Review', 0)
    expect((await allText()).log).toBe(LINKED)
  })
})

describe('finished reports', () => {
  it('are never rewritten by a rename', async () => {
    const body = 'Status of [[Vendor Review]] #audit'
    await run(`INSERT INTO reports (id, title, report_date, body, finalized_at) VALUES (1, 'Weekly', '2026-01-09', ?, '2026-01-09 10:00:00')`, [body])
    await updateProject({ id: 1, workItem: 'Supplier Review' })
    expect((await query(`SELECT body FROM reports WHERE id = 1`))[0].body).toBe(body)
  })
})
