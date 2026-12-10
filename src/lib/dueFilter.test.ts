import { describe, it, expect } from 'vitest'
import type { Task } from '@/types'
import { matchesDueMode, parseDueMode } from './dueFilter'

const task = (over: Partial<Task> = {}): Task => ({
  id: 1, projectId: 1, productAreaId: null, title: 'T', description: '', notes: '', status: 'open', priorityId: null,
  tags: [], startDate: null, dueDate: null, createdAt: 'x', updatedAt: 'x', completedAt: null, preArchiveStatus: null,
  isRecurring: false, waitingOn: '', followUpDate: null, ...over,
})
const today = '2026-12-10'

describe('due filter', () => {
  it('reads the URL param', () => {
    expect(parseDueMode('due')).toBe('due')
    expect(parseDueMode('overdue')).toBe('overdue')
    expect(parseDueMode(null)).toBe(null)
    expect(parseDueMode('x')).toBe(null)
  })

  it('due includes today, started tasks and due follow-ups', () => {
    expect(matchesDueMode(task({ dueDate: today }), 'due', today)).toBe(true)
    expect(matchesDueMode(task({ dueDate: '2026-12-09' }), 'due', today)).toBe(true)
    expect(matchesDueMode(task({ startDate: today }), 'due', today)).toBe(true)
    expect(matchesDueMode(task({ waitingOn: 'Jane', followUpDate: today }), 'due', today)).toBe(true)
    expect(matchesDueMode(task({ dueDate: '2026-12-11' }), 'due', today)).toBe(false)
    expect(matchesDueMode(task({ dueDate: today, status: 'done' }), 'due', today)).toBe(false)
  })

  it('overdue is only what is past its date', () => {
    expect(matchesDueMode(task({ dueDate: '2026-12-09' }), 'overdue', today)).toBe(true)
    expect(matchesDueMode(task({ waitingOn: 'Jane', followUpDate: '2026-12-09' }), 'overdue', today)).toBe(true)
    expect(matchesDueMode(task({ dueDate: today }), 'overdue', today)).toBe(false)
    expect(matchesDueMode(task({ startDate: '2026-12-01' }), 'overdue', today)).toBe(false)
    expect(matchesDueMode(task({ waitingOn: 'Jane', followUpDate: today }), 'overdue', today)).toBe(false)
    expect(matchesDueMode(task({ dueDate: '2026-12-09', status: 'done' }), 'overdue', today)).toBe(false)
  })
})
