import { describe, it, expect } from 'vitest'
import { checkBackupText } from './backupCheck'
import { EXPORT_FORMAT_VERSION } from '@/db/backupSchema'

const good = {
  version: EXPORT_FORMAT_VERSION, appVersion: '3.36.0',
  dropdownOptions: [], workLogEntries: [], tasks: [],
  projects: [{ id: 1, work_item: 'A', rag_status: 'Green', created_at: '2026-01-01', updated_at: '2026-01-01' }],
  contacts: [{ id: 1, name: 'Ana' }],
}

describe('checkBackupText', () => {
  it('reads a good file and counts its records', () => {
    expect(checkBackupText(JSON.stringify(good), '3.37.0')).toEqual({ ok: true, records: 2, appVersion: '3.36.0' })
  })

  it('flags a file cut short (e.g. a sync stopped part-way)', () => {
    const text = JSON.stringify(good)
    expect(checkBackupText(text.slice(0, text.length / 2), '3.37.0')).toEqual({ ok: false, problem: 'not readable (damaged or cut short)' })
    expect(checkBackupText('', '3.37.0')).toEqual({ ok: false, problem: 'empty file' })
  })

  it('flags a file that parses but would be refused by Import', () => {
    const result = checkBackupText(JSON.stringify({ ...good, projects: 'nope' }), '3.37.0')
    expect(result.ok).toBe(false)
  })

  it('flags a file from a newer app version', () => {
    const result = checkBackupText(JSON.stringify({ ...good, appVersion: '9.0.0' }), '3.37.0')
    expect(result).toMatchObject({ ok: false, problem: expect.stringMatching(/newer version/) })
  })
})
