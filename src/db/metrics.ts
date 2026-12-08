/**
 * Project metrics — dated numbers recorded against a project ("+25
 * participants impacted"). Totals and period changes are worked out in
 * src/lib/metrics.ts.
 */

import { query, insert, run } from './index'
import { moveToTrash } from './trash'
import type { ProjectMetric } from '@/types'

function rowToMetric(row: Record<string, unknown>): ProjectMetric {
  return {
    id: row.id as number,
    projectId: row.project_id as number,
    label: row.label as string,
    unit: (row.unit as string | null) ?? '',
    value: Number(row.value),
    date: row.metric_date as string,
    note: (row.note as string | null) ?? '',
    workLogId: (row.work_log_id as number | null) ?? null,
    createdAt: row.created_at as string,
  }
}

/** A project's metrics, newest first. */
export async function getMetricsByProject(projectId: number): Promise<ProjectMetric[]> {
  const rows = await query(
    `SELECT * FROM project_metrics WHERE project_id = ? ORDER BY metric_date DESC, id DESC`, [projectId])
  return rows.map(rowToMetric)
}

/** Every metric, newest first (Dashboard, reports, Markdown copy). */
export async function getAllMetrics(): Promise<ProjectMetric[]> {
  const rows = await query(`SELECT * FROM project_metrics ORDER BY metric_date DESC, id DESC`)
  return rows.map(rowToMetric)
}

/** Labels already used anywhere, with the unit last used for each — for suggestions. */
export async function getMetricLabels(): Promise<{ label: string; unit: string }[]> {
  const rows = await query(`
    SELECT label, unit FROM project_metrics m
    WHERE id = (SELECT MAX(id) FROM project_metrics WHERE label = m.label COLLATE NOCASE)
    ORDER BY label COLLATE NOCASE`)
  return rows.map(r => ({ label: r.label as string, unit: (r.unit as string) ?? '' }))
}

export interface MetricInput {
  projectId: number
  label: string
  unit: string
  value: number
  date: string
  note?: string
  workLogId?: number | null
}

export async function addMetric(input: MetricInput): Promise<number> {
  return insert(
    `INSERT INTO project_metrics (project_id, label, unit, value, metric_date, note, work_log_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [input.projectId, input.label.trim(), input.unit.trim(), input.value, input.date,
      (input.note ?? '').trim(), input.workLogId ?? null],
  )
}

export async function updateMetric(id: number, input: Omit<MetricInput, 'projectId' | 'workLogId'>): Promise<void> {
  await run(
    `UPDATE project_metrics SET label = ?, unit = ?, value = ?, metric_date = ?, note = ? WHERE id = ?`,
    [input.label.trim(), input.unit.trim(), input.value, input.date, (input.note ?? '').trim(), id],
  )
}

/** Moves the metric to the Trash. */
export async function deleteMetric(id: number): Promise<void> {
  await moveToTrash('metric', id)
}
