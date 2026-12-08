import { describe, it, expect } from 'vitest'
import type { Task } from '@/types'
import { byFollowUp, followUpState, isFollowUpBetween, isWaiting } from './waiting'

const task = (over: Partial<Task> = {}): Task => ({
  id: 1, projectId: 1, productAreaId: null, title: 'T', description: '', notes: '', status: 'open', priorityId: null,
  tags: [], startDate: null, dueDate: null, createdAt: 'x', updatedAt: 'x', completedAt: null, preArchiveStatus: null,
  isRecurring: false, waitingOn: '', followUpDate: null, ...over,
})

describe('waiting on', () => {
  it('needs a name and an unfinished task', () => {
    expect(isWaiting(task({ waitingOn: 'Jane' }))).toBe(true)
    expect(isWaiting(task({ waitingOn: '  ' }))).toBe(false)
    expect(isWaiting(task({ waitingOn: 'Jane', status: 'done' }))).toBe(false)
  })

  it('tells whether the follow-up is due', () => {
    const w = (followUpDate: string | null) => task({ waitingOn: 'Jane', followUpDate })
    expect(followUpState(w('2026-11-30'), '2026-12-01')).toBe('overdue')
    expect(followUpState(w('2026-12-01'), '2026-12-01')).toBe('today')
    expect(followUpState(w('2026-12-02'), '2026-12-01')).toBe('later')
    expect(followUpState(w(null), '2026-12-01')).toBe('none')
    expect(followUpState(task({ followUpDate: '2026-11-30' }), '2026-12-01')).toBe('none')
  })

  it('orders by follow-up date, undated last', () => {
    const list = [task({ id: 1, title: 'c' }), task({ id: 2, followUpDate: '2026-12-05' }), task({ id: 3, followUpDate: '2026-12-01' })]
    expect(list.sort(byFollowUp).map(t => t.id)).toEqual([3, 2, 1])
  })

  it('finds follow-ups within a date window, for the upcoming filters', () => {
    const w = (followUpDate: string | null, over: Partial<Task> = {}) => task({ waitingOn: 'Jane', followUpDate, ...over })
    expect(isFollowUpBetween(w('2026-12-03'), '2026-12-01', '2026-12-05')).toBe(true)
    expect(isFollowUpBetween(w('2026-12-05'), '2026-12-01', '2026-12-05')).toBe(true)
    expect(isFollowUpBetween(w('2026-12-06'), '2026-12-01', '2026-12-05')).toBe(false)
    expect(isFollowUpBetween(w(null), '2026-12-01', '2026-12-05')).toBe(false)
    expect(isFollowUpBetween(w('2026-12-03', { status: 'done' }), '2026-12-01', '2026-12-05')).toBe(false)
    expect(isFollowUpBetween(task({ followUpDate: '2026-12-03' }), '2026-12-01', '2026-12-05')).toBe(false)
  })
})
