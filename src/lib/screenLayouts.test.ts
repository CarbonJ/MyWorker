// @vitest-environment happy-dom
/** "Reset screen layouts" clears remembered filters, sorts and sizes — never settings or data. */

import { describe, it, expect, beforeEach } from 'vitest'
import { LAYOUT_KEYS, resetScreenLayouts } from './screenLayouts'

beforeEach(() => localStorage.clear())

describe('resetScreenLayouts', () => {
  it('removes the remembered layouts and counts them', () => {
    for (const k of LAYOUT_KEYS.slice(0, 3)) localStorage.setItem(k, '1')
    expect(resetScreenLayouts()).toBe(3)
    for (const k of LAYOUT_KEYS) expect(localStorage.getItem(k)).toBeNull()
  })

  it('leaves every other preference alone', () => {
    const kept: Record<string, string> = {
      'myworker:app-name': 'Work Notebook', 'myworker:theme': 'dark', 'myworker:date-format': 'dmy',
      'myworker:review-cycle-days': '14', 'myworker:quiet-days': '21', 'myworker:week-start': 'sunday',
      'myworker:email-font': 'Aptos', 'myworker:hidden-today': '{"date":"2026-12-14","ids":[1]}',
      'myworker-issues': '[]',
    }
    for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, v)
    for (const k of LAYOUT_KEYS) localStorage.setItem(k, '1')
    resetScreenLayouts()
    for (const [k, v] of Object.entries(kept)) expect(localStorage.getItem(k), k).toBe(v)
  })

  it('only lists layout keys (all app preferences, none twice)', () => {
    expect(new Set(LAYOUT_KEYS).size).toBe(LAYOUT_KEYS.length)
    for (const k of LAYOUT_KEYS) expect(k.startsWith('myworker:'), k).toBe(true)
  })
})
