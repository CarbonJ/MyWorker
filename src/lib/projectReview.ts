/**
 * Project review — what the Dashboard's "Needs attention" list and Weekly
 * Review are built on. Pure, so it is tested without a database.
 *
 * A project needs attention for concrete reasons (overdue, quiet, no next
 * task). Separately, every active project is due for review once per cycle
 * (projects.reviewed_at), which is what makes sure none is forgotten.
 *
 * "Quiet" means no activity: no work log entry (the app's task Started /
 * Completed lines included), no status update (status comment, RAG or project
 * status — projects.status_updated_at), and no task added or completed. A
 * review on its own is not activity: a project looked at every week that never
 * moves is still flagged.
 */

import type { Project, RagStatus, Task, WorkLogEntry } from '@/types'
import { fmtDate } from '@/lib/utils'
import { isFollowUpDue } from '@/lib/waiting'
import { isWeeklyUpdateDue } from '@/lib/weeklyUpdate'

/** No activity for this many days counts as quiet (default; set on the Dashboard). */
export const STALE_DAYS = 14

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

export const QUIET_DAYS_KEY = 'myworker:quiet-days'
export const QUIET_DAYS_OPTIONS = [7, 14, 21, 30] as const

export function loadQuietDays(): number {
  try {
    const n = Number(localStorage.getItem(QUIET_DAYS_KEY))
    return (QUIET_DAYS_OPTIONS as readonly number[]).includes(n) ? n : STALE_DAYS
  } catch {
    return STALE_DAYS
  }
}

export type AttentionReason =
  | { kind: 'overdue'; date: string }
  /** `titles`: the tasks, for the chip's explanation */
  | { kind: 'overdue_tasks'; count: number; titles?: string[] }
  | { kind: 'follow_up'; count: number; titles?: string[] }
  /** `last` is what the newest activity was; null when there has been none since the project was created. */
  | { kind: 'stale'; days: number; last: ActivitySource | null }
  | { kind: 'no_open_tasks' }
  /** The project's own due date is today (a future due date is not a reason on its own) */
  | { kind: 'due_today'; date: string }
  /** Outcome or Business Value not filled in */
  | { kind: 'no_focus'; missing: ('outcome' | 'business_value')[] }
  | { kind: 'weekly_update' }

// Highest first: how much each reason pushes a project up the list
const WEIGHT: Record<AttentionReason['kind'], number> = {
  overdue: 50, overdue_tasks: 40, follow_up: 35, weekly_update: 32, stale: 30, no_focus: 25, no_open_tasks: 20, due_today: 45,
}
const RAG_WEIGHT: Record<RagStatus, number> = { Red: 5, Amber: 2, Green: 0 }

/** Milliseconds for a SQLite UTC timestamp ('YYYY-MM-DD HH:MM:SS'). */
export function utcMs(ts: string): number {
  return new Date(ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`).getTime()
}

export function daysSince(ts: string, now: number): number {
  return Math.max(0, Math.floor((now - utcMs(ts)) / 86_400_000))
}

export function isReviewDue(reviewedAt: string | null, cycleDays: number, now: number): boolean {
  return !reviewedAt || daysSince(reviewedAt, now) >= cycleDays
}

export type ActivitySource = 'work_log' | 'task_update' | 'status' | 'task_added' | 'task_completed' | 'linked_note'

export interface Activity {
  /** UTC timestamp of the activity */
  at: string
  source: ActivitySource
}

export interface ProjectActivity {
  /** Open and in-progress tasks per project */
  openTasks: Map<number, Task[]>
  /** Newest user-written work log entry per project */
  lastLog: Map<number, WorkLogEntry>
  /** Newest work log entry or task added/completed per project (status updates are on the project) */
  lastEvent: Map<number, Activity>
}

/**
 * `linkedNotes`: notebook pages linking to a project, dated by their last edit —
 * meeting notes and the like count as work on the project.
 */
export function indexActivity(tasks: Task[], workLog: WorkLogEntry[], linkedNotes: { projectId: number; at: string }[] = []): ProjectActivity {
  const openTasks = new Map<number, Task[]>()
  const lastEvent = new Map<number, Activity>()
  const note = (projectId: number, at: string | null, source: ActivitySource) => {
    if (!at || Number.isNaN(utcMs(at))) return
    const cur = lastEvent.get(projectId)
    if (!cur || utcMs(at) > utcMs(cur.at)) lastEvent.set(projectId, { at, source })
  }
  for (const t of tasks) {
    if (t.projectId === null) continue
    note(t.projectId, t.createdAt, 'task_added')
    note(t.projectId, t.completedAt, 'task_completed')
    if (t.status !== 'done') openTasks.set(t.projectId, [...(openTasks.get(t.projectId) ?? []), t])
  }
  const lastLog = new Map<number, WorkLogEntry>()
  for (const e of workLog) {
    note(e.projectId, e.createdAt, e.isSystem ? 'task_update' : 'work_log')
    if (e.isSystem) continue
    const cur = lastLog.get(e.projectId)
    if (!cur || utcMs(e.createdAt) > utcMs(cur.createdAt)) lastLog.set(e.projectId, e)
  }
  for (const n of linkedNotes) note(n.projectId, n.at, 'linked_note')
  return { openTasks, lastLog, lastEvent }
}

/** The project's newest activity, or null when there has been none since it was created. */
export function lastActivity(p: Project, activity: ProjectActivity): Activity | null {
  const event = activity.lastEvent.get(p.id) ?? null
  if (!p.statusUpdatedAt) return event
  return event && utcMs(event.at) > utcMs(p.statusUpdatedAt) ? event : { at: p.statusUpdatedAt, source: 'status' }
}

/** Whole days since the project's last activity (since it was created, when there has been none). */
export function quietDays(p: Project, activity: ProjectActivity, now: number): number {
  return daysSince(lastActivity(p, activity)?.at ?? p.createdAt, now)
}

export function activityLabel(source: ActivitySource): string {
  switch (source) {
    case 'work_log':       return 'work log entry'
    case 'task_update':    return 'task update'
    case 'status':         return 'status update'
    case 'task_added':     return 'task added'
    case 'task_completed': return 'task completed'
    case 'linked_note':    return 'linked note edited'
  }
}

/** Which of Outcome and Business Value the project is missing (every project should have both). */
export function missingFocus(p: Project): ('outcome' | 'business_value')[] {
  const missing: ('outcome' | 'business_value')[] = []
  if (!p.outcome.trim()) missing.push('outcome')
  if (!p.businessValue.trim()) missing.push('business_value')
  return missing
}

/** Why a project needs attention today, most serious first (empty = all clear). */
export function attentionReasons(
  p: Project, activity: ProjectActivity, today: string, now: number, quietAfter = STALE_DAYS,
): AttentionReason[] {
  const reasons: AttentionReason[] = []
  if (p.dueDate && p.dueDate < today) reasons.push({ kind: 'overdue', date: p.dueDate })

  const open = activity.openTasks.get(p.id) ?? []
  const overdueTasks = open.filter(t => t.dueDate && t.dueDate < today)
  if (overdueTasks.length > 0) reasons.push({ kind: 'overdue_tasks', count: overdueTasks.length, titles: overdueTasks.map(t => t.title) })

  const followUps = open.filter(t => isFollowUpDue(t, today))
  if (followUps.length > 0) reasons.push({ kind: 'follow_up', count: followUps.length, titles: followUps.map(t => t.title) })

  const days = quietDays(p, activity, now)
  if (days >= quietAfter) reasons.push({ kind: 'stale', days, last: lastActivity(p, activity)?.source ?? null })

  if (open.length === 0) reasons.push({ kind: 'no_open_tasks' })

  if (p.dueDate === today) reasons.push({ kind: 'due_today', date: p.dueDate })

  if (isWeeklyUpdateDue(p, today)) reasons.push({ kind: 'weekly_update' })

  const missing = missingFocus(p)
  if (missing.length > 0) reasons.push({ kind: 'no_focus', missing })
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
    case 'stale':         return r.last === null ? 'No activity yet' : `No activity in ${r.days}d · last: ${activityLabel(r.last)}`
    case 'no_open_tasks': return 'No next task'
    case 'due_today':     return 'Due today'
    case 'weekly_update': return 'Weekly update due'
    case 'no_focus':      return r.missing.length === 2 ? 'No outcome or business value' : r.missing[0] === 'outcome' ? 'No outcome' : 'No business value'
  }
}

/**
 * What the chip means and what clears it — shown when hovering the chip, so a
 * flag is never a mystery. Marking a project reviewed never clears a reason.
 */
export function reasonDetail(r: AttentionReason, quietAfter = STALE_DAYS): string {
  const list = (titles?: string[]) => titles?.length ? `\n${titles.map(t => `• ${t}`).join('\n')}` : ''
  switch (r.kind) {
    case 'overdue':       return `The project's due date (${fmtDate(r.date)}) has passed. Clears when you move the due date or mark the project complete.`
    case 'overdue_tasks': return `Open tasks past their due date — clears when each is done or given a new due date:${list(r.titles)}`
    case 'follow_up':     return `Tasks waiting on someone whose follow-up date has arrived — clears when you change the follow-up date, stop waiting or finish the task:${list(r.titles)}`
    case 'stale':         return `No work log entry, linked note, status update, or task added or completed in the last ${quietAfter} days (the "Quiet after" setting). Clears with any of those; marking reviewed does not count.`
    case 'no_open_tasks': return 'No open or in-progress task. Clears when the project has a next task.'
    case 'due_today':     return 'The project itself is due today. Clears tomorrow (then it shows as overdue unless you move the date or mark it complete).'
    case 'weekly_update': return 'This project is flagged for a weekly update and none has been saved this week. Clears when you save one (Project Detail → Weekly update).'
    case 'no_focus':      return 'Every project should have an Outcome and a Business value. Clears when both are filled in.'
  }
}

/** Red for what is late, amber for the rest. */
export function reasonTone(r: AttentionReason): 'red' | 'amber' {
  return r.kind === 'overdue' || r.kind === 'overdue_tasks' || r.kind === 'due_today' ? 'red' : 'amber'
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
  quietAfter = STALE_DAYS,
): ProjectReviewRow[] {
  return projects.map(project => {
    const reasons = attentionReasons(project, activity, today, now, quietAfter)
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
