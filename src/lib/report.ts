/**
 * Reports screen — what a report includes (a preset: fields in order and
 * filters) and the report itself as Markdown, grouped by area. Pure, so it is
 * tested without a database; db/reports.ts stores presets and reports.
 *
 * A draft is rendered live from the current projects plus the comments typed
 * for it; finishing a report stores the Markdown exactly as sent. The output is
 * plain and readable for management: no emoji or colour, RAG as a word.
 */

import type { DropdownOption, Project, ProjectMetric, RagStatus, Task, WorkLogEntry } from '@/types'
import { utcTimestampToLocalDate } from '@/lib/utils'
import { formatYmd, loadReportDateFormat, type DateFormat } from '@/lib/dateFormat'
import { metricLine, summarizeMetrics } from '@/lib/metrics'
import { weekStart, WEEKLY_QUESTIONS, WEEKLY_UPDATE_HEADING } from '@/lib/weeklyUpdate'
import { applyReportFilter, reportDate } from '@/lib/reportTemplate'

export type ReportField =
  | 'outcome' | 'value' | 'status' | 'rag' | 'priority' | 'projectStatus'
  | 'due' | 'latestUpdate' | 'metrics' | 'nextSteps' | 'comments'

/** Every field a preset can include, in the order the picker lists them. */
export const REPORT_FIELDS: { key: ReportField; label: string }[] = [
  { key: 'outcome', label: 'Desired Outcome' },
  { key: 'value', label: 'Value' },
  { key: 'status', label: 'Status' },
  { key: 'rag', label: 'RAG' },
  { key: 'priority', label: 'Priority' },
  { key: 'projectStatus', label: 'Project status' },
  { key: 'due', label: 'Due' },
  { key: 'latestUpdate', label: 'Latest update' },
  { key: 'metrics', label: 'Metrics' },
  { key: 'nextSteps', label: 'Next steps' },
  { key: 'comments', label: 'Comments' },
]

/** The brief layout: Desired Outcome, Value, the latest status, comments. */
export const DEFAULT_FIELDS: ReportField[] = ['outcome', 'value', 'status', 'comments']

/** What a report leaves out (null = no area / status / priority set). New values are included. */
export interface ReportFilters {
  excludedArea: (number | null)[]
  excludedRag: RagStatus[]
  excludedStatus: (number | null)[]
  excludedPriority: (number | null)[]
}

export const NO_FILTERS: ReportFilters = { excludedArea: [], excludedRag: [], excludedStatus: [], excludedPriority: [] }

/** How many open tasks "Next steps" lists. */
const NEXT_STEPS = 5
/** Longest work log text quoted as the latest update. */
const MAX_UPDATE = 200

const FIELD_KEYS = new Set(REPORT_FIELDS.map(f => f.key))

/** A stored field list; unknown keys are dropped, an unreadable one gives the default. */
export function parseFields(json: string): ReportField[] {
  try {
    const v = JSON.parse(json)
    if (Array.isArray(v)) return [...new Set(v.filter((k): k is ReportField => FIELD_KEYS.has(k)))]
  } catch { /* fall through to the default */ }
  return [...DEFAULT_FIELDS]
}

/** A stored filter; anything unreadable counts as "nothing left out". */
export function parseFilters(json: string): ReportFilters {
  let v: Record<string, unknown> = {}
  try { v = JSON.parse(json) ?? {} } catch { /* no filters */ }
  const ids = (x: unknown) => Array.isArray(x) ? x.filter(i => i === null || typeof i === 'number') : []
  return {
    excludedArea: ids(v.excludedArea),
    excludedRag: Array.isArray(v.excludedRag) ? v.excludedRag.filter((r): r is RagStatus => r === 'Red' || r === 'Amber' || r === 'Green') : [],
    excludedStatus: ids(v.excludedStatus),
    excludedPriority: ids(v.excludedPriority),
  }
}

export interface ReportData {
  projects: Project[]
  productAreas: DropdownOption[]
  priorities: DropdownOption[]
  projectStatuses: DropdownOption[]
  tasks: Task[]
  workLog: WorkLogEntry[]
  metrics: ProjectMetric[]
}

/** Active projects the filters keep. */
export function reportProjects(projects: Project[], f: ReportFilters): Project[] {
  const excludedArea = new Set(f.excludedArea)
  return applyReportFilter(
    projects.filter(p => !p.isArchived && !excludedArea.has(p.productAreaId)),
    { excludedRag: new Set(f.excludedRag), excludedStatus: new Set(f.excludedStatus), excludedPriority: new Set(f.excludedPriority) },
  )
}

/** Projects grouped by area (area sort order, "No area" last); each area by priority, then name. */
export function groupByArea(projects: Project[], data: Pick<ReportData, 'productAreas' | 'priorities'>): { label: string; projects: Project[] }[] {
  const rank = new Map(data.priorities.map(p => [p.id, p.sortOrder]))
  const order = (a: Project, b: Project) =>
    (rank.get(a.priorityId ?? -1) ?? Infinity) - (rank.get(b.priorityId ?? -1) ?? Infinity) || a.workItem.localeCompare(b.workItem)
  const groups = [...data.productAreas]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(a => ({ label: a.label, projects: projects.filter(p => p.productAreaId === a.id).sort(order) }))
  const known = new Set(data.productAreas.map(a => a.id))
  groups.push({ label: 'No area', projects: projects.filter(p => p.productAreaId === null || !known.has(p.productAreaId)).sort(order) })
  return groups.filter(g => g.projects.length > 0)
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()
/** Italic, unless the text has its own asterisks or underscores (which would break it). */
const italic = (s: string) => (/[*_]/.test(s) ? s : `*${s}*`)
/** Multi-line text as one paragraph with line breaks kept. */
const paragraph = (s: string) => s.trim().split(/\r?\n/).map(l => l.trimEnd()).join('  \n')

/** The lines one project contributes, as Markdown paragraphs. */
function projectLines(p: Project, fields: ReportField[], comment: string, data: ReportData, date: string, dateFormat: DateFormat): string[] {
  const fmtDate = (iso: string) => formatYmd(iso, dateFormat)
  const label = (opts: DropdownOption[], id: number | null) => opts.find(o => o.id === id)?.label ?? '—'
  const out: string[] = []
  for (const f of fields) {
    switch (f) {
      case 'outcome': out.push(`**Desired Outcome:** ${oneLine(p.outcome) || '—'}`); break
      case 'value': out.push(`**Value:** ${oneLine(p.businessValue) || '—'}`); break
      case 'status': {
        const s = oneLine(p.latestStatus)
        out.push(`**Status:** ${s ? italic(s) : '—'}`)
        break
      }
      case 'rag': out.push(`**RAG:** ${p.ragStatus}`); break
      case 'priority': out.push(`**Priority:** ${label(data.priorities, p.priorityId)}`); break
      case 'projectStatus': out.push(`**Project status:** ${label(data.projectStatuses, p.statusId)}`); break
      case 'due': out.push(`**Due:** ${p.dueDate ? fmtDate(p.dueDate) : '—'}`); break
      case 'latestUpdate': {
        const e = data.workLog.filter(w => w.projectId === p.id && !w.isSystem)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
        if (!e) { out.push('**Latest update:** —'); break }
        let text = oneLine(e.note)
        if (text.length > MAX_UPDATE) text = `${text.slice(0, MAX_UPDATE - 1)}…`
        const day = utcTimestampToLocalDate(e.createdAt)
        out.push(`**Latest update${day ? ` (${fmtDate(day)})` : ''}:** ${text}`)
        break
      }
      case 'metrics': {
        const m = summarizeMetrics(data.metrics.filter(x => x.projectId === p.id), weekStart(date)).map(metricLine).join('; ')
        out.push(`**Metrics:** ${m || '—'}`)
        break
      }
      case 'nextSteps': {
        const open = data.tasks
          .filter(t => t.projectId === p.id && t.status !== 'done')
          .sort((a, b) => (a.status === 'in_progress' ? 0 : 1) - (b.status === 'in_progress' ? 0 : 1)
            || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
          .slice(0, NEXT_STEPS)
        out.push(open.length === 0 ? '**Next steps:** —'
          : `**Next steps:**\n${open.map(t => `- ${oneLine(t.title)}${t.dueDate ? ` (due ${fmtDate(t.dueDate)})` : ''}`).join('\n')}`)
        break
      }
      case 'comments':
        if (comment.trim()) out.push(`**Comments:** ${paragraph(comment)}`)
        break
    }
  }
  return out
}

export interface BuildReportInput {
  title: string
  /** The day the report is for (local YYYY-MM-DD). */
  date: string
  fields: ReportField[]
  filters: ReportFilters
  /** Comments by project id. */
  comments: Record<string, string>
  data: ReportData
  /** Markdown above the projects and below them; left out when empty. */
  intro?: string
  outro?: string
}

/** The report as Markdown. */
export function buildReportMarkdown({ title, date, fields, filters, comments, data, intro = '', outro = '' }: BuildReportInput): string {
  const [y, m, d] = date.split('-').map(Number)
  const parts = [`# ${oneLine(title) || 'Status Report'}`, `_Generated ${reportDate(new Date(y, m - 1, d))}_`]
  if (intro.trim()) parts.push(intro.trim())
  const groups = groupByArea(reportProjects(data.projects, filters), data)
  const dateFormat = loadReportDateFormat()
  if (groups.length === 0) parts.push('_No projects match this report\'s filters._')
  for (const g of groups) {
    parts.push(`## ${g.label}`)
    for (const p of g.projects) {
      parts.push(`### ${oneLine(p.workItem)}`)
      parts.push(...projectLines(p, fields, comments[String(p.id)] ?? '', data, date, dateFormat))
    }
  }
  if (outro.trim()) parts.push(outro.trim())
  return parts.join('\n\n') + '\n'
}

/** The "What changed?" answer of a saved weekly update ('' if it has none). */
export function commentFromWeeklyUpdate(note: string): string {
  if (!note.startsWith(WEEKLY_UPDATE_HEADING)) return ''
  const heading = `**${WEEKLY_QUESTIONS.changed}**`
  const at = note.indexOf(heading)
  if (at < 0) return ''
  const rest = note.slice(at + heading.length)
  const end = rest.search(/\n\n\*\*[^*\n]+\*\*\n/)
  const text = (end < 0 ? rest : rest.slice(0, end)).trim()
  return text === '—' ? '' : text
}

/** Starting comments for a new report: each project's weekly update from the report's week, if any. */
export function initialComments(projects: Project[], workLog: WorkLogEntry[], date: string): Record<string, string> {
  const from = weekStart(date)
  const out: Record<string, string> = {}
  for (const p of projects) {
    const e = workLog
      .filter(w => w.projectId === p.id && w.note.startsWith(WEEKLY_UPDATE_HEADING))
      .filter(w => { const day = utcTimestampToLocalDate(w.createdAt); return !!day && day >= from && day <= date })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
    const text = e ? commentFromWeeklyUpdate(e.note) : ''
    if (text) out[String(p.id)] = text
  }
  return out
}

/** Plain text for the clipboard's text version (pasted where formatting isn't kept). */
export function reportPlainText(markdown: string): string {
  return markdown
    .replace(/^#{1,6} +/gm, '')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1$2')
    .replace(/(^|\s)_([^_\n]+)_(?=\s|$)/g, '$1$2')
    .replace(/ {2}\n/g, '\n')
}
