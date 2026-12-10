/**
 * The display name shown in the browser tab, the nav bar and the welcome
 * screen (Settings → Customization → GUI). Per browser, like the other GUI
 * settings; public/theme-init.js applies it to the tab title before first paint.
 * An installed app takes its name from the manifest instead, so the name is
 * also kept in Cache Storage, where the service worker reads it when serving
 * the manifest (public/app-name-sw.js); the browser then offers to rename the app.
 */

export const DEFAULT_APP_NAME = 'MyWorker'
export const APP_NAME_KEY = 'myworker:app-name'
// Shared with public/app-name-sw.js
const APP_NAME_CACHE = 'myworker-app-name'
const APP_NAME_CACHE_KEY = '/__myworker-app-name'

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
  syncInstalledAppName()
}

/** Copies the name to where the service worker reads it (see the note at the top). */
export function syncInstalledAppName(): void {
  if (typeof caches === 'undefined') return
  const name = getAppName()
  caches.open(APP_NAME_CACHE)
    .then(async cache => {
      if (name === DEFAULT_APP_NAME) await cache.delete(APP_NAME_CACHE_KEY)
      else await cache.put(APP_NAME_CACHE_KEY, new Response(name))
    })
    .catch(err => console.warn('[MyWorker] Could not store the display name for the installed app', err))
}
