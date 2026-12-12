/**
 * How dates are shown: one format for the app's screens and one for reports
 * (Settings → General / Reports). Stored per browser like other display
 * settings; anything unreadable gives the default, so tests (no storage) and
 * a fresh install see MM/DD/YY in the app and MM/DD/YYYY in reports.
 */

export const DATE_FORMATS = ['MM/DD/YY', 'MM/DD/YYYY', 'DD/MM/YY', 'DD/MM/YYYY', 'YYYY-MM-DD'] as const
export type DateFormat = typeof DATE_FORMATS[number]

export const APP_DATE_FORMAT_KEY = 'myworker:date-format'
export const REPORT_DATE_FORMAT_KEY = 'myworker:report-date-format'
export const DEFAULT_APP_DATE_FORMAT: DateFormat = 'MM/DD/YY'
export const DEFAULT_REPORT_DATE_FORMAT: DateFormat = 'MM/DD/YYYY'

function load(key: string, fallback: DateFormat): DateFormat {
  try {
    const v = localStorage.getItem(key)
    return (DATE_FORMATS as readonly string[]).includes(v ?? '') ? v as DateFormat : fallback
  } catch {
    return fallback
  }
}

export const loadAppDateFormat = () => load(APP_DATE_FORMAT_KEY, DEFAULT_APP_DATE_FORMAT)
export const loadReportDateFormat = () => load(REPORT_DATE_FORMAT_KEY, DEFAULT_REPORT_DATE_FORMAT)

/** A local 'YYYY-MM-DD' date in the given format. */
export function formatYmd(iso: string, format: DateFormat): string {
  const [y, m, d] = iso.slice(0, 10).split('-')
  const yy = y.slice(2)
  switch (format) {
    case 'MM/DD/YY': return `${m}/${d}/${yy}`
    case 'MM/DD/YYYY': return `${m}/${d}/${y}`
    case 'DD/MM/YY': return `${d}/${m}/${yy}`
    case 'DD/MM/YYYY': return `${d}/${m}/${y}`
    case 'YYYY-MM-DD': return `${y}-${m}-${d}`
  }
}

export const TIME_FORMATS = ['12h', '24h'] as const
export type TimeFormat = typeof TIME_FORMATS[number]
export const TIME_FORMAT_KEY = 'myworker:time-format'

export function loadTimeFormat(): TimeFormat {
  try {
    return localStorage.getItem(TIME_FORMAT_KEY) === '24h' ? '24h' : '12h'
  } catch {
    return '12h'
  }
}

/** A clock time: "3:05 PM" or "15:05". */
export function formatTime(d: Date, format: TimeFormat = loadTimeFormat()): string {
  const m = String(d.getMinutes()).padStart(2, '0')
  if (format === '24h') return `${String(d.getHours()).padStart(2, '0')}:${m}`
  const h = d.getHours() % 12 || 12
  return `${h}:${m} ${d.getHours() < 12 ? 'AM' : 'PM'}`
}

/** A moment as the app's date format plus the time format. */
export function formatDateTime(d: Date, dateFormat: DateFormat = loadAppDateFormat(), timeFormat: TimeFormat = loadTimeFormat()): string {
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${formatYmd(ymd, dateFormat)} ${formatTime(d, timeFormat)}`
}
