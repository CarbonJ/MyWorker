// Loaded into the service worker (vite.config.ts → workbox.importScripts),
// ahead of Workbox's own routes.
//
// An installed app's window and taskbar use the manifest's name, not the page
// title. The display name chosen in Settings is stored in Cache Storage by the
// page (src/lib/appName.ts) — the service worker can't read localStorage — and
// the manifest is served with it, so the browser offers to rename the app.

var APP_NAME_CACHE = 'myworker-app-name'
var APP_NAME_KEY = '/__myworker-app-name'

self.addEventListener('fetch', function (event) {
  var url = new URL(event.request.url)
  if (url.origin !== self.location.origin || url.pathname !== '/manifest.webmanifest') return
  // Answer it here; Workbox's precache route would otherwise answer it too
  event.stopImmediatePropagation()
  event.respondWith((async function () {
    var response = (await caches.match(event.request, { ignoreSearch: true })) || (await fetch(event.request))
    try {
      var stored = await (await caches.open(APP_NAME_CACHE)).match(APP_NAME_KEY)
      var name = stored ? (await stored.text()).trim() : ''
      if (!name) return response
      var manifest = await response.clone().json()
      manifest.name = name
      manifest.short_name = name
      return new Response(JSON.stringify(manifest), { headers: { 'Content-Type': 'application/manifest+json' } })
    } catch (err) {
      return response
    }
  })())
})
