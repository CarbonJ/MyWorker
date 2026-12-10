/**
 * The Projects screen's Due/Overdue filter (?filter=due | ?filter=overdue).
 * "Due" is anything that needs attention today or earlier: a due date, a start
 * date that has arrived, or a follow-up whose day has come. "Overdue" is only
 * what is past its date: a due date or follow-up before today.
 */

import type { Task } from '@/types'
import { followUpState, isFollowUpDue } from '@/lib/waiting'

export type DueMode = 'due' | 'overdue'

export function parseDueMode(param: string | null): DueMode | null {
  return param === 'due' || param === 'overdue' ? param : null
}

/** An open task that belongs in the given filter. */
export function matchesDueMode(t: Task, mode: DueMode, today: string): boolean {
  if (t.status === 'done') return false
  if (mode === 'overdue') return (!!t.dueDate && t.dueDate < today) || followUpState(t, today) === 'overdue'
  return (!!t.dueDate && t.dueDate <= today) || (!!t.startDate && t.startDate <= today) || isFollowUpDue(t, today)
}
