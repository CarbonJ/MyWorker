/**
 * "Done for today" on the Projects screen: projects tucked out of the list for
 * the rest of the day, so what is left is what still needs a look. Everything
 * comes back the next day on its own (the list is tied to the date it was made).
 * A screen preference, not data: nothing about the project changes.
 */

export const HIDDEN_TODAY_KEY = 'myworker:hidden-today'

interface Stored { date: string; ids: number[] }

/** The ids hidden today; an empty set when the stored list is from another day or unreadable. */
export function parseHiddenToday(raw: string | null, today: string): Set<number> {
  if (!raw) return new Set()
  try {
    const v = JSON.parse(raw) as Partial<Stored>
    if (v.date !== today || !Array.isArray(v.ids)) return new Set()
    return new Set(v.ids.filter((id): id is number => Number.isInteger(id)))
  } catch {
    return new Set()
  }
}

export function loadHiddenToday(today: string): Set<number> {
  try { return parseHiddenToday(localStorage.getItem(HIDDEN_TODAY_KEY), today) } catch { return new Set() }
}

export function saveHiddenToday(ids: Set<number>, today: string): void {
  try {
    if (ids.size === 0) localStorage.removeItem(HIDDEN_TODAY_KEY)
    else localStorage.setItem(HIDDEN_TODAY_KEY, JSON.stringify({ date: today, ids: [...ids] } satisfies Stored))
  } catch { /* storage full or blocked: hiding just won't survive a reload */ }
}
