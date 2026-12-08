/**
 * Waiting on someone else — a task with tasks.waiting_on set (a contact name)
 * and usually a follow-up date to chase it. Pure helpers shared by the task
 * rows, Calendar, Dashboard and Contacts.
 */

import type { Task } from '@/types'
import { fmtDate } from '@/lib/utils'

/** Open (not done) and waiting on someone. */
export function isWaiting(t: Task): boolean {
  return t.status !== 'done' && t.waitingOn.trim() !== ''
}

export type FollowUpState = 'none' | 'later' | 'today' | 'overdue'

export function followUpState(t: Task, today: string): FollowUpState {
  if (!isWaiting(t) || !t.followUpDate) return 'none'
  if (t.followUpDate < today) return 'overdue'
  return t.followUpDate === today ? 'today' : 'later'
}

/** A waiting task whose follow-up day has come. */
export function isFollowUpDue(t: Task, today: string): boolean {
  const s = followUpState(t, today)
  return s === 'today' || s === 'overdue'
}

/** A waiting task whose follow-up falls between two local dates (inclusive) — the Projects upcoming filters. */
export function isFollowUpBetween(t: Task, from: string, to: string): boolean {
  return isWaiting(t) && !!t.followUpDate && t.followUpDate >= from && t.followUpDate <= to
}

/** "Jane Smith · follow up Dec 5" */
export function waitingLabel(t: Task): string {
  return t.followUpDate ? `${t.waitingOn} · follow up ${fmtDate(t.followUpDate)}` : t.waitingOn
}

/** Waiting tasks in chase order: due follow-ups first (oldest first), then by date, undated last. */
export function byFollowUp(a: Task, b: Task): number {
  return (a.followUpDate ?? '9999-99-99').localeCompare(b.followUpDate ?? '9999-99-99') || a.title.localeCompare(b.title)
}
