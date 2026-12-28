// @vitest-environment happy-dom
/**
 * The Projects screen's "newest thing written about a project" and the
 * Dashboard's linked-note activity, on the real SQLite engine: notes come from
 * the link index, mentions from every other record, a record never counts for
 * its own project, and code isn't a link.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import Factory from '@/vendor/wa-sqlite/wa-sqlite-async.mjs'
import * as SQLite from '@/vendor/wa-sqlite/sqlite-api.js'
import { run, setDbForTests, type DbHandle } from './index'
import { runMigrations } from './migrations'
import { rebuildAllLinks } from './notebook'
import { getLinkedNoteTimes, getProjectLinkItems } from './links'
import { getLatestWorkLogPerProject } from './workLog'
import { logItems, newestPerProject } from '@/lib/projectLatest'

const wasmBinary = readFileSync(path.resolve(__dirname, '../../public/wa-sqlite-async-2.0.10.wasm'))

beforeEach(async () => {
  const sqlite = SQLite.Factory(await Factory({ wasmBinary }))
  const db = await sqlite.open_v2(':memory:')
  const handle = { sqlite, db, vfs: null, dirHandle: null } as unknown as DbHandle
  await runMigrations(handle)
  setDbForTests(handle)
  await run(`INSERT INTO projects (id, work_item, work_desc, latest_status, stakeholders) VALUES
    (1, 'Vendor Review', 'Own text links [[Vendor Review]]', '', '[]'),
    (2, 'Audit Plan', '', '', '[]'),
    (3, 'Quiet One', '', '', '[]')`)
  await run(`INSERT INTO work_log_entries (id, project_id, note, is_system, created_at) VALUES
    (1, 1, '## Call\nAgreed dates', 0, '2026-12-01 09:00:00'),
    (2, 1, '▶ Started: x', 1, '2026-12-09 09:00:00'),
    (3, 2, 'Blocked by [[vendor review]] again', 0, '2026-12-03 09:00:00'),
    (4, 1, 'Self link [[Vendor Review]]', 0, '2026-11-01 09:00:00')`)
  await run(`INSERT INTO notebook_pages (id, title, body, created_at, updated_at) VALUES
    (1, 'Vendor meeting', '# Vendor meeting\n\nAttendees for [[Vendor Review]]: **Sam**', '2026-10-01 09:00:00', '2026-12-05 09:00:00'),
    (2, 'Code only', '\`[[Audit Plan]]\`', '2026-10-01 09:00:00', '2026-12-20 09:00:00')`)
  await run(`INSERT INTO journal_entries (id, entry_date, body) VALUES (1, '2026-12-07', 'Talked about\n- [[Audit Plan]] scope')`)
  await rebuildAllLinks()
})

describe('newest entry, note or mention per project', () => {
  it('finds notes from the link index and mentions in other records, never a record of the same project', async () => {
    const items = await getProjectLinkItems()
    const summary = items.map(({ projectId, item }) => [projectId, item.kind, item.kind === 'mention' ? item.sourceType : item.kind === 'note' ? item.title : '', item.kind === 'log' ? '' : item.line])
    expect(summary).toEqual(expect.arrayContaining([
      [1, 'note', 'Vendor meeting', 'Attendees for [[Vendor Review]]: **Sam**'],
      [1, 'mention', 'worklog', 'Blocked by [[vendor review]] again'],
      [2, 'mention', 'journal', '[[Audit Plan]] scope'],
    ]))
    expect(items).toHaveLength(3) // not project 1's own text or log, not a link inside code
  })

  it('picks the newest of the work log, notes and mentions', async () => {
    const latest = newestPerProject([...logItems(await getLatestWorkLogPerProject()), ...await getProjectLinkItems()])
    expect(latest.get(1)?.kind).toBe('note') // note edited 12-05 beats the entry of 12-01 (task lines don't count)
    const two = latest.get(2)
    expect(two?.kind === 'mention' && two.sourceType).toBe('journal') // journal 12-07 beats the entry of 12-03
    expect(latest.has(3)).toBe(false)
  })

  it('dates linked notes by their last edit, for one project or all', async () => {
    expect(await getLinkedNoteTimes()).toEqual([{ projectId: 1, at: '2026-12-05 09:00:00' }])
    expect(await getLinkedNoteTimes(1)).toHaveLength(1)
    expect(await getLinkedNoteTimes(2)).toEqual([])
  })
})
