import { describe, it, expect } from 'vitest'
import type { Project, Task, WorkLogEntry } from '@/types'
import { attentionReasons, attentionScore, buildReviewRows, indexActivity, isReviewDue, lastActivity, ON_HOLD, reasonDetail, reasonLabel } from './projectReview'

const NOW = Date.UTC(2026, 11, 1, 12) // 2026-12-01 12:00 UTC
const TODAY = '2026-12-01'

const project = (over: Partial<Project> = {}): Project => ({
  id: 1, workItem: 'P', workDescription: '', ragStatus: 'Green', priorityId: null, latestStatus: '',
  productAreaId: null, statusId: null, stakeholders: [], tags: [], dueDate: null, isArchived: false,
  archivedAt: null, reviewedAt: null, statusUpdatedAt: null, snoozedUntil: null, outcome: 'Outcome', businessValue: 'Value', weeklyUpdate: false, weeklyUpdateAt: null, createdAt: '2026-01-01 00:00:00', updatedAt: '2026-01-01 00:00:00', ...over,
})
const task = (over: Partial<Task> = {}): Task => ({
  id: 1, projectId: 1, productAreaId: null, title: 'T', description: '', notes: '', status: 'open', priorityId: null,
  tags: [], startDate: null, dueDate: null, createdAt: '2026-01-01 00:00:00', updatedAt: 'x', completedAt: null, preArchiveStatus: null,
  isRecurring: false, waitingOn: '', followUpDate: null, ...over,
})
const log = (createdAt: string, projectId = 1, isSystem = false): WorkLogEntry => ({ id: 1, projectId, note: 'n', createdAt, isSystem })

const kinds = (p: Project, tasks: Task[], logs: WorkLogEntry[]) =>
  attentionReasons(p, indexActivity(tasks, logs), TODAY, NOW).map(r => r.kind)

describe('attention reasons', () => {
  it('is all clear for a recently updated project with a next task', () => {
    expect(kinds(project(), [task()], [log('2026-11-28 09:00:00')])).toEqual([])
  })

  it('flags a quiet project, and one never updated once it is two weeks old', () => {
    expect(kinds(project(), [task()], [log('2026-11-10 09:00:00')])).toEqual(['stale'])
    expect(kinds(project(), [task()], [])).toEqual(['stale'])
    expect(kinds(project({ createdAt: '2026-11-25 09:00:00' }), [task({ createdAt: '2026-11-25 09:00:00' })], [])).toEqual([])
  })

  it('counts status updates, task changes and the app\'s task lines as activity', () => {
    const quiet = [log('2026-11-10 09:00:00')]
    expect(kinds(project({ statusUpdatedAt: '2026-11-28 09:00:00' }), [task()], quiet)).toEqual([])
    expect(kinds(project(), [task(), task({ id: 2, status: 'done', completedAt: '2026-11-29 09:00:00' })], quiet)).toEqual([])
    expect(kinds(project(), [task({ createdAt: '2026-11-27 09:00:00' })], quiet)).toEqual([])
    expect(kinds(project(), [task()], [...quiet, log('2026-11-30 09:00:00', 1, true)])).toEqual([])
  })

  it('counts a linked note being edited as activity, and says so', () => {
    const quiet = [log('2026-11-10 09:00:00')]
    const notes = [{ projectId: 1, at: '2026-11-29 09:00:00' }, { projectId: 2, at: '2026-11-30 09:00:00' }]
    expect(attentionReasons(project(), indexActivity([task()], quiet, notes), TODAY, NOW).map(r => r.kind)).toEqual([])
    expect(lastActivity(project(), indexActivity([task()], quiet, notes))?.source).toBe('linked_note')
    // A note linking to another project doesn't count for this one, nor does an old one
    expect(attentionReasons(project(), indexActivity([task()], quiet, [notes[1]]), TODAY, NOW).map(r => r.kind)).toEqual(['stale'])
    expect(attentionReasons(project(), indexActivity([task()], quiet, [{ projectId: 1, at: '2026-11-01 09:00:00' }]), TODAY, NOW).map(r => r.kind)).toEqual(['stale'])
  })

  it('does not count a review as activity', () => {
    expect(kinds(project({ reviewedAt: '2026-11-30 09:00:00' }), [task()], [log('2026-11-10 09:00:00')])).toEqual(['stale'])
  })

  it('says what the last activity was, using the chosen threshold', () => {
    const p = project({ statusUpdatedAt: '2026-11-20 09:00:00' })
    const activity = indexActivity([task()], [log('2026-11-10 09:00:00')])
    expect(lastActivity(p, activity)?.source).toBe('status')
    expect(attentionReasons(p, activity, TODAY, NOW).map(reasonLabel)).toEqual([])
    expect(attentionReasons(p, activity, TODAY, NOW, 7).map(reasonLabel)).toEqual(['No activity in 11d · last: status update'])
    expect(attentionReasons(project(), indexActivity([], []), TODAY, NOW).map(reasonLabel)).toEqual(['No activity yet', 'No next task'])
  })

  it('flags no next task, ignoring done tasks', () => {
    expect(kinds(project(), [task({ status: 'done' })], [log('2026-11-30 09:00:00')])).toEqual(['no_open_tasks'])
  })

  it('flags overdue tasks and project due dates, most serious first', () => {
    const r = kinds(project({ dueDate: '2026-11-20' }), [task({ dueDate: '2026-11-30' })], [log('2026-11-30 09:00:00')])
    expect(r).toEqual(['overdue', 'overdue_tasks'])
  })

  it('flags a project on the day it is due, not before', () => {
    const logs = [log('2026-11-30 09:00:00')]
    const due = attentionReasons(project({ dueDate: TODAY }), indexActivity([task()], logs), TODAY, NOW)
    expect(due.map(reasonLabel)).toEqual(['Due today'])
    expect(kinds(project({ dueDate: '2026-12-02' }), [task()], logs)).toEqual([])
    expect(kinds(project({ dueDate: '2026-12-20' }), [task()], logs)).toEqual([])
  })

  it('explains each reason, naming the tasks behind it', () => {
    const logs = [log('2026-11-30 09:00:00')]
    const [r] = attentionReasons(project(), indexActivity([task({ title: 'Send memo', dueDate: '2026-11-01' })], logs), TODAY, NOW)
    expect(reasonDetail(r)).toContain('• Send memo')
  })

  it('ranks late work above quiet work, and Red above Green', () => {
    expect(attentionScore([{ kind: 'overdue_tasks', count: 1 }], 'Green')).toBeGreaterThan(attentionScore([{ kind: 'stale', days: 20, last: 'work_log' }], 'Red'))
    expect(attentionScore([{ kind: 'stale', days: 20, last: 'work_log' }], 'Red')).toBeGreaterThan(attentionScore([{ kind: 'stale', days: 20, last: 'work_log' }], 'Green'))
    expect(attentionScore([], 'Red')).toBe(0)
  })
})

describe('review cycle', () => {
  it('is due when never reviewed or reviewed a full cycle ago', () => {
    expect(isReviewDue(null, 7, NOW)).toBe(true)
    expect(isReviewDue('2026-11-28 09:00:00', 7, NOW)).toBe(false)
    expect(isReviewDue('2026-11-24 09:00:00', 7, NOW)).toBe(true)
  })
})

describe('snooze', () => {
  const rows = (p: Project) => buildReviewRows([p], indexActivity([], []), 7, TODAY, NOW)[0]

  it('hides a project until its wake date, then it is back', () => {
    expect(rows(project({ snoozedUntil: '2026-12-08' }))).toMatchObject({ snoozed: true, reviewDue: false })
    expect(rows(project({ snoozedUntil: TODAY }))).toMatchObject({ snoozed: false, reviewDue: true })
  })

  it('keeps an on-hold project out with no end date', () => {
    expect(rows(project({ snoozedUntil: ON_HOLD }))).toMatchObject({ snoozed: true, reviewDue: false })
  })

  it('treats the On hold status as snoozed for as long as the project has it', () => {
    const held = buildReviewRows([project({ statusId: 5 })], indexActivity([], []), 7, TODAY, NOW, 5)[0]
    expect(held).toMatchObject({ snoozed: true, heldByStatus: true, reviewDue: false })
    const other = buildReviewRows([project({ statusId: 4 })], indexActivity([], []), 7, TODAY, NOW, 5)[0]
    expect(other).toMatchObject({ snoozed: false, heldByStatus: false })
  })

  it('still records why it would need attention, for when it wakes', () => {
    expect(rows(project({ snoozedUntil: ON_HOLD })).reasons.map(r => r.kind)).toEqual(['stale', 'no_open_tasks'])
  })
})

describe('waiting on', () => {
  const logs = [log('2026-11-30 09:00:00')]

  it('flags a project when a follow-up has come due', () => {
    const waiting = task({ waitingOn: 'Jane', followUpDate: TODAY })
    expect(attentionReasons(project(), indexActivity([waiting], logs), TODAY, NOW).map(reasonLabel)).toEqual(['1 follow-up due'])
  })

  it('ignores follow-ups still to come, and done tasks', () => {
    expect(kinds(project(), [task({ waitingOn: 'Jane', followUpDate: '2026-12-05' })], logs)).toEqual([])
    expect(kinds(project(), [task(), task({ id: 2, status: 'done', waitingOn: 'Jane', followUpDate: '2026-11-20' })], logs)).toEqual([])
  })
})

describe('project focus and weekly updates', () => {
  const logs = [log('2026-11-30 09:00:00')]

  it('flags a project missing its outcome or business value', () => {
    expect(attentionReasons(project({ outcome: '', businessValue: ' ' }), indexActivity([task()], logs), TODAY, NOW).map(reasonLabel))
      .toEqual(['No outcome or business value'])
    expect(attentionReasons(project({ businessValue: '' }), indexActivity([task()], logs), TODAY, NOW).map(reasonLabel))
      .toEqual(['No business value'])
  })

  it('flags a weekly-update project with no update this week (weeks start Monday)', () => {
    // TODAY is Tuesday 1 Dec 2026; that week started Monday 30 Nov
    expect(kinds(project({ weeklyUpdate: true }), [task()], logs)).toEqual(['weekly_update'])
    expect(kinds(project({ weeklyUpdate: true, weeklyUpdateAt: '2026-11-27 09:00:00' }), [task()], logs)).toEqual(['weekly_update'])
    expect(kinds(project({ weeklyUpdate: true, weeklyUpdateAt: '2026-11-30 15:00:00' }), [task()], logs)).toEqual([])
    expect(kinds(project({ weeklyUpdateAt: null }), [task()], logs)).toEqual([])
  })
})
