/**
 * The display name shown in the browser tab, the nav bar and the welcome
 * screen (Settings → Customization → GUI). Per browser, like the other GUI
 * settings; public/theme-init.js applies it to the tab title before first paint.
 */

export const DEFAULT_APP_NAME = 'MyWorker'
export const APP_NAME_KEY = 'myworker:app-name'

export function getAppName(): string {
  try {
    return localStorage.getItem(APP_NAME_KEY)?.trim() || DEFAULT_APP_NAME
  } catch {
    return DEFAULT_APP_NAME
  }
}

/** Saves the name ('' = back to the default) and updates the tab title. */
export function setAppName(name: string): void {
  const trimmed = name.trim()
  try {
    if (trimmed && trimmed !== DEFAULT_APP_NAME) localStorage.setItem(APP_NAME_KEY, trimmed)
    else localStorage.removeItem(APP_NAME_KEY)
  } catch { /* storage blocked — the name just isn't remembered */ }
  document.title = getAppName()
  window.dispatchEvent(new Event('myworker:gui-settings-changed'))
}
