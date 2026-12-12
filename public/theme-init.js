// Theme bootstrap — runs as a blocking script before first paint to avoid a
// light-mode flash. External file (not inline) so the production CSP can drop
// 'unsafe-inline' from script-src.
if (localStorage.getItem('myworker:theme') === 'dark' ||
    (!localStorage.getItem('myworker:theme') && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
  document.documentElement.classList.add('dark')
}

// Display name chosen in Settings (src/lib/appName.ts)
try {
  var appName = (localStorage.getItem('myworker:app-name') || '').trim()
  if (appName) document.title = appName
} catch (e) { /* storage blocked */ }

// Text size chosen in Settings (src/lib/textSize.ts)
try {
  var textSize = localStorage.getItem('myworker:text-size')
  if (textSize === 'small') document.documentElement.style.fontSize = '87.5%'
  else if (textSize === 'large') document.documentElement.style.fontSize = '112.5%'
} catch (e) { /* storage blocked */ }
