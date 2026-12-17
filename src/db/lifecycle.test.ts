// @vitest-environment happy-dom
/**
 * Record lifecycles on the real SQLite engine: the Trash (every type, a
 * project with everything that hangs off it, expiry), Mark Complete / Reopen,
 * task status lines in the work log, and the timestamps the Dashboard reads.
 * Search must follow every step (an item in the Trash is not found; a
 * restored one is).
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import Factory from '@/vendor/wa-sqlite/wa-sqlite-async.mjs'
import * as SQLite from '@/vendor/wa-sqlite/sqlite-api.js'
import { query, run, setDbForTests, type DbHandle } from './index'
import { runMigrations } from './migrations'
import { closeProject, createProject, deleteProject, getProjectById, reopenProject, saveWeeklyUpdate, updateProject } from './projects'
import { createTask, deleteTask, getTaskById, logTaskStatusChange, updateTask } from './tasks'
import { addWorkLogEntry, deleteWorkLogEntry, updateWorkLogEntry } from './workLog'
import { addMetric, deleteMetric } from './metrics'
import { createNotebookPage, deleteNotebookPage, getBacklinks, getNotebookPageById, setNotebookPagePinned, setNotebookPageStarred } from './notebook'
import { createContact, deleteContact } from './contacts'
import { saveJournalEntry, getJournalEntry, getJournalDates } from './journal'
import { deleteFromTrash, emptyTrash, getTrashItems, purgeExpiredTrash, restoreFromTrash, TRASH_DAYS } from './trash'
import { searchAll } from './search'

const wasmBinary = readFileSync(path.resolve(__dirname, '../../public/wa-sqlite-async-2.0.10.wasm'))

async function database() {
  const sqlite = SQLite.Factory(await Factory({ wasmBinary }))
  const db = await sqlite.open_v2(':memory:')
  const handle = { sqlite, db, vfs: null, dirHandle: null } as unknown as DbHandle
  await runMigrations(handle)
  setDbForTests(handle)
  await run('PRAGMA foreign_keys = ON')
}

const count = async (table: string) => Number((await query(`SELECT COUNT(*) AS n FROM ${table}`))[0].n)
const found = async (q: string) => (await searchAll(q)).map(r => `${r.sourceType}:${r.sourceId}`).sort()
const trashIdOf = async (title: string) => (await getTrashItems()).find(i => i.title === title)!.id

let projectId: number

beforeEach(async () => {
  await database()
  projectId = await createProject({ workItem: 'Zephyr migration', outcome: 'o', businessValue: 'b' })
})

describe('the Trash', () => {
  it('a project goes with its tasks, log entries and metrics, and comes back whole', async () => {
    const taskId = await createTask({ projectId, title: 'Quokka task', notes: 'n', tags: ['audit'], dueDate: '2026-03-01' })
    const logId = await addWorkLogEntry(projectId, 'Wombat log entry')
    await addMetric({ projectId, label: 'Savings', unit: '$', value: 1200, date: '2026-01-10', workLogId: logId })
    const before = {
      project: await query(`SELECT * FROM projects`), tasks: await query(`SELECT * FROM tasks`),
      logs: await query(`SELECT * FROM work_log_entries`), metrics: await query(`SELECT * FROM project_metrics`),
    }

    await deleteProject(projectId)
    expect([await count('projects'), await count('tasks'), await count('work_log_entries'), await count('project_metrics')]).toEqual([0, 0, 0, 0])
    const [item] = await getTrashItems()
    expect([item.title, item.detail]).toEqual(['Zephyr migration', '1 task · 1 log entry'])
    expect(await found('quokka')).toEqual([])
    expect(await found('wombat')).toEqual([])

    await restoreFromTrash(item.id)
    expect(await query(`SELECT * FROM projects`)).toEqual(before.project)
    expect(await query(`SELECT * FROM tasks`)).toEqual(before.tasks)
    expect(await query(`SELECT * FROM work_log_entries`)).toEqual(before.logs)
    expect(await query(`SELECT * FROM project_metrics`)).toEqual(before.metrics)
    expect(await getTrashItems()).toEqual([])
    expect(await found('quokka')).toEqual([`task:${taskId}`])
    expect(await found('wombat')).toEqual([`work_log:${logId}`])
  })

  it('every other kind of record goes and comes back unchanged', async () => {
    const taskId = await createTask({ projectId, title: 'Lone task' })
    const logId = await addWorkLogEntry(projectId, 'Lone entry')
    const metricId = await addMetric({ projectId, label: 'Hours', unit: 'h', value: 3, date: '2026-01-10' })
    const noteId = await createNotebookPage('Lone note', 'body')
    const contactId = await createContact({ name: 'Lone contact', tags: ['x'] })
    const snapshot = async () => [
      await query(`SELECT * FROM tasks`), await query(`SELECT * FROM work_log_entries`), await query(`SELECT * FROM project_metrics`),
      await query(`SELECT * FROM notebook_pages`), await query(`SELECT * FROM contacts`),
    ]
    const before = await snapshot()
    await deleteTask(taskId)
    await deleteWorkLogEntry(logId)
    await deleteMetric(metricId)
    await deleteNotebookPage(noteId)
    await deleteContact(contactId)
    expect((await getTrashItems()).length).toBe(5)
    for (const item of await getTrashItems()) await restoreFromTrash(item.id)
    expect(await snapshot()).toEqual(before)
  })

  it('a task whose project is gone comes back to the Inbox', async () => {
    const taskId = await createTask({ projectId, title: 'Orphan' })
    await deleteTask(taskId)
    await deleteProject(projectId)
    const note = await restoreFromTrash(await trashIdOf('Orphan'))
    expect(note).toMatch(/Inbox/)
    expect((await getTaskById(taskId))!.projectId).toBeNull()
  })

  it('a log entry or metric whose project is in the Trash waits for the project', async () => {
    await addWorkLogEntry(projectId, 'Entry first')
    const logId = (await query(`SELECT id FROM work_log_entries`))[0].id as number
    await deleteWorkLogEntry(logId)
    await deleteProject(projectId)
    await expect(restoreFromTrash(await trashIdOf('Entry first'))).rejects.toThrow(/Restore the project first/)
    expect((await getTrashItems()).length).toBe(2) // nothing was lost
    await restoreFromTrash(await trashIdOf('Zephyr migration'))
    await restoreFromTrash(await trashIdOf('Entry first'))
    expect(await count('work_log_entries')).toBe(1)
  })

  it('a restored note links again (its backlinks come back)', async () => {
    const noteId = await createNotebookPage('Plan', 'About [[Zephyr migration]]')
    const { rebuildLinks } = await import('./notebook')
    await rebuildLinks(noteId, 'About [[Zephyr migration]]')
    await deleteNotebookPage(noteId)
    expect(await getBacklinks('project', projectId)).toEqual([])
    await restoreFromTrash(await trashIdOf('Plan'))
    expect((await getBacklinks('project', projectId)).map(b => b.pageId)).toEqual([noteId])
  })

  it('only items older than the keep period are purged; deleting one or emptying is explicit', async () => {
    const a = await createTask({ projectId, title: 'Old' })
    const b = await createTask({ projectId, title: 'Recent' })
    const c = await createTask({ projectId, title: 'Third' })
    for (const id of [a, b, c]) await deleteTask(id)
    await run(`UPDATE trash SET deleted_at = datetime('now', ?) WHERE title = 'Old'`, [`-${TRASH_DAYS + 1} days`])
    await run(`UPDATE trash SET deleted_at = datetime('now', ?) WHERE title = 'Recent'`, [`-${TRASH_DAYS - 1} days`])
    await purgeExpiredTrash()
    expect((await getTrashItems()).map(i => i.title).sort()).toEqual(['Recent', 'Third'])
    await deleteFromTrash(await trashIdOf('Third'))
    expect((await getTrashItems()).map(i => i.title)).toEqual(['Recent'])
    await emptyTrash()
    expect(await getTrashItems()).toEqual([])
  })

  it('a deleted id is never reused, so a restore can\'t collide', async () => {
    const id = await createTask({ projectId, title: 'First' })
    await deleteTask(id)
    const next = await createTask({ projectId, title: 'Second' })
    expect(next).toBeGreaterThan(id)
    await restoreFromTrash(await trashIdOf('First'))
    expect((await getTaskById(id))!.title).toBe('First')
  })
})

describe('Mark Complete and Reopen', () => {
  it('closes open tasks with the done status, records when, and Reopen puts everything back', async () => {
    await run(`INSERT INTO dropdown_options (id, type, label, sort_order, is_done) VALUES (900, 'project_status', 'Finished', 99, 1), (901, 'project_status', 'Active', 98, 0)`)
    await updateProject({ id: projectId, statusId: 901 })
    const open = await createTask({ projectId, title: 'Open' })
    const active = await createTask({ projectId, title: 'Active', status: 'in_progress' })
    const done = await createTask({ projectId, title: 'Done', status: 'done' })
    const doneAt = (await getTaskById(done))!.completedAt

    await closeProject(projectId, 'All wrapped up', 900)
    const closed = (await getProjectById(projectId))!
    expect(closed.isArchived).toBe(true)
    expect(closed.statusId).toBe(900)
    expect(closed.archivedAt).not.toBeNull()
    expect((await getTaskById(open))!.status).toBe('done')
    expect((await getTaskById(open))!.completedAt).not.toBeNull()
    expect((await getTaskById(active))!.status).toBe('done')
    expect((await getTaskById(done))!.completedAt).toBe(doneAt)
    expect((await query(`SELECT note, is_system FROM work_log_entries`))).toEqual([{ note: 'All wrapped up', is_system: 0 }])

    await reopenProject(projectId)
    const reopened = (await getProjectById(projectId))!
    expect(reopened.isArchived).toBe(false)
    expect(reopened.archivedAt).toBeNull()
    expect((await getTaskById(open))!.status).toBe('open')
    expect((await getTaskById(open))!.completedAt).toBeNull()
    expect((await getTaskById(active))!.status).toBe('in_progress')
    expect((await getTaskById(done))!.status).toBe('done') // it was done before closing
    expect((await getTaskById(done))!.completedAt).toBe(doneAt)
  })

  it('without a done status the project keeps its status', async () => {
    await run(`INSERT INTO dropdown_options (id, type, label, sort_order) VALUES (902, 'project_status', 'Active', 97)`)
    await updateProject({ id: projectId, statusId: 902 })
    await closeProject(projectId, 'closed', null)
    expect((await getProjectById(projectId))!.statusId).toBe(902)
  })
})

describe('task status lines in the work log', () => {
  it('writes one line per change, only for tasks with a project', async () => {
    const t = { projectId, title: 'Draft memo' }
    expect(await logTaskStatusChange(t, 'open', 'in_progress')).toBe(true)
    expect(await logTaskStatusChange(t, 'in_progress', 'done', ' (next due 2026-02-01)')).toBe(true)
    expect(await logTaskStatusChange(t, 'done', 'open')).toBe(true)
    expect(await logTaskStatusChange(t, 'in_progress', 'open')).toBe(false) // not a milestone
    expect(await logTaskStatusChange(t, 'open', 'open')).toBe(false)
    expect(await logTaskStatusChange({ projectId: null, title: 'Inbox task' }, 'open', 'done')).toBe(false)
    const lines = await query(`SELECT note, is_system FROM work_log_entries ORDER BY id`)
    expect(lines).toEqual([
      { note: '▶ Started: Draft memo', is_system: 1 },
      { note: '✓ Completed: Draft memo (next due 2026-02-01)', is_system: 1 },
      { note: '↩ Reopened: Draft memo', is_system: 1 },
    ])
  })
})

describe('timestamps the Dashboard reads', () => {
  const at = async () => (await query(`SELECT updated_at, status_updated_at, reviewed_at, weekly_update_at FROM projects WHERE id = ?`, [projectId]))[0]
  const reset = () => run(`UPDATE projects SET updated_at = '2026-01-01 00:00:00', status_updated_at = NULL, reviewed_at = NULL WHERE id = ?`, [projectId])

  it('a status comment, RAG or status change is a status update (and a review)', async () => {
    for (const patch of [{ latestStatus: 'Moving' }, { ragStatus: 'Red' as const }, { statusId: null }]) {
      await reset()
      if ('statusId' in patch) await run(`UPDATE projects SET status_id = (SELECT MIN(id) FROM dropdown_options WHERE type = 'project_status') WHERE id = ?`, [projectId])
      await reset()
      await updateProject({ id: projectId, ...patch })
      const t = await at()
      expect(t.status_updated_at, JSON.stringify(patch)).not.toBeNull()
      expect(t.reviewed_at).not.toBeNull()
    }
  })

  it('other edits are edits, not status updates; saving the same status is nothing', async () => {
    await reset()
    await updateProject({ id: projectId, outcome: 'Better outcome' })
    expect((await at()).status_updated_at).toBeNull()
    expect((await at()).updated_at).not.toBe('2026-01-01 00:00:00')
    await reset()
    await updateProject({ id: projectId, latestStatus: (await getProjectById(projectId))!.latestStatus })
    expect((await at()).status_updated_at).toBeNull()
  })

  it('a review, a snooze or a weekly update never counts as an edit', async () => {
    await reset()
    const { markProjectReviewed, setProjectSnooze } = await import('./projects')
    await markProjectReviewed(projectId)
    await setProjectSnooze(projectId, '2026-12-31')
    await saveWeeklyUpdate(projectId, 'Weekly text')
    const t = await at()
    expect(t.updated_at).toBe('2026-01-01 00:00:00')
    expect(t.weekly_update_at).not.toBeNull()
    expect((await query(`SELECT note, is_system FROM work_log_entries`))).toEqual([{ note: 'Weekly text', is_system: 0 }])
  })

  it('a log entry you write counts as a review; an app-written line does not', async () => {
    await reset()
    await addWorkLogEntry(projectId, '✓ Completed: x', true)
    expect((await at()).reviewed_at).toBeNull()
    await addWorkLogEntry(projectId, 'Spoke to legal')
    expect((await at()).reviewed_at).not.toBeNull()
  })

  it('editing a task bumps its updated_at; editing a log entry keeps its date', async () => {
    const id = await createTask({ projectId, title: 'T' })
    await run(`UPDATE tasks SET updated_at = '2026-01-01 00:00:00' WHERE id = ?`, [id])
    await updateTask({ id, title: 'T2' })
    expect((await getTaskById(id))!.updatedAt).not.toBe('2026-01-01 00:00:00')
    const logId = await addWorkLogEntry(projectId, 'first words')
    await run(`UPDATE work_log_entries SET created_at = '2026-01-01 09:00:00' WHERE id = ?`, [logId])
    await updateWorkLogEntry(logId, 'second words')
    expect((await query(`SELECT created_at FROM work_log_entries WHERE id = ?`, [logId]))[0].created_at).toBe('2026-01-01 09:00:00')
    expect(await found('second')).toEqual([`work_log:${logId}`])
    expect(await found('first')).toEqual([])
  })
})

describe('notebook pages', () => {
  it('pinning and starring are not edits: the page keeps its modified date', async () => {
    const id = await createNotebookPage('Scratch pad', 'jot')
    await run(`UPDATE notebook_pages SET updated_at = '2026-01-01 00:00:00' WHERE id = ?`, [id])
    await setNotebookPagePinned(id, true)
    await setNotebookPageStarred(id, true)
    const page = (await getNotebookPageById(id))!
    expect(page.pinned).toBe(true)
    expect(page.starred).toBe(true)
    expect(page.updatedAt).toBe('2026-01-01 00:00:00')
    await setNotebookPagePinned(id, false)
    expect((await getNotebookPageById(id))!.pinned).toBe(false)
  })
})

describe('the Journal', () => {
  it('saves one entry per day, updates it in place, and an emptied day is removed', async () => {
    await saveJournalEntry('2026-02-02', 'Morning')
    await saveJournalEntry('2026-02-02', 'Morning and afternoon')
    expect(await count('journal_entries')).toBe(1)
    expect(await getJournalEntry('2026-02-02')).toBe('Morning and afternoon')
    expect(await found('afternoon')).toHaveLength(1)
    await saveJournalEntry('2026-02-02', '   \n ')
    expect(await count('journal_entries')).toBe(0)
    expect(await found('afternoon')).toEqual([])
  })

  it('lists the days that have an entry, oldest first, for the date picker', async () => {
    await saveJournalEntry('2026-03-10', 'later')
    await saveJournalEntry('2025-12-31', 'earlier')
    await saveJournalEntry('2026-01-05', 'gone')
    await saveJournalEntry('2026-01-05', '')
    expect(await getJournalDates()).toEqual(['2025-12-31', '2026-03-10'])
  })
})
