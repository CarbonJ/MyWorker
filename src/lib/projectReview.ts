/**
 * Project review — what the Dashboard's "Needs attention" list and Weekly
 * Review are built on. Pure, so it is tested without a database.
 *
 * A project needs attention for concrete reasons (overdue, quiet, no next
 * task). Separately, every active project is due for review once per cycle
 * (projects.reviewed_at), which is what makes sure none is forgotten.
 */

import type { Project, RagStatus, Task, WorkLogEntry } from '@/types'
import { fmtDate } from '@/lib/utils'
import { isFollowUpDue } from '@/lib/waiting'

/** No work log entry for this many days counts as quiet. */
export const STALE_DAYS = 14
/** A project due within this many days is flagged. */
export const DUE_SOON_DAYS = 7

export const REVIEW_CYCLE_KEY = 'myworker:review-cycle-days'
export const REVIEW_CYCLE_OPTIONS = [7, 14, 30] as const

export function loadReviewCycleDays(): number {
  try {
    const n = Number(localStorage.getItem(REVIEW_CYCLE_KEY))
    return (REVIEW_CYCLE_OPTIONS as readonly number[]).includes(n) ? n : 7
  } catch {
    return 7
  }
}

export type AttentionReason =
  | { kind: 'overdue'; date: string }
  | { kind: 'overdue_tasks'; count: number }
  | { kind: 'follow_up'; count: number }
  | { kind: 'stale'; days: number | null }
  | { kind: 'no_open_tasks' }
  | { kind: 'due_soon'; date: string; days: number }

// Highest first: how much each reason pushes a project up the list
const WEIGHT: Record<AttentionReason['kind'], number> = {
  overdue: 50, overdue_tasks: 40, follow_up: 35, stale: 30, no_open_tasks: 20, due_soon: 15,
}
const RAG_WEIGHT: Record<RagStatus, number> = { Red: 5, Amber: 2, Green: 0 }

/** Milliseconds for a SQLite UTC timestamp ('YYYY-MM-DD HH:MM:SS'). */
export function utcMs(ts: string): number {
  return new Date(ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`).getTime()
}

export function daysSince(ts: string, now: number): number {
  return Math.max(0, Math.floor((now - utcMs(ts)) / 86_400_000))
}

/** Whole days from local date `from` to `to` (both YYYY-MM-DD). */
function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T12:00:00`).getTime() - new Date(`${from}T12:00:00`).getTime()) / 86_400_000)
}

export function isReviewDue(reviewedAt: string | null, cycleDays: number, now: number): boolean {
  return !reviewedAt || daysSince(reviewedAt, now) >= cycleDays
}

export interface ProjectActivity {
  /** Open and in-progress tasks per project */
  openTasks: Map<number, Task[]>
  /** Newest work log entry per project */
  lastLog: Map<number, WorkLogEntry>
}

export function indexActivity(tasks: Task[], workLog: WorkLogEntry[]): ProjectActivity {
  const openTasks = new Map<number, Task[]>()
  for (const t of tasks) {
    if (t.projectId === null || t.status === 'done') continue
    openTasks.set(t.projectId, [...(openTasks.get(t.projectId) ?? []), t])
  }
  const lastLog = new Map<number, WorkLogEntry>()
  for (const e of workLog) {
    const cur = lastLog.get(e.projectId)
    if (!cur || utcMs(e.createdAt) > utcMs(cur.createdAt)) lastLog.set(e.projectId, e)
  }
  return { openTasks, lastLog }
}

/** Why a project needs attention today, most serious first (empty = all clear). */
export function attentionReasons(p: Project, activity: ProjectActivity, today: string, now: number): AttentionReason[] {
  const reasons: AttentionReason[] = []
  if (p.dueDate && p.dueDate < today) reasons.push({ kind: 'overdue', date: p.dueDate })

  const open = activity.openTasks.get(p.id) ?? []
  const overdueTasks = open.filter(t => t.dueDate && t.dueDate < today).length
  if (overdueTasks > 0) reasons.push({ kind: 'overdue_tasks', count: overdueTasks })

  const followUps = open.filter(t => isFollowUpDue(t, today)).length
  if (followUps > 0) reasons.push({ kind: 'follow_up', count: followUps })

  const last = activity.lastLog.get(p.id)
  if (last) {
    const days = daysSince(last.createdAt, now)
    if (days >= STALE_DAYS) reasons.push({ kind: 'stale', days })
  } else if (daysSince(p.createdAt, now) >= STALE_DAYS) {
    reasons.push({ kind: 'stale', days: null })
  }

  if (open.length === 0) reasons.push({ kind: 'no_open_tasks' })

  if (p.dueDate && p.dueDate >= today) {
    const days = daysBetween(today, p.dueDate)
    if (days <= DUE_SOON_DAYS) reasons.push({ kind: 'due_soon', date: p.dueDate, days })
  }
  return reasons
}

export function attentionScore(reasons: AttentionReason[], rag: RagStatus): number {
  if (reasons.length === 0) return 0
  return reasons.reduce((sum, r) => sum + WEIGHT[r.kind], 0) + RAG_WEIGHT[rag]
}

export function reasonLabel(r: AttentionReason): string {
  switch (r.kind) {
    case 'overdue':       return `Overdue since ${fmtDate(r.date)}`
    case 'overdue_tasks': return `${r.count} overdue task${r.count === 1 ? '' : 's'}`
    case 'follow_up':     return `${r.count} follow-up${r.count === 1 ? '' : 's'} due`
    case 'stale':         return r.days === null ? 'No updates yet' : `No update in ${r.days}d`
    case 'no_open_tasks': return 'No next task'
    case 'due_soon':      return r.days === 0 ? 'Due today' : `Due in ${r.days}d`
  }
}

/** Red for what is late, amber for the rest. */
export function reasonTone(r: AttentionReason): 'red' | 'amber' {
  return r.kind === 'overdue' || r.kind === 'overdue_tasks' ? 'red' : 'amber'
}

/** snoozed_until for "on hold": snoozed with no wake date. */
export const ON_HOLD = '9999-12-31'

/**
 * Snoozed projects aren't flagged or due for review: until their wake date, or
 * for as long as they have the status marked On hold in Settings.
 */
export function isSnoozed(p: Project, today: string, holdStatusId: number | null = null): boolean {
  return (!!p.snoozedUntil && p.snoozedUntil > today) || (holdStatusId !== null && p.statusId === holdStatusId)
}

export function snoozeLabel(until: string): string {
  return until === ON_HOLD ? 'On hold' : `Snoozed until ${fmtDate(until)}`
}

export interface ProjectReviewRow {
  project: Project
  reasons: AttentionReason[]
  score: number
  reviewDue: boolean
  /** Hidden from Needs attention and the review queue until it wakes */
  snoozed: boolean
  /** Snoozed by having the On hold status (wakes when the status changes, not by date) */
  heldByStatus: boolean
  lastLog: WorkLogEntry | undefined
}

export function buildReviewRows(
  projects: Project[], activity: ProjectActivity, cycleDays: number, today: string, now: number,
  /** The project status marked On hold, if any */
  holdStatusId: number | null = null,
): ProjectReviewRow[] {
  return projects.map(project => {
    const reasons = attentionReasons(project, activity, today, now)
    const snoozed = isSnoozed(project, today, holdStatusId)
    const heldByStatus = holdStatusId !== null && project.statusId === holdStatusId
    return {
      project,
      reasons,
      score: attentionScore(reasons, project.ragStatus),
      reviewDue: !snoozed && isReviewDue(project.reviewedAt, cycleDays, now),
      snoozed,
      heldByStatus,
      lastLog: activity.lastLog.get(project.id),
    }
  })
}

/** Most in need first; ties by name. Used for the attention list and the review queue. */
export function byAttention(a: ProjectReviewRow, b: ProjectReviewRow): number {
  return b.score - a.score || a.project.workItem.localeCompare(b.project.workItem, undefined, { sensitivity: 'base' })
}

/** Why a snoozed row is snoozed: the On hold status, or a snooze date. */
export function rowSnoozeLabel(r: ProjectReviewRow, holdStatusLabel: string): string {
  return r.heldByStatus ? `On hold (status "${holdStatusLabel}")` : snoozeLabel(r.project.snoozedUntil ?? ON_HOLD)
}

/** Snoozed rows by wake date; on hold (either kind) last. */
export function bySnoozeEnd(a: ProjectReviewRow, b: ProjectReviewRow): number {
  const end = (r: ProjectReviewRow) => r.heldByStatus ? ON_HOLD : r.project.snoozedUntil ?? ON_HOLD
  return end(a).localeCompare(end(b)) || a.project.workItem.localeCompare(b.project.workItem)
}
