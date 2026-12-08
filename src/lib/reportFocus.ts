/**
 * Project focus for the Weekly and Monthly reports: each project's Outcome and
 * Business Value, and its metrics (total at the end of the period, with what
 * was added during it). Rendered by ReportProjectFocus.
 */

import type { Project, ProjectMetric } from '@/types'
import { metricLine, summarizeMetrics, type MetricSummary } from '@/lib/metrics'

export interface ReportFocus {
  outcome: string
  businessValue: string
  metrics: MetricSummary[]
}

/** Focus for each project, for a report period (local YYYY-MM-DD, inclusive). */
export function buildReportFocus(projects: Project[], metrics: ProjectMetric[], from: string, to: string): Map<number, ReportFocus> {
  const map = new Map<number, ReportFocus>()
  for (const p of projects) {
    map.set(p.id, {
      outcome: p.outcome,
      businessValue: p.businessValue,
      metrics: summarizeMetrics(metrics.filter(m => m.projectId === p.id), from, to),
    })
  }
  return map
}

/** Ids of projects whose metrics changed in the period. */
export function projectsWithMetricChanges(focus: Map<number, ReportFocus>): number[] {
  return [...focus.entries()].filter(([, f]) => f.metrics.some(m => m.change !== 0)).map(([id]) => id)
}

/** Plain-text lines for the copied report. */
export function focusTextLines(f: ReportFocus | undefined): string[] {
  if (!f) return []
  const lines: string[] = []
  if (f.outcome) lines.push(`Outcome: ${f.outcome}`)
  if (f.businessValue) lines.push(`Business value: ${f.businessValue}`)
  if (f.metrics.length > 0) lines.push(`Metrics: ${f.metrics.map(metricLine).join('; ')}`)
  return lines
}
