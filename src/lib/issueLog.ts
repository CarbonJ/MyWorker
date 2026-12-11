/**
 * Problem log: errors and warnings the app hit in this browser, kept so they
 * can be looked at later (Settings → Help & About) instead of being lost when
 * a toast fades or the console is closed. Captures error toasts, console
 * errors, the app's own "[MyWorker]" warnings and uncaught errors.
 *
 * Stored per browser under a key outside the "myworker:" preferences, so it is
 * never copied into the data file or to other devices. Capped, newest last.
 */

export interface Issue {
  /** ISO timestamp of the latest occurrence. */
  at: string
  level: 'error' | 'warning'
  message: string
  /** How many times in a row it happened. */
  count: number
}

export const ISSUE_LOG_KEY = 'myworker-issues'
export const ISSUES_EVENT = 'myworker-issues-changed'
export const MAX_ISSUES = 100
const MAX_MESSAGE = 1000

export function getIssues(): Issue[] {
  try {
    const v = JSON.parse(localStorage.getItem(ISSUE_LOG_KEY) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export function clearIssues(): void {
  try { localStorage.removeItem(ISSUE_LOG_KEY) } catch { /* nothing to clear */ }
  window.dispatchEvent(new Event(ISSUES_EVENT))
}

/** One argument as readable text; errors keep their first stack lines. */
export function describe(arg: unknown): string {
  if (arg instanceof Error) {
    const stack = arg.stack?.split('\n').slice(1, 4).map(l => l.trim()).join(' ← ') ?? ''
    return `${arg.name}: ${arg.message}${stack ? ` (${stack})` : ''}`
  }
  if (typeof arg === 'string') return arg
  try { return JSON.stringify(arg) ?? String(arg) } catch { return String(arg) }
}

/** Adds an entry; a repeat of the last one only bumps its count. */
export function recordIssue(level: Issue['level'], args: unknown[], now = new Date()): void {
  const message = args.map(describe).join(' ').slice(0, MAX_MESSAGE)
  // The dev server's hot-reload messages are about code being edited, never the app
  if (!message.trim() || message.startsWith('[vite]')) return
  try {
    const list = getIssues()
    const last = list[list.length - 1]
    if (last && last.message === message && last.level === level) {
      last.count += 1
      last.at = now.toISOString()
    } else {
      list.push({ at: now.toISOString(), level, message, count: 1 })
    }
    localStorage.setItem(ISSUE_LOG_KEY, JSON.stringify(list.slice(-MAX_ISSUES)))
  } catch { /* storage full or blocked: the console still has it */ }
  window.dispatchEvent(new Event(ISSUES_EVENT))
}

let installed = false

/**
 * Starts capturing. `toast` is passed in (sonner's) so error and warning toasts
 * are logged with the message the user saw.
 */
export function installIssueLog(toast: { error: (...a: never[]) => unknown; warning: (...a: never[]) => unknown }): void {
  if (installed) return
  installed = true

  // Never call console from inside these: it would record itself
  const origError = console.error.bind(console)
  console.error = (...args: unknown[]) => { recordIssue('error', args); origError(...args) }
  const origWarn = console.warn.bind(console)
  console.warn = (...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].startsWith('[MyWorker]')) recordIssue('warning', args)
    origWarn(...args)
  }

  const t = toast as unknown as Record<'error' | 'warning', (msg: unknown, ...rest: unknown[]) => unknown>
  const origToastError = t.error
  t.error = (msg, ...rest) => { recordIssue('error', [`Shown: ${describe(msg)}`]); return origToastError(msg, ...rest) }
  const origToastWarning = t.warning
  t.warning = (msg, ...rest) => { recordIssue('warning', [`Shown: ${describe(msg)}`]); return origToastWarning(msg, ...rest) }

  window.addEventListener('error', e => recordIssue('error', [e.error ?? e.message]))
  window.addEventListener('unhandledrejection', e => recordIssue('error', ['Unhandled:', e.reason]))
}
