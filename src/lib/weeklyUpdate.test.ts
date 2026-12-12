import { describe, it, expect } from 'vitest'
import type { Project, ProjectMetric, Task, WorkLogEntry } from '@/types'
import { draftWeeklyUpdate, formatWeeklyUpdate, isWeeklyUpdateDue, weekStart, WEEKLY_UPDATE_HEADING } from './weeklyUpdate'

const project = (over: Partial<Project> = {}): Project => ({
  id: 1, workItem: 'P', workDescription: '', ragStatus: 'Amber', priorityId: null, latestStatus: '',
  productAreaId: null, statusId: null, stakeholders: [], tags: [], dueDate: null, isArchived: false,
  archivedAt: null, reviewedAt: null, statusUpdatedAt: null, snoozedUntil: null,
  outcome: 'Fewer late vendor reviews', businessValue: 'Lower third-party risk', weeklyUpdate: true, weeklyUpdateAt: null,
  createdAt: '2026-01-01 00:00:00', updatedAt: '2026-01-01 00:00:00', ...over,
})
const task = (over: Partial<Task> = {}): Task => ({
  id: 1, projectId: 1, productAreaId: null, title: 'T', description: '', notes: '', status: 'open', priorityId: null,
  tags: [], startDate: null, dueDate: null, createdAt: '2026-01-01 00:00:00', updatedAt: 'x', completedAt: null, preArchiveStatus: null,
  isRecurring: false, waitingOn: '', followUpDate: null, ...over,
})
const log = (note: string, createdAt: string, isSystem = false): WorkLogEntry => ({ id: 1, projectId: 1, note, createdAt, isSystem })
const metric = (over: Partial<ProjectMetric> = {}): ProjectMetric => ({
  id: 1, projectId: 1, label: 'People presented to', unit: '', value: 40, date: '2026-12-03', note: '',
  workLogId: null, createdAt: '2026-12-03 09:00:00', ...over,
})

describe('weekly update', () => {
  it('finds the Monday of a week', () => {
    expect(weekStart('2026-12-07')).toBe('2026-12-07') // Monday
    expect(weekStart('2026-12-13')).toBe('2026-12-07') // Sunday
    expect(weekStart('2026-12-01')).toBe('2026-11-30')
    expect(weekStart('2026-12-13', 0)).toBe('2026-12-13') // Sunday start
    expect(weekStart('2026-12-12', 0)).toBe('2026-12-06')
  })

  it('is due once a week for flagged, active projects', () => {
    expect(isWeeklyUpdateDue(project(), '2026-12-08')).toBe(true)
    expect(isWeeklyUpdateDue(project({ weeklyUpdateAt: '2026-12-07 15:00:00' }), '2026-12-08')).toBe(false)
    expect(isWeeklyUpdateDue(project({ weeklyUpdateAt: '2026-12-04 15:00:00' }), '2026-12-08')).toBe(true)
    expect(isWeeklyUpdateDue(project({ weeklyUpdate: false }), '2026-12-08')).toBe(false)
    expect(isWeeklyUpdateDue(project({ isArchived: true }), '2026-12-08')).toBe(false)
  })

  it('drafts the four answers from what changed since the last update', () => {
    const answers = draftWeeklyUpdate({
      project: project({ latestStatus: 'On track', statusUpdatedAt: '2026-12-04 10:00:00', dueDate: '2027-01-15' }),
      workLog: [
        log('Met the vendor team\n\nagreed scope', '2026-12-02 10:00:00'),
        log('Old note', '2026-11-20 10:00:00'),
        log('✓ Completed: Draft', '2026-12-03 10:00:00', true),
        log(`${WEEKLY_UPDATE_HEADING}\n\nlast week`, '2026-12-01 10:00:00'),
      ],
      tasks: [
        task({ id: 1, title: 'Draft', status: 'done', completedAt: '2026-12-03 10:00:00' }),
        task({ id: 2, title: 'Old', status: 'done', completedAt: '2026-11-01 10:00:00' }),
        task({ id: 3, title: 'Later', dueDate: '2026-12-20' }),
        task({ id: 4, title: 'Undated' }),
        task({ id: 5, title: 'Now', status: 'in_progress', dueDate: '2026-12-30' }),
      ],
      metrics: [metric(), metric({ id: 2, value: 5, date: '2026-11-10' })],
      since: '2026-12-01 12:00:00',
    })
    expect(answers.problem).toBe('Fewer late vendor reviews')
    expect(answers.why).toBe('Lower third-party risk')
    expect(answers.changed).toBe([
      '- Status (Amber): On track',
      '- Met the vendor team agreed scope',
      '- Completed: Draft',
      '- +40 People presented to',
    ].join('\n'))
    expect(answers.next).toBe([
      '- In progress: Now (due 12/30/26)',
      '- Later (due 12/20/26)',
      '- Undated',
      '- Project due 01/15/27',
    ].join('\n'))
  })

  it('formats the update with each question as a heading', () => {
    const text = formatWeeklyUpdate({ problem: 'A', why: 'B', changed: '- C', next: '' })
    expect(text).toBe([
      WEEKLY_UPDATE_HEADING,
      '**What problem are we solving?**\nA',
      '**Why does it matter?**\nB',
      '**What changed?**\n- C',
      '**What happens next?**\n—',
    ].join('\n\n'))
  })
})
