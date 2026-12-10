/**
 * Reads a saved data file (the folder file or a daily snapshot) the way a
 * restore would, without touching the database: it must parse, pass the same
 * validation as Import, and its records are counted. Settings → Data → Check
 * snapshots runs this over every copy.
 */

import { validateBackupData } from '@/db/backupValidation'
import { GUARDED_TABLES, countRecords } from '@/lib/dataGuard'

export type BackupCheck =
  | { ok: true; records: number; appVersion: string | null }
  | { ok: false; problem: string }

export function checkBackupText(text: string, appVersion: string): BackupCheck {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, problem: text.trim() ? 'not readable (damaged or cut short)' : 'empty file' }
  }
  try {
    const data = validateBackupData(raw, appVersion)
    const counts = countRecords(data as unknown as Record<string, unknown>)
    const records = GUARDED_TABLES.reduce((n, { key }) => n + (counts[key] ?? 0), 0)
    return { ok: true, records, appVersion: data.appVersion ?? null }
  } catch (err) {
    return { ok: false, problem: err instanceof Error ? err.message : String(err) }
  }
}
