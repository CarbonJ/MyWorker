import { describe, it, expect } from 'vitest'
import { groupNotes } from './noteGroups'

const note = (name: string, date: string, pinned = false) => ({ name, date, pinned })
type N = ReturnType<typeof note>
const sections = (items: N[], today = '2026-12-17', weekStart: 0 | 1 = 1, byDate = true) =>
  groupNotes(items, { dateOf: n => n.date, today, weekStart, byDate }).map(g => [g.label, g.items.map(i => i.name)])

describe('Notebook sections', () => {
  // 2026-12-17 is a Thursday; the week began Monday 14th (Sunday 13th)
  const notes = [
    note('scratch', '2025-03-01', true),
    note('now', '2026-12-17'),
    note('ahead', '2026-12-18'),
    note('monday', '2026-12-14'),
    note('sunday', '2026-12-13'),
    note('december', '2026-12-01'),
    note('june', '2026-06-30'),
    note('january', '2026-01-01'),
    note('last year', '2025-12-31'),
    note('old', '2023-05-05'),
    note('pinned too', '2026-12-17', true),
  ]

  it('pinned first, then Today, This week, This month, This year and each earlier year', () => {
    expect(sections(notes)).toEqual([
      ['Pinned', ['scratch', 'pinned too']],
      ['Today', ['now', 'ahead']],
      ['This week', ['monday']],
      ['This month', ['sunday', 'december']],
      ['This year', ['june', 'january']],
      ['2025', ['last year']],
      ['2023', ['old']],
    ])
  })

  it('follows the week-start setting', () => {
    expect(sections(notes, '2026-12-17', 0)[2]).toEqual(['This week', ['monday', 'sunday']])
  })

  it('a week that began last month takes those days before This month does', () => {
    expect(sections([note('a', '2026-11-30'), note('b', '2026-11-29')], '2026-12-02')).toEqual([
      ['This week', ['a']],
      ['This year', ['b']],
    ])
  })

  it('sorted by name: pinned, then one section in the given order; empty sections are left out', () => {
    expect(sections(notes.filter(n => !n.pinned).slice(0, 2), '2026-12-17', 1, false)).toEqual([['All notes', ['now', 'ahead']]])
    expect(sections([note('p', '2020-01-01', true)], '2026-12-17', 1, false)).toEqual([['Pinned', ['p']]])
    expect(sections([])).toEqual([])
  })
})
