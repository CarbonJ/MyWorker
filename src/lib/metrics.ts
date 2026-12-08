/**
 * Project metrics — totals and period changes from the dated entries in
 * project_metrics (src/db/metrics.ts). Pure, so it is tested without a database.
 *
 * Entries with the same label (ignoring case and spacing) add up to one
 * metric. The unit is whatever the newest entry used.
 */

import type { ProjectMetric } from '@/types'

/** Units offered when adding a metric; any other text is allowed too. */
export const METRIC_UNITS = ['', '$', '%', 'hrs', 'days'] as const

/** Suggested labels before any have been used. */
export const METRIC_LABEL_SUGGESTIONS = [
  'Participants impacted', 'People presented to', 'Money saved', 'Hours saved', 'Risks closed', 'Controls tested',
]

export function metricKey(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** "1,240", "$85,000", "12%", "6 hrs". */
export function formatMetricValue(value: number, unit: string): string {
  const abs = Math.abs(value).toLocaleString(undefined, { maximumFractionDigits: 2 })
  const sign = value < 0 ? '-' : ''
  if (unit === '$') return `${sign}$${abs}`
  if (unit === '%') return `${sign}${abs}%`
  return unit ? `${sign}${abs} ${unit}` : `${sign}${abs}`
}

/** A change, always signed: "+25", "-$1,000". */
export function formatMetricChange(value: number, unit: string): string {
  return value > 0 ? `+${formatMetricValue(value, unit)}` : formatMetricValue(value, unit)
}

export interface MetricSummary {
  label: string
  unit: string
  total: number
  /** Sum of the entries dated within the period (0 when no period was given) */
  change: number
  /** Entries making up the total */
  count: number
  /** Newest entry's date */
  lastDate: string
}

/**
 * One summary per metric label, most-used first. With `from`/`to` (local
 * YYYY-MM-DD, inclusive), `change` is what was added in that period. Entries
 * dated after `to` are left out of the total, so a report for a past week
 * shows the total as it stood then.
 */
export function summarizeMetrics(metrics: ProjectMetric[], from?: string, to?: string): MetricSummary[] {
  const byKey = new Map<string, MetricSummary>()
  for (const m of metrics) {
    if (to && m.date > to) continue
    const key = metricKey(m.label)
    if (!key) continue
    const s = byKey.get(key) ?? { label: m.label.trim(), unit: m.unit, total: 0, change: 0, count: 0, lastDate: '' }
    s.total += m.value
    s.count++
    if (from && m.date >= from) s.change += m.value
    // The newest entry names the metric and sets its unit
    if (m.date >= s.lastDate) { s.unit = m.unit; s.label = m.label.trim(); s.lastDate = m.date }
    byKey.set(key, s)
  }
  return [...byKey.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
}

/** "Participants impacted: 1,240 (+40)" — the change only when there is one. */
export function metricLine(s: MetricSummary): string {
  const change = s.change !== 0 ? ` (${formatMetricChange(s.change, s.unit)})` : ''
  return `${s.label}: ${formatMetricValue(s.total, s.unit)}${change}`
}
