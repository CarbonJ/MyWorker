// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest'
import { clearIssues, getIssues, recordIssue, MAX_ISSUES } from './issueLog'

describe('problem log', () => {
  beforeEach(() => localStorage.clear())

  it('records, folds repeats and keeps the newest entries', () => {
    const err = new Error('disk full')
    recordIssue('error', ['[MyWorker] Could not save', err], new Date('2026-12-11T10:00:00Z'))
    recordIssue('error', ['[MyWorker] Could not save', err], new Date('2026-12-11T10:05:00Z'))
    const [first] = getIssues()
    expect(first).toMatchObject({ level: 'error', count: 2, at: '2026-12-11T10:05:00.000Z' })
    expect(first.message).toMatch(/^\[MyWorker\] Could not save Error: disk full/)

    for (let i = 0; i < MAX_ISSUES + 5; i++) recordIssue('warning', [`w${i}`])
    expect(getIssues()).toHaveLength(MAX_ISSUES)
    expect(getIssues().at(-1)!.message).toBe(`w${MAX_ISSUES + 4}`)
  })

  it('is not one of the preferences copied into backups', () => {
    recordIssue('error', ['x'])
    expect(Object.keys(localStorage).some(k => k.startsWith('myworker:'))).toBe(false)
    clearIssues()
    expect(getIssues()).toEqual([])
  })

  it('skips the dev server\'s hot-reload messages', () => {
    recordIssue('error', ['[vite] Failed to reload /src/index.css.'])
    expect(getIssues()).toEqual([])
  })
})
