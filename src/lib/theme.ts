/**
 * Light / dark / follow-the-system theme. public/theme-init.js applies the
 * same rule before first paint (no stored value = follow the system); the nav
 * bar's toggle and Settings → General both write it here.
 */

export type ThemeMode = 'light' | 'dark' | 'system'
export const THEME_KEY = 'myworker:theme'
export const THEME_EVENT = 'myworker:theme-changed'

const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches

export function getThemeMode(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

/** Puts the class on <html> for the stored mode. */
export function applyTheme(mode: ThemeMode = getThemeMode()): boolean {
  const dark = mode === 'dark' || (mode === 'system' && systemDark())
  document.documentElement.classList.toggle('dark', dark)
  return dark
}

export function setThemeMode(mode: ThemeMode): void {
  try {
    if (mode === 'system') localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, mode)
  } catch { /* storage blocked: applies for this session only */ }
  applyTheme(mode)
  window.dispatchEvent(new Event(THEME_EVENT))
}

/** Keeps "system" in step when the OS switches; returns the unsubscribe. */
export function followSystemTheme(): () => void {
  const mq = window.matchMedia('(prefers-color-scheme: dark)')
  const onChange = () => {
    if (getThemeMode() === 'system') {
      applyTheme('system')
      window.dispatchEvent(new Event(THEME_EVENT))
    }
  }
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}
