/**
 * Notebook list sections: pinned pages first, then the rest by date (Today,
 * This week, This month, This year, then each earlier year), or one A–Z
 * section when sorted by name. Each page is in exactly one section; empty
 * sections are left out. Pages keep the order they are given in.
 */

import { startOfWeek, type WeekStartDay } from './week'
import { toLocalDateString } from './utils'

export interface NoteGroup<T> {
  /** Stable key, remembered when a section is collapsed: pinned, today, week, month, year, y2025…, all */
  key: string
  label: string
  items: T[]
}

/** Open until the user collapses them. */
export const DEFAULT_OPEN_GROUPS = ['pinned', 'today', 'week', 'all']

export function groupNotes<T extends { pinned: boolean }>(items: T[], opts: {
  /** The local date (YYYY-MM-DD) the page is filed under: modified or added */
  dateOf: (item: T) => string
  /** Local YYYY-MM-DD */
  today: string
  weekStart: WeekStartDay
  /** false (sorted by name): one section after the pinned pages */
  byDate: boolean
}): NoteGroup<T>[] {
  const pinned = items.filter(i => i.pinned)
  const rest = items.filter(i => !i.pinned)
  const groups: NoteGroup<T>[] = [{ key: 'pinned', label: 'Pinned', items: pinned }]

  if (!opts.byDate) {
    groups.push({ key: 'all', label: 'All notes', items: rest })
    return groups.filter(g => g.items.length > 0)
  }

  const { today } = opts
  const weekStart = toLocalDateString(startOfWeek(new Date(`${today}T12:00:00`), opts.weekStart))
  const monthStart = `${today.slice(0, 7)}-01`
  const yearStart = `${today.slice(0, 4)}-01-01`
  const fixed: NoteGroup<T>[] = [
    { key: 'today', label: 'Today', items: [] },
    { key: 'week', label: 'This week', items: [] },
    { key: 'month', label: 'This month', items: [] },
    { key: 'year', label: 'This year', items: [] },
  ]
  const years = new Map<string, NoteGroup<T>>()
  for (const item of rest) {
    const d = opts.dateOf(item)
    // A date ahead of today (another device's clock) counts as today
    const group = d >= today ? fixed[0] : d >= weekStart ? fixed[1] : d >= monthStart ? fixed[2] : d >= yearStart ? fixed[3] : null
    if (group) { group.items.push(item); continue }
    const year = d.slice(0, 4) || 'Undated'
    if (!years.has(year)) years.set(year, { key: `y${year}`, label: year, items: [] })
    years.get(year)!.items.push(item)
  }
  const earlier = [...years.values()].sort((a, b) => b.label.localeCompare(a.label))
  return [...groups, ...fixed, ...earlier].filter(g => g.items.length > 0)
}
