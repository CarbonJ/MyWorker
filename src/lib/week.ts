/**
 * Which day a week starts on (Settings → General): Monday (default) or
 * Sunday. Used by the Calendar, the Weekly report, the weekly update's
 * "due this week" rule and the metrics' "this week" change. Per browser like
 * other display settings; unreadable storage gives Monday.
 */

export const WEEK_START_KEY = 'myworker:week-start'
/** 0 = Sunday, 1 = Monday (Date.getDay numbering). */
export type WeekStartDay = 0 | 1

export function loadWeekStartDay(): WeekStartDay {
  try {
    return localStorage.getItem(WEEK_START_KEY) === 'sunday' ? 0 : 1
  } catch {
    return 1
  }
}

/** The first day of the week holding `d`, at the same time of day. */
export function startOfWeek(d: Date, startDay: WeekStartDay = loadWeekStartDay()): Date {
  const out = new Date(d)
  out.setDate(out.getDate() - ((out.getDay() - startDay + 7) % 7))
  return out
}

/** Short day names in week order. */
export function weekdayNames(startDay: WeekStartDay = loadWeekStartDay()): string[] {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  return [...names.slice(startDay), ...names.slice(0, startDay)]
}
