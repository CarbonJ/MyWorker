/**
 * Weekly update — the four questions some projects are reported on each week,
 * drafted from what the app already knows. Pure, so it is tested without a
 * database.
 *
 *   What problem are we solving?  ← the project's Outcome
 *   Why does it matter?           ← its Business Value
 *   What changed?                 ← work log entries, completed tasks, metrics
 *                                   and status changes since the last update
 *   What happens next?            ← open tasks, in progress first, then by due date
 *
 * A project with weeklyUpdate set is due for one each week (Monday to Sunday, or Sunday to Saturday if set)
 * until weeklyUpdateAt falls in the current week.
 */

import type { Project, ProjectMetric, Task, WorkLogEntry } from '@/types'
import { fmtDate, toLocalDateString, utcTimestampToLocalDate } from '@/lib/utils'
import { formatMetricChange } from '@/lib/metrics'
import { loadWeekStartDay, startOfWeek, type WeekStartDay } from '@/lib/week'

export const WEEKLY_QUESTIONS = {
  problem: 'What problem are we solving?',
  why: 'Why does it matter?',
  changed: 'What changed?',
  next: 'What happens next?',
} as const

export type WeeklyAnswers = Record<keyof typeof WEEKLY_QUESTIONS, string>

/** The heading every saved weekly update starts with. */
export const WEEKLY_UPDATE_HEADING = '**Weekly update**'

/** How many open tasks "What happens next?" lists. */
const NEXT_TASKS = 5
/** Longest work log line quoted under "What changed?". */
const MAX_LINE = 200

/** First day (Monday, or Sunday if set) of the week containing `day` (local YYYY-MM-DD). */
export function weekStart(day: string, startDay: WeekStartDay = loadWeekStartDay()): string {
  return toLocalDateString(startOfWeek(new Date(`${day}T12:00:00`), startDay))
}

export function isWeeklyUpdateDue(p: Project, today: string): boolean {
  if (!p.weeklyUpdate || p.isArchived) return false
  const last = utcTimestampToLocalDate(p.weeklyUpdateAt)
  return !last || last < weekStart(today)
}

/**
 * Where "What changed?" starts: the last weekly update, or 7 days before
 * `now` when there has been none (UTC timestamp, like the database's).
 */
export function changesSince(p: Project, now: number): string {
  if (p.weeklyUpdateAt) return p.weeklyUpdateAt
  return new Date(now - 7 * 86_400_000).toISOString().slice(0, 19).replace('T', ' ')
}

/** Milliseconds for a SQLite UTC timestamp ('YYYY-MM-DD HH:MM:SS'). */
function utcMs(ts: string): number {
  return new Date(ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`).getTime()
}

function oneLine(text: string): string {
  const flat = text.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\s+/g, ' ').trim()
  return flat.length > MAX_LINE ? `${flat.slice(0, MAX_LINE - 1).trimEnd()}…` : flat
}

export interface WeeklyDraftInput {
  project: Project
  workLog: WorkLogEntry[]
  tasks: Task[]
  metrics: ProjectMetric[]
  /** UTC timestamp — see changesSince() */
  since: string
}

export function draftWeeklyUpdate({ project, workLog, tasks, metrics, since }: WeeklyDraftInput): WeeklyAnswers {
  const sinceMs = utcMs(since)
  const sinceDay = utcTimestampToLocalDate(since) ?? ''
  const after = (ts: string | null) => !!ts && utcMs(ts) > sinceMs

  const changed: string[] = []
  if (after(project.statusUpdatedAt) && project.latestStatus.trim()) {
    changed.push(`Status (${project.ragStatus}): ${oneLine(project.latestStatus)}`)
  }
  for (const e of [...workLog].sort((a, b) => utcMs(a.createdAt) - utcMs(b.createdAt))) {
    // Task Started/Completed lines are covered by the completed tasks below
    if (e.isSystem || !after(e.createdAt)) continue
    if (e.note.trimStart().startsWith(WEEKLY_UPDATE_HEADING)) continue
    const line = oneLine(e.note)
    if (line) changed.push(line)
  }
  for (const t of tasks) {
    if (t.status === 'done' && after(t.completedAt)) changed.push(`Completed: ${t.title}`)
  }
  for (const m of [...metrics].sort((a, b) => a.date.localeCompare(b.date))) {
    if (m.date >= sinceDay) changed.push(`${formatMetricChange(m.value, m.unit)} ${m.label}${m.note ? ` — ${oneLine(m.note)}` : ''}`)
  }

  const open = tasks
    .filter(t => t.status !== 'done')
    .sort((a, b) =>
      (a.status === 'in_progress' ? 0 : 1) - (b.status === 'in_progress' ? 0 : 1) ||
      (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31') ||
      a.title.localeCompare(b.title))
  const next = open.slice(0, NEXT_TASKS).map(t => {
    const due = t.dueDate ? ` (due ${fmtDate(t.dueDate)})` : ''
    return `${t.status === 'in_progress' ? 'In progress: ' : ''}${t.title}${due}`
  })
  if (project.dueDate) next.push(`Project due ${fmtDate(project.dueDate)}`)

  const bullets = (lines: string[]) => lines.map(l => `- ${l}`).join('\n')
  return {
    problem: project.outcome,
    why: project.businessValue,
    changed: bullets(changed),
    next: bullets(next),
  }
}

/** The update as Markdown, for the work log and the clipboard. */
export function formatWeeklyUpdate(answers: WeeklyAnswers): string {
  const parts = [WEEKLY_UPDATE_HEADING]
  for (const key of Object.keys(WEEKLY_QUESTIONS) as (keyof WeeklyAnswers)[]) {
    parts.push(`**${WEEKLY_QUESTIONS[key]}**\n${answers[key].trim() || '—'}`)
  }
  return parts.join('\n\n')
}
