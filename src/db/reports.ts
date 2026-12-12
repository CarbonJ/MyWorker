/**
 * Reports screen storage: presets and the reports run from them
 * (src/lib/report.ts builds the Markdown). Presets are settings, like saved
 * views, and are deleted outright; reports are records and go to the Trash.
 */

import type { Report, ReportPreset } from '@/types'
import { exec, getDb, insert, persistToUserFolder, query, run, type SQLiteCompatibleType } from './index'
import { moveToTrash } from './trash'
import { toLocalDateString } from '@/lib/utils'

type Row = Record<string, SQLiteCompatibleType>

const toPreset = (r: Row): ReportPreset => ({
  id: r.id as number,
  name: r.name as string,
  fields: r.fields as string,
  filters: r.filters as string,
  sortOrder: r.sort_order as number,
  intro: (r.intro as string | null) ?? '',
  outro: (r.outro as string | null) ?? '',
})

const toReport = (r: Row): Report => ({
  id: r.id as number,
  title: r.title as string,
  reportDate: r.report_date as string,
  presetId: (r.preset_id as number | null) ?? null,
  fields: r.fields as string,
  filters: r.filters as string,
  comments: r.comments as string,
  intro: (r.intro as string | null) ?? '',
  outro: (r.outro as string | null) ?? '',
  body: r.body as string,
  finalizedAt: (r.finalized_at as string | null) ?? null,
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
})

export async function getReportPresets(): Promise<ReportPreset[]> {
  return (await query(`SELECT * FROM report_presets ORDER BY sort_order, name COLLATE NOCASE`)).map(toPreset)
}

export async function createReportPreset(name: string, fields: string, filters: string, intro: string, outro: string): Promise<number> {
  return insert(
    `INSERT INTO report_presets (name, fields, filters, intro, outro, sort_order)
     VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM report_presets))`,
    [name, fields, filters, intro, outro],
  )
}

/** Every argument is written: pass the preset's current values for anything not being changed. */
export async function updateReportPreset(id: number, name: string, fields: string, filters: string, intro: string, outro: string): Promise<void> {
  await run(`UPDATE report_presets SET name = ?, fields = ?, filters = ?, intro = ?, outro = ? WHERE id = ?`,
    [name, fields, filters, intro, outro, id])
}

/** Saves the presets' order (Settings → Reports): the order Reports and the command palette list them in. */
export async function reorderReportPresets(orderedIds: number[]): Promise<void> {
  const { sqlite, db } = getDb()
  await exec(sqlite, db, 'BEGIN')
  try {
    for (let i = 0; i < orderedIds.length; i++) {
      await exec(sqlite, db, `UPDATE report_presets SET sort_order = ? WHERE id = ?`, [i, orderedIds[i]])
    }
    await exec(sqlite, db, 'COMMIT')
  } catch (err) {
    await exec(sqlite, db, 'ROLLBACK')
    throw err
  }
  await persistToUserFolder()
}

export async function deleteReportPreset(id: number): Promise<void> {
  await run(`DELETE FROM report_presets WHERE id = ?`, [id])
}

/** All reports, newest first (without bodies). */
export async function getReports(): Promise<Report[]> {
  return (await query(
    `SELECT id, title, report_date, preset_id, fields, filters, '{}' AS comments, '' AS intro, '' AS outro, '' AS body, finalized_at, created_at, updated_at
     FROM reports ORDER BY report_date DESC, id DESC`,
  )).map(toReport)
}

export async function getReport(id: number): Promise<Report | null> {
  const rows = await query(`SELECT * FROM reports WHERE id = ?`, [id])
  return rows.length ? toReport(rows[0]) : null
}

/** A new draft from a preset, with its fields, filters and opening/closing text copied so later preset edits don't change it. */
export async function createDraftReport(preset: ReportPreset, date: string, comments: Record<string, string>): Promise<number> {
  return insert(
    `INSERT INTO reports (title, report_date, preset_id, fields, filters, comments, intro, outro) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [preset.name, date, preset.id, preset.fields, preset.filters, JSON.stringify(comments), preset.intro, preset.outro],
  )
}

export async function updateDraftReport(id: number, changes: {
  title?: string; reportDate?: string; comments?: Record<string, string>; intro?: string; outro?: string
}): Promise<void> {
  const sets: string[] = []
  const params: SQLiteCompatibleType[] = []
  if (changes.title !== undefined) { sets.push('title = ?'); params.push(changes.title) }
  if (changes.intro !== undefined) { sets.push('intro = ?'); params.push(changes.intro) }
  if (changes.outro !== undefined) { sets.push('outro = ?'); params.push(changes.outro) }
  if (changes.reportDate !== undefined) { sets.push('report_date = ?'); params.push(changes.reportDate) }
  if (changes.comments !== undefined) { sets.push('comments = ?'); params.push(JSON.stringify(changes.comments)) }
  if (sets.length === 0) return
  // Only drafts change; a finished report stays as it was sent
  await run(`UPDATE reports SET ${sets.join(', ')} WHERE id = ? AND finalized_at IS NULL`, [...params, id])
}

/** Finishes a draft: the Markdown is stored as sent and no longer follows the projects. */
export async function finalizeReport(id: number, body: string): Promise<void> {
  await run(`UPDATE reports SET body = ?, finalized_at = datetime('now') WHERE id = ? AND finalized_at IS NULL`, [body, id])
}

export async function deleteReport(id: number): Promise<void> {
  await moveToTrash('report', id)
}

/** Settings → Reports: drafts untouched for this many days go to the Trash at startup ('' or missing = never). */
export const DRAFT_EXPIRY_KEY = 'myworker:report-draft-days'
export const DRAFT_EXPIRY_CHOICES = [0, 7, 14, 30] as const

export function loadDraftExpiryDays(): number {
  try {
    const n = Number(localStorage.getItem(DRAFT_EXPIRY_KEY))
    return (DRAFT_EXPIRY_CHOICES as readonly number[]).includes(n) ? n : 0
  } catch {
    return 0
  }
}

/**
 * Moves drafts last changed more than `days` days before `today` to the Trash
 * (restorable for 30 days). Finished reports are never touched. Returns how many.
 */
export async function expireOldDrafts(today: string, days = loadDraftExpiryDays()): Promise<number> {
  if (!days) return 0
  const [y, m, d] = today.split('-').map(Number)
  const cutoff = toLocalDateString(new Date(y, m - 1, d - days, 12))
  const rows = await query(
    `SELECT id FROM reports WHERE finalized_at IS NULL AND date(updated_at, 'localtime') < ?`,
    [cutoff],
  )
  for (const r of rows) await moveToTrash('report', r.id as number)
  return rows.length
}
