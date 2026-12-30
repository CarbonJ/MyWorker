/**
 * The built app in a real browser. The storage folder is the browser's own
 * private file system (OPFS) standing in for the OneDrive folder, so the real
 * folder-save code runs and its files can be read back.
 */

import { readFile } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'

/** "Choose storage folder" picks the browser's private file system. */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> })
      .showDirectoryPicker = () => navigator.storage.getDirectory()
  })
})

async function startFresh(page: Page) {
  await page.goto('/')
  // Now and then the first click lands while the welcome screen is still starting
  // up and does nothing; click again until the app opens.
  const choose = page.getByRole('button', { name: 'Choose storage folder' })
  await expect(async () => {
    if (await choose.isVisible()) await choose.click()
    await expect(page.locator('nav')).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 15_000 })
}

/** A file in the storage folder, parsed as JSON (null if it isn't there). */
function readFolderJson(page: Page, ...path: string[]) {
  return page.evaluate(async parts => {
    let dir = await navigator.storage.getDirectory()
    try {
      for (const name of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(name)
      const file = await (await dir.getFileHandle(parts[parts.length - 1])).getFile()
      return JSON.parse(await file.text())
    } catch {
      return null
    }
  }, path)
}

const journal = (page: Page) => page.locator('[id^="digest-meetings-"]')

test('saves to the folder, keeps data across a reload, and starts offline', async ({ page, context }) => {
  await startFresh(page)

  // Write in today's Journal
  await page.goto('/journal')
  await journal(page).click()
  await page.keyboard.type('Met legal about vendor risk')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Second paragraph after a blank line')

  // It reaches the folder file, blank line included
  await expect.poll(async () => (await readFolderJson(page, 'myworker-data.json'))?.journalEntries?.[0]?.body ?? '')
    .toMatch(/Met legal about vendor risk\n\n\u00A0\n\nSecond paragraph/)
  const today = await page.evaluate(() => new Date().toLocaleDateString('sv'))
  expect(await readFolderJson(page, 'MyWorkerSnapshots', `myworker-${today}.json`)).not.toBeNull()

  // Still there after a reload (IndexedDB working copy)
  await page.reload()
  await expect(journal(page)).toContainText('Met legal about vendor risk')
  await expect(journal(page)).toContainText('Second paragraph after a blank line')

  // Search (SQLite FTS5) finds it by a partial word
  await page.goto('/search?q=vend*')
  await expect(page.getByText('vendor risk', { exact: false }).first()).toBeVisible()

  // Offline: the service worker serves the whole app, engine included
  await page.evaluate(() => navigator.serviceWorker.ready)
  await context.setOffline(true)
  await page.goto('/journal')
  await expect(journal(page)).toContainText('Met legal about vendor risk')
  await context.setOffline(false)
})

test('the Journal: clicking its date opens a calendar that jumps to any past day and marks days with an entry', async ({ page }) => {
  await startFresh(page)
  // The old Daily Digest address still opens the same day
  await page.goto('/digest?date=2026-01-05')
  await expect(page).toHaveURL(/\/journal\?date=2026-01-05$/)
  await expect(page.getByRole('heading', { name: 'Journal' })).toBeVisible()
  await expect(page.getByTitle('Pick a date')).toContainText('January 5, 2026')
  await expect(page.locator('nav').getByRole('link', { name: 'Journal' })).toBeVisible()

  await page.goto('/journal')
  await journal(page).click()
  await page.keyboard.type('Written today')
  await expect.poll(async () => (await readFolderJson(page, 'myworker-data.json'))?.journalEntries?.length ?? 0).toBe(1)

  // Jump back over a year with the month and year menus
  const lastYear = new Date().getFullYear() - 1
  await page.getByTitle('Pick a date').click()
  await page.getByRole('combobox', { name: /year/i }).selectOption(String(lastYear))
  await page.getByRole('combobox', { name: /month/i }).selectOption('2')
  await page.getByRole('button', { name: new RegExp(`March 14th, ${lastYear}`) }).click()
  await expect(page.getByTitle('Pick a date')).toContainText(`March 14, ${lastYear}`)
  await journal(page).click()
  await page.keyboard.type('Written a year ago')
  await expect.poll(async () => (await readFolderJson(page, 'myworker-data.json'))?.journalEntries?.length ?? 0).toBe(2)

  // Both days are marked; a future day can't be picked; Today comes back
  await page.getByTitle('Pick a date').click()
  await expect(page.locator('.journal-has-entry')).toHaveCount(1)
  await expect(page.locator('.journal-has-entry')).toContainText('14')
  await page.getByRole('button', { name: 'Today' }).last().click()
  await expect(journal(page)).toContainText('Written today')
  // Weeks start on Monday (the default setting), as in every date picker
  await expect(page.locator('thead th').first()).toHaveText(/^Mo/)
  // Reopens on this month, with today marked
  await page.getByTitle('Pick a date').click()
  await expect(page.locator('.journal-has-entry')).toHaveCount(1)
  await expect(page.locator('.journal-has-entry')).toContainText(String(new Date().getDate()))
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1)
  if (tomorrow.getDate() !== 1) {
    await expect(page.getByRole('button', { name: new RegExp(`${tomorrow.toLocaleDateString('en-US', { month: 'long' })} ${tomorrow.getDate()}(st|nd|rd|th)?, `) })).toBeDisabled()
  }

  // With weeks starting on Sunday, the Journal's and the task form's pickers both follow it
  await page.keyboard.press('Escape')
  await page.evaluate(() => localStorage.setItem('myworker:week-start', 'sunday'))
  await page.reload()
  await page.getByTitle('Pick a date').click()
  await expect(page.locator('thead th').first()).toHaveText(/^Su/)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+Shift+KeyT')
  await page.getByRole('dialog').locator('button:has(svg.lucide-calendar)').last().click()
  await expect(page.locator('thead th').first()).toHaveText(/^Su/)
})

// Every point of a month arrow must reach the arrow itself (the month caption used
// to lie over its inner half, so only the outer edge turned the month).
async function expectArrowsFullyClickable(page: Page) {
  for (const name of ['Go to the Previous Month', 'Go to the Next Month']) {
    const arrow = page.getByRole('button', { name }).last()
    await expect(arrow).toBeVisible()
    const box = (await arrow.boundingBox())!
    const missed = await page.evaluate(({ name, box }) => {
      const buttons = [...document.querySelectorAll(`button[aria-label="${name}"]`)]
      const target = buttons[buttons.length - 1]
      const out: string[] = []
      for (const fx of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const fy of [0.2, 0.5, 0.8]) {
        const x = box.x + box.width * fx, y = box.y + box.height * fy
        const hit = document.elementFromPoint(x, y)
        if (!hit || !target.contains(hit)) out.push(`${fx},${fy} → ${hit?.tagName}.${hit?.className}`)
      }
      return out
    }, { name, box })
    expect(missed, name).toEqual([])
  }
  // Clicking the inner edge of each arrow turns the month back and forward again
  const caption = page.locator('[role=grid]').last()
  const before = await caption.getAttribute('aria-label')
  const prev = (await page.getByRole('button', { name: 'Go to the Previous Month' }).last().boundingBox())!
  await page.mouse.click(prev.x + prev.width - 3, prev.y + prev.height / 2)
  await expect(caption).not.toHaveAttribute('aria-label', before!)
  const next = (await page.getByRole('button', { name: 'Go to the Next Month' }).last().boundingBox())!
  await page.mouse.click(next.x + 3, next.y + next.height / 2)
  await expect(caption).toHaveAttribute('aria-label', before!)
}

test('date pickers: the whole of each month arrow turns the month', async ({ page }) => {
  await startFresh(page)
  // Task form date picker
  await page.keyboard.press('ControlOrMeta+Shift+T')
  await page.getByRole('dialog').locator('button:has(svg.lucide-calendar)').last().click()
  await expectArrowsFullyClickable(page)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  // Journal picker (month and year menus in the caption)
  await page.goto('/journal')
  await page.getByTitle('Pick a date').click()
  await expectArrowsFullyClickable(page)
})

test('the display name reaches the tab title and the installed-app manifest', async ({ page }) => {
  await startFresh(page)
  await page.evaluate(() => navigator.serviceWorker.ready)
  // The service worker must control the page to serve the manifest
  await page.reload()
  await expect(page.locator('nav')).toBeVisible()

  await page.goto('/settings')
  await page.getByRole('button', { name: 'General' }).click()
  const name = page.getByLabel('Display name')
  await name.fill('Work Notebook')
  await name.press('Enter')
  await expect(page).toHaveTitle('Work Notebook')

  const manifest = () => page.evaluate(async () => (await fetch('/manifest.webmanifest')).json())
  await expect.poll(async () => (await manifest()).name).toBe('Work Notebook')
  expect((await manifest()).short_name).toBe('Work Notebook')

  // Back to the default: the manifest is the original again
  await name.fill('')
  await name.press('Enter')
  await expect.poll(async () => (await manifest()).name).toBe('MyWorker')
})

test('a backup imports in the browser; Data Health and the snapshot check report on it', async ({ page }) => {
  await startFresh(page)
  // Something saved first, so there is a data file and a snapshot to check
  await page.goto('/journal')
  await journal(page).click()
  await page.keyboard.type('Before the import')
  await expect.poll(async () => (await readFolderJson(page, 'myworker-data.json'))?.journalEntries?.length ?? 0).toBe(1)

  // Import a backup whose project shows an image file that isn't in the folder
  const appVersion = (await readFolderJson(page, 'myworker-data.json')).appVersion
  const backup = {
    version: 3, appVersion,
    dropdownOptions: [], tasks: [], workLogEntries: [], contacts: [], notebookPages: [], savedViews: [], trash: [],
    journalEntries: [{ id: 1, entry_date: '2026-01-05', body: 'Imported journal', created_at: '2026-01-05 08:00:00', updated_at: '2026-01-05 08:00:00' }],
    projects: [{
      id: 1, work_item: 'Imported project', work_desc: 'Chart: ![](asset://gone.png?w=40)', rag_status: 'Green',
      priority_id: null, latest_status: '', product_area_id: null, stakeholders: '[]',
      created_at: '2026-01-05 08:00:00', updated_at: '2026-01-05 08:00:00',
    }],
  }
  await page.goto('/settings?tab=data')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  })
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('Data imported successfully')).toBeVisible()
  await expect.poll(async () => (await readFolderJson(page, 'myworker-data.json'))?.projects?.[0]?.work_item).toBe('Imported project')

  // Data Health lists the missing image and where it is shown
  await page.goto('/health')
  const section = page.locator('section', { has: page.getByRole('heading', { name: 'Missing images' }) })
  await expect(section).toContainText('gone.png')
  await expect(section).toContainText('Imported project')

  // Settings → Storage & Backups reads back the data file and today's snapshot
  await page.goto('/settings?section=storage')
  await page.getByRole('button', { name: 'Check that they read back' }).click()
  await expect(page.getByText(/All \d+ saved copies read back correctly/)).toBeVisible()
})

/** Imports a backup with four projects in one area (Red/Amber/Green, two statuses, two priorities). */
async function importReportProjects(page: Page, workLogEntries: Record<string, unknown>[] = []) {
  const project = (id: number, name: string, rag: string, statusId: number, priorityId: number) => ({
    id, work_item: name, work_desc: '', rag_status: rag, priority_id: priorityId, latest_status: `${name} status`,
    product_area_id: 10, status_id: statusId, stakeholders: '[]', outcome: `${name} outcome`, business_value: `${name} value`,
    created_at: '2026-01-05 08:00:00', updated_at: '2026-01-05 08:00:00',
  })
  const backup = {
    version: 3, appVersion: '0.0.0',
    dropdownOptions: [
      { id: 10, type: 'product_area', label: 'Third Party', sort_order: 0, color: '' },
      { id: 30, type: 'project_status', label: 'Active', sort_order: 0, color: '' },
      { id: 31, type: 'project_status', label: 'Planning', sort_order: 1, color: '' },
      { id: 40, type: 'priority', label: 'High', sort_order: 0, color: '' },
      { id: 41, type: 'priority', label: 'Low', sort_order: 1, color: '' },
    ],
    tasks: [], workLogEntries, contacts: [], notebookPages: [], savedViews: [], trash: [], journalEntries: [],
    projects: [project(1, 'Red One', 'Red', 30, 40), project(2, 'Amber One', 'Amber', 31, 40), project(3, 'Green One', 'Green', 30, 40), project(4, 'Red Low', 'Red', 30, 41)],
  }
  await page.goto('/settings?tab=data')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  })
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('Data imported successfully')).toBeVisible()
}

test('the report export narrows by RAG and status and downloads the brief layout', async ({ page }) => {
  await startFresh(page)
  await importReportProjects(page)

  await page.goto('/reports')
  await page.getByRole('button', { name: 'Quick export…' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('4 of 4 projects included')
  await dialog.getByRole('button', { name: 'Green', exact: true }).click()
  await dialog.getByRole('button', { name: 'Planning', exact: true }).click()
  await dialog.getByRole('button', { name: 'Low', exact: true }).click()
  await expect(dialog).toContainText('1 of 4 projects included')
  await dialog.getByRole('button', { name: 'Brief (one-liner)' }).click()

  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Export All' }).click()])
  const text = await readFile((await download.path())!, 'utf8')
  expect(text).toMatch(/^# Status Report: Brief\n_Generated \d\d\/\d\d\/\d{4}_\n\n## Third Party\n\n### Red One\n/)
  expect(text).toContain('**Desired Outcome:** Red One outcome  | **Value**: Red One value')
  expect(text).toContain('**Status** : *Red One status*')
  expect(text).not.toContain('Amber One')
  expect(text).not.toContain('Green One')
  expect(text).not.toContain('Red Low')
})

test('a weekly report runs from a preset, takes comments, is kept as sent and copies for email', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await startFresh(page)
  // This week's weekly update for Red One fills in its comment
  const update = '**Weekly update**\n\n**What problem are we solving?**\nP\n\n**Why does it matter?**\nW\n\n**What changed?**\nSigned the DPA\n\n**What happens next?**\nRollout'
  const now = await page.evaluate(() => new Date().toISOString().replace('T', ' ').slice(0, 19))
  await importReportProjects(page, [{ id: 1, project_id: 1, note: update, is_system: 0, created_at: now }])

  await page.goto('/reports')
  await page.getByRole('button', { name: 'New preset' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name (also the report\'s title)').fill('Weekly to management')
  await dialog.getByRole('button', { name: 'Green', exact: true }).click()
  await dialog.getByRole('button', { name: 'Low', exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'RAG' }).click()
  await expect(dialog).toContainText('2 projects today')
  await expect(dialog.getByText('**RAG:** Red')).toHaveCount(0)
  await expect(dialog).toContainText('RAG: Red')
  await dialog.getByRole('button', { name: 'Save preset' }).click()

  await page.getByRole('button', { name: 'Run Weekly to management' }).click()
  await expect(page.getByLabel('Red One')).toHaveValue('Signed the DPA')
  await page.getByLabel('Amber One').fill('Waiting on budget <img src=x onerror="window.__pwned=1"> [x](javascript:window.__pwned=2)')
  await expect(page.getByText('Waiting on budget').last()).toBeVisible()
  await page.getByRole('button', { name: 'Finish & save' }).click()
  await expect(page.getByText('kept as sent')).toBeVisible()

  // Saved to the folder file, finished, with the comments in the body
  await expect.poll(async () => (await readFolderJson(page, 'myworker-data.json'))?.reports?.[0]?.finalized_at ?? null).not.toBeNull()
  const saved = (await readFolderJson(page, 'myworker-data.json')).reports[0]
  expect(saved.title).toBe('Weekly to management')
  expect(saved.body).toContain('**Comments:** Waiting on budget')
  expect(saved.body).toContain('**Comments:** Signed the DPA')
  expect(saved.body).not.toContain('Green One')
  expect(saved.body).not.toContain('Red Low')

  // Copy for email: formatted HTML with no Markdown marks, plus plain text
  await page.getByRole('button', { name: 'Copy for email' }).click()
  await expect(page.getByText('Copied — paste it into your email')).toBeVisible()
  const clip = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read()
    return {
      html: await (await item.getType('text/html')).text(),
      text: await (await item.getType('text/plain')).text(),
    }
  })
  expect(clip.html).toContain('<h3')
  expect(clip.html).toContain('<strong>Status:</strong>')
  expect(clip.html).not.toContain('**')
  expect(clip.text).toContain('Status: Red One status')
  expect(clip.text).not.toContain('**')
  // Text typed into a report never carries anything active into the email
  expect(clip.html).not.toMatch(/onerror|javascript:|<script/i)
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()

  // Search finds the finished report
  await page.goto('/search?q=budget')
  await expect(page.getByText('Weekly to management (')).toBeVisible()

  // Run from the command palette's link: a new draft, and running again the same day reopens it
  await page.goto(`/reports?run=${saved.preset_id}`)
  await expect(page.getByRole('button', { name: 'Finish & save' })).toBeVisible()
  await page.goto(`/reports?run=${saved.preset_id}`)
  await expect(page.getByRole('button', { name: 'Finish & save' })).toBeVisible()
  await expect(page.getByRole('button', { name: /· Draft$/ })).toHaveCount(1)
})

test('nav bar: Dashboard, Reports and Archive are in the More menu', async ({ page }) => {
  await startFresh(page)
  const nav = page.locator('nav').first()
  await nav.getByRole('button', { name: 'More screens' }).click()
  await page.getByRole('link', { name: 'Archive' }).click()
  await expect(page).toHaveURL(/\/archive$/)
  // The button names the screen you're on, and the menu closes
  await expect(nav.getByRole('button', { name: 'Archive (more screens)' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Dashboard' })).toHaveCount(0)
  await nav.getByRole('button', { name: 'Archive (more screens)' }).click()
  await page.getByRole('link', { name: 'Dashboard' }).click()
  await expect(page).toHaveURL(/\/reporting$/)
  await nav.getByRole('link', { name: 'Projects' }).click()
  await expect(nav.getByRole('button', { name: 'More screens' })).toBeVisible()
})

test('settings: sections, theme, date format, Dashboard rules and the problem log', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await startFresh(page)

  await page.goto('/settings')
  const sections = page.getByRole('navigation', { name: 'Settings sections' })
  for (const s of ['General', 'Lists', 'Planning', 'Editor', 'Reports', 'Storage & Backups', 'Help & About']) {
    await expect(sections.getByRole('button', { name: s })).toBeVisible()
  }

  // Theme: Dark and back to Light, shared with the nav bar
  await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: 'Dark' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: 'Light' }).click()
  await expect(page.locator('html')).not.toHaveClass(/dark/)

  // Date format applies to the app's dates
  await page.getByRole('radiogroup', { name: 'Date format' }).getByRole('radio', { name: 'YYYY-MM-DD' }).click()
  expect(await page.evaluate(() => localStorage.getItem('myworker:date-format'))).toBe('YYYY-MM-DD')

  // Planning: the Dashboard's review cycle
  await sections.getByRole('button', { name: 'Planning' }).click()
  await page.getByRole('radiogroup', { name: 'Review cycle' }).getByRole('radio', { name: 'Monthly' }).click()
  expect(await page.evaluate(() => localStorage.getItem('myworker:review-cycle-days'))).toBe('30')

  // An old ?tab= link lands on the matching section
  await page.goto('/settings?tab=data')
  await expect(page.getByRole('heading', { name: 'Storage & Backups' })).toBeVisible()

  // A problem is kept and copied with the diagnostics
  await page.evaluate(() => console.error('[MyWorker] Test problem for the log'))
  await page.goto('/settings?section=help')
  await expect(page.getByText('[MyWorker] Test problem for the log')).toBeVisible()
  await page.getByRole('button', { name: 'Copy diagnostics' }).click()
  const text = await page.evaluate(() => navigator.clipboard.readText())
  expect(text).toContain('Version: ')
  expect(text).toContain('Test problem for the log')
  // Never part of the data file's preferences
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('myworker:') && k.includes('issue')))).toEqual([])
})

test('a Journal template starts the day unsaved, #tags search exactly, and General settings apply', async ({ page }) => {
  await startFresh(page)

  // A notebook page to use as the template
  await page.goto('/notebook?new=1')
  await page.getByPlaceholder('Untitled').fill('Daily template')
  await page.locator('#notebook-body').click()
  await page.keyboard.type('Meetings for the day #standup')
  await expect.poll(async () => (await readFolderJson(page, 'myworker-data.json'))?.notebookPages?.[0]?.body ?? '')
    .toContain('#standup')

  // Chosen in Settings → Editor; saved with the data
  await page.goto('/settings?section=editor')
  await page.getByLabel('Journal', { exact: true }).selectOption({ label: 'Daily template' })
  await expect.poll(async () => (await readFolderJson(page, 'myworker-data.json'))?.notebookPages?.[0]?.template_for).toBe('journal')

  // Today's empty Journal shows it, but nothing is saved until something is typed
  await page.goto('/journal')
  await expect(journal(page)).toContainText('Meetings for the day')
  expect((await readFolderJson(page, 'myworker-data.json'))?.journalEntries ?? []).toEqual([])

  // #standup finds the tagged page; the word "standup" alone is not needed
  await page.goto('/search?q=%23standup')
  await expect(page.getByText('Daily template').first()).toBeVisible()
  await expect(page.getByRole('button', { name: '#standup' }).first()).toBeVisible()
  await page.goto('/search?q=%23nothing-here')
  await expect(page.getByText('Daily template')).toHaveCount(0)

  // General: text size and week start
  await page.goto('/settings?section=general')
  await page.getByRole('radiogroup', { name: 'Text size' }).getByRole('radio', { name: 'Large' }).click()
  expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe('112.5%')
  await page.reload()
  expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe('112.5%')
  await page.getByRole('radiogroup', { name: 'Week starts on' }).getByRole('radio', { name: 'Sunday' }).click()
  expect(await page.evaluate(() => localStorage.getItem('myworker:week-start'))).toBe('sunday')
  await page.getByRole('radiogroup', { name: 'Time format' }).getByRole('radio', { name: '24-hour' }).click()
  expect(await page.evaluate(() => localStorage.getItem('myworker:time-format'))).toBe('24h')
})

test('4.2: palette order, done for today, project header, link dialog over fullscreen, copy keeps formatting', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await startFresh(page)
  await importReportProjects(page)

  // Typing "task" puts New Task above the Projects screen
  await page.goto('/')
  await expect(page.getByRole('row', { name: /Red One/ })).toBeVisible()
  const palette = page.getByPlaceholder('Search projects, notes, contacts or jump to…')
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+k')
    await expect(palette).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 10_000 })
  await palette.fill('task')
  await expect(page.getByRole('option').first()).toHaveText(/New Task/)
  await page.keyboard.press('Escape')

  // Done for today hides a project until tomorrow; it can be brought back
  const row = page.getByRole('row', { name: /Red One/ })
  await row.hover()
  await row.getByTitle('Done for today: hide until tomorrow').click()
  await expect(page.getByRole('row', { name: /Red One/ })).toHaveCount(0)
  await expect(page.getByText('1 done for today · show')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Review \(3\)/ })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('row', { name: /Red One/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Bring back all' }).click()
  await expect(page.getByRole('row', { name: /Red One/ })).toBeVisible()

  // Project Detail: Mark Complete is in the Edit dialog, Weekly update on the Work Log
  await page.getByRole('row', { name: /Red One/ }).getByText('Red One', { exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Red One' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Mark Complete/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Weekly update/ })).toBeVisible()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('button', { name: /Mark Complete/ })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()

  // Copying formatted text and pasting it keeps the formatting
  const editor = page.locator('#worklog-entry-note')
  await editor.click()
  await page.keyboard.type('**Signed** off')
  await expect(editor.locator('strong')).toHaveText('Signed')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(editor.locator('strong')).toHaveCount(2)

  // Cmd/Ctrl+Shift+K opens the link dialog over the fullscreen editor
  await page.getByTitle('Expand editor').first().click()
  await page.getByTitle('Enter fullscreen').first().click()
  await page.locator('.fixed.inset-0 .ProseMirror').click()
  await page.keyboard.press('ControlOrMeta+Shift+k')
  const linkDialog = page.getByRole('dialog', { name: 'Insert link' })
  await expect(linkDialog).toBeVisible()
  await linkDialog.getByLabel('URL').click()
  await expect(linkDialog.getByLabel('URL')).toBeFocused()
})

test('renames reach every record and the saved file; a deleted project comes back whole from the Trash', async ({ page }) => {
  await startFresh(page)
  const backup = {
    version: 3, appVersion: '0.0.0',
    dropdownOptions: [{ id: 10, type: 'product_area', label: 'Third Party', sort_order: 0, color: '' }],
    contacts: [], savedViews: [], trash: [], journalEntries: [],
    projects: [{ id: 1, work_item: 'Vendor Review', work_desc: '', rag_status: 'Green', latest_status: '', stakeholders: '[]', product_area_id: 10,
      tags: '["vendor-risk"]', outcome: 'o', business_value: 'b', created_at: '2026-01-05 08:00:00', updated_at: '2026-01-05 08:00:00' }],
    tasks: [{ id: 1, project_id: 1, title: 'Chase supplier', description: '', status: 'open', notes: 'raised in #vendor-risk', tags: '[]', created_at: '2026-01-05 08:00:00', updated_at: '2026-01-05 08:00:00' }],
    workLogEntries: [{ id: 1, project_id: 1, note: 'Discussed #vendor-risk and #vendor-risks', is_system: 0, created_at: '2026-01-06 09:00:00' }],
    notebookPages: [{ id: 1, title: 'Plans', body: 'Next for [[Vendor Review]]; code `[[Vendor Review]]`', created_at: '2026-01-06 09:00:00', updated_at: '2026-01-06 09:00:00' }],
  }
  await page.goto('/settings?tab=data')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('Data imported successfully')).toBeVisible()
  const saved = () => readFolderJson(page, 'myworker-data.json')

  // Tag rename on the Tags screen reaches fields and inline #tags (not a longer tag)
  await page.goto('/tags?tag=vendor-risk')
  await page.getByRole('button', { name: 'Rename / merge' }).click()
  const input = page.getByRole('dialog').getByRole('combobox')
  await input.fill('supplier risk')
  await input.press('Enter')
  await expect(page.getByText(/Renamed .* records? updated/)).toBeVisible()
  await expect.poll(async () => (await saved())?.workLogEntries?.[0]?.note).toBe('Discussed #supplier-risk and #vendor-risks')
  const afterTag = await saved()
  expect(afterTag.projects[0].tags).toBe('["supplier-risk"]')
  expect(afterTag.tasks[0].notes).toBe('raised in #supplier-risk')

  // Project rename in the Edit dialog rewrites [[links]] (not inside code)
  await page.goto('/projects/1')
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel(/Work Item/).fill('Supplier Review')
  await page.getByRole('button', { name: 'Save Changes' }).click()
  await expect.poll(async () => (await saved())?.notebookPages?.[0]?.body)
    .toBe('Next for [[Supplier Review]]; code `[[Vendor Review]]`')

  // Delete → Trash → Restore brings back the project with its task and log
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Delete Project' }).click()
  await page.getByRole('button', { name: 'Move to Trash' }).click()
  await expect.poll(async () => (await saved())?.projects?.length).toBe(0)
  expect((await saved()).trash.length).toBe(1)
  await page.goto('/trash')
  await page.getByRole('button', { name: 'Restore' }).click()
  await expect(page.getByText('Restored "Supplier Review"')).toBeVisible()
  await expect.poll(async () => (await saved())?.projects?.length).toBe(1)
  const restored = await saved()
  expect(restored.tasks.map((t: { title: string }) => t.title)).toEqual(['Chase supplier'])
  expect(restored.workLogEntries.map((w: { note: string }) => w.note)).toEqual(['Discussed #supplier-risk and #vendor-risks'])
  expect(restored.trash).toEqual([])
  await page.goto('/search?q=chase')
  await expect(page.getByText('Chase supplier').first()).toBeVisible()
})

test('markdown: a line break in a quote saves once, pasted Markdown arrives formatted, and both survive a reload', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await startFresh(page)
  const body = async () => ((await readFolderJson(page, 'myworker-data.json'))?.journalEntries?.[0]?.body ?? '').trimEnd()

  // Shift+Enter inside a quote (4.2.2: saved as "> > quoted", one more level each save)
  await page.goto('/journal')
  await journal(page).click()
  await page.keyboard.type('> quoted')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('more')
  await expect.poll(body).toBe('> quoted\\\n> more')

  // Saving again (an edit after a reload) leaves it as it is
  await page.reload()
  await expect(journal(page).locator('blockquote')).toContainText('quoted')
  await expect(journal(page).locator('blockquote blockquote')).toHaveCount(0)
  await journal(page).locator('blockquote').click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('after')
  await expect.poll(body).toBe('> quoted\\\n> more\n\nafter')

  // Plain-text Markdown from another app pastes formatted, lines kept, nothing nested
  await page.keyboard.press('Enter')
  await page.evaluate(() => navigator.clipboard.writeText('- one\n- two\n  - nested\n\n> pasted\n> quote\n\nDana Lee\n12 Main St'))
  await page.keyboard.press('ControlOrMeta+v')
  await expect(journal(page).locator('li li')).toHaveText('nested')
  await expect.poll(body).toBe('> quoted\\\n> more\n\nafter\n\n- one\n- two\n  - nested\n\n> pasted\\\n> quote\n\nDana Lee\\\n12 Main St')

  // Shown the same way after a reload
  await page.reload()
  await expect(journal(page).locator('blockquote')).toHaveCount(2)
  await expect(journal(page).locator('blockquote blockquote')).toHaveCount(0)
  await expect(journal(page).locator('li li')).toHaveText('nested')
})

test('Data Health finds quotes nested by the old line-break bug and fixes the chosen ones', async ({ page }) => {
  await startFresh(page)
  const page1 = { id: 1, title: 'Decisions', body: 'Intro\n\n> > > > Go ahead\\\n> > with [[Contracts]]\n\nEnd', created_at: '2026-01-06 09:00:00', updated_at: '2026-01-06 09:00:00' }
  const page2 = { id: 2, title: 'Meeting', body: '> > Agreed\\\n> today', created_at: '2026-01-07 09:00:00', updated_at: '2026-01-07 09:00:00' }
  const page3 = { id: 3, title: 'Contracts', body: '> > nested on purpose', created_at: '2026-01-08 09:00:00', updated_at: '2026-01-08 09:00:00' }
  const backup = {
    version: 3, appVersion: '0.0.0', dropdownOptions: [], contacts: [], savedViews: [], trash: [], journalEntries: [],
    projects: [], tasks: [], workLogEntries: [], notebookPages: [page1, page2, page3],
  }
  await page.goto('/settings?tab=data')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('Data imported successfully')).toBeVisible()
  const pages = async () => (await readFolderJson(page, 'myworker-data.json'))?.notebookPages as { id: number, body: string, updated_at: string }[] | undefined

  await page.goto('/health')
  const section = page.locator('section', { has: page.getByRole('heading', { name: 'Quotes nested by mistake' }) })
  await expect(section.getByRole('listitem')).toHaveCount(2)
  // Preview: now and fixed
  await expect(section.locator('pre').filter({ hasText: /^> > > > Go ahead/ })).toBeVisible()
  await expect(section.locator('pre').filter({ hasText: /^> Go ahead/ })).toBeVisible()

  // Fix one: only that note changes, its date is kept
  await section.getByRole('listitem').filter({ hasText: 'Meeting' }).getByRole('button', { name: 'Fix' }).click()
  await expect(page.getByText('Fixed the quote in “Meeting”')).toBeVisible()
  await expect.poll(async () => (await pages())?.find(p => p.id === 2)?.body).toBe('> Agreed\\\n> today')
  expect((await pages())!.find(p => p.id === 2)!.updated_at).toBe('2026-01-07 09:00:00')
  expect((await pages())!.find(p => p.id === 1)!.body).toBe(page1.body)
  await expect(section.getByRole('listitem')).toHaveCount(1)

  // Fix all: the other one too; the deliberate nesting (no line break) is never touched
  await section.getByRole('button', { name: 'Fix all' }).click()
  await expect.poll(async () => (await pages())?.find(p => p.id === 1)?.body).toBe('Intro\n\n> Go ahead\\\n> with [[Contracts]]\n\nEnd')
  expect((await pages())!.find(p => p.id === 3)!.body).toBe(page3.body)
  await expect(section.getByText('Nothing to fix.')).toBeVisible()

  // The fixed note shows one quote level
  await page.goto('/notebook?page=1')
  await expect(page.locator('.ProseMirror blockquote')).toHaveCount(1)
})

test('a task\'s area can be changed after it is created, moving it out of a project in another area', async ({ page }) => {
  await startFresh(page)
  const project = (id: number, name: string, areaId: number) => ({
    id, work_item: name, work_desc: '', rag_status: 'Green', priority_id: null, latest_status: '',
    product_area_id: areaId, stakeholders: '[]', created_at: '2026-01-05 08:00:00', updated_at: '2026-01-05 08:00:00',
  })
  const backup = {
    version: 3, appVersion: '0.0.0',
    dropdownOptions: [
      { id: 10, type: 'product_area', label: 'Operations', sort_order: 0, color: '' },
      { id: 11, type: 'product_area', label: 'Legal', sort_order: 1, color: '' },
    ],
    tasks: [{ id: 1, project_id: 1, title: 'Chase supplier', description: '', status: 'open', notes: '', tags: '[]', created_at: '2026-01-05 08:00:00', updated_at: '2026-01-05 08:00:00' }],
    workLogEntries: [], contacts: [], notebookPages: [], savedViews: [], trash: [], journalEntries: [],
    projects: [project(1, 'Vendor Review', 10), project(2, 'Ops Audit', 10), project(3, 'Contract Review', 11)],
  }
  await page.goto('/settings?tab=data')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  })
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('Data imported successfully')).toBeVisible()
  const savedTask = async () => (await readFolderJson(page, 'myworker-data.json'))?.tasks?.find((t: { id: number }) => t.id === 1)

  // A task in a project shows the project's area, and it can be changed
  await page.goto('/projects/1?task=1')
  const dialog = page.getByRole('dialog')
  const area = dialog.locator('#task-area')
  const projectButton = dialog.getByRole('combobox').nth(1)
  await expect(area).toContainText('Operations')
  await expect(area).toBeEnabled()

  // The same area again keeps the project
  await area.click()
  await page.getByRole('option', { name: 'Operations' }).click()
  await expect(projectButton).toContainText('Vendor Review')

  // Another area takes it out of the project; only that area's projects are offered
  await area.click()
  await page.getByRole('option', { name: 'Legal' }).click()
  await expect(projectButton).toContainText('Inbox (no project)')
  await projectButton.click()
  await expect(page.getByRole('option', { name: 'Contract Review' })).toBeVisible()
  await expect(page.getByRole('option', { name: 'Ops Audit' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect.poll(async () => (await savedTask())?.product_area_id).toBe(11)
  expect((await savedTask()).project_id).toBeNull()

  // Moved into a project in the new area
  await page.goto('/projects/1?task=1')
  await expect(area).toContainText('Legal')
  await projectButton.click()
  await page.getByRole('option', { name: 'Contract Review' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect.poll(async () => (await savedTask())?.project_id).toBe(3)

  // Leaving the project keeps the task in that project's area
  await page.goto('/projects/3?task=1')
  await projectButton.click()
  await page.getByRole('option', { name: /Inbox \(no project\)/ }).click()
  await expect(area).toContainText('Legal')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect.poll(async () => (await savedTask())?.project_id).toBeNull()
  expect((await savedTask()).product_area_id).toBe(11)
})

test('Notebook: date sections open and close, a pinned note stays on top in every sort, and the Markdown copy has an Overview', async ({ page }) => {
  await startFresh(page)
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19)
  const note = (id: number, title: string, at: string) => ({ id, title, body: `${title} text`, created_at: at, updated_at: at })
  const backup = {
    version: 3, appVersion: '0.0.0',
    dropdownOptions: [], tasks: [], workLogEntries: [], contacts: [], savedViews: [], trash: [], journalEntries: [], projects: [],
    notebookPages: [note(1, 'Scratch pad', '2024-02-01 09:00:00'), note(2, 'Today note', now), note(3, 'Old idea', '2024-03-01 09:00:00')],
  }
  await page.goto('/settings?tab=data')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  })
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('Data imported successfully')).toBeVisible()

  await page.goto('/notebook')
  const section = (name: string) => page.getByRole('region', { name })
  const header = (name: string) => page.getByRole('button', { name: new RegExp(`^${name}\\s*\\d+$`) })
  // Today is open; an earlier year starts collapsed
  await expect(section('Today')).toContainText('Today note')
  await expect(header('2024')).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByText('Old idea', { exact: true })).toHaveCount(0)
  await header('2024').click()
  await expect(section('2024')).toContainText('Old idea')
  // Collapse all, then expand all
  await page.getByTitle('Collapse all sections').click()
  await expect(page.getByText('Today note', { exact: true })).toHaveCount(0)
  await page.getByTitle('Expand all sections').click()
  await expect(section('2024')).toContainText('Scratch pad')
  // Filtering shows every match, collapsed or not
  await header('2024').click()
  await page.getByPlaceholder('Filter…').fill('idea')
  await expect(section('2024')).toContainText('Old idea')
  await page.getByPlaceholder('Filter…').fill('')

  // Pin the scratch pad: it moves to the top, and pinning isn't an edit
  await header('2024').click()
  const scratch = section('2024').locator('div.group', { hasText: 'Scratch pad' })
  await scratch.hover()
  await scratch.getByTitle('Pin to the top of the list').click()
  await expect(page.getByRole('region').first()).toHaveAccessibleName('Pinned')
  await expect(section('Pinned')).toContainText('Scratch pad')
  const saved = async () => (await readFolderJson(page, 'myworker-data.json'))?.notebookPages?.find((p: { id: number }) => p.id === 1)
  await expect.poll(async () => (await saved())?.pinned).toBe(1)
  expect((await saved()).updated_at).toBe('2024-02-01 09:00:00')

  // Still first when sorted by name, and after a reload
  await page.getByTitle(/^Sort:/).click()
  await page.getByRole('button', { name: 'Name' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('region').first()).toHaveAccessibleName('Pinned')
  await expect(section('All notes')).toContainText('Old idea')
  await page.reload()
  await expect(page.getByRole('region').first()).toHaveAccessibleName('Pinned')

  // The Markdown copy: README for an assistant, an Overview, and the pin
  await page.goto('/settings?section=storage')
  await page.getByRole('button', { name: 'Update now' }).click()
  await expect(page.getByText(/Markdown copy updated/)).toBeVisible()
  const text = (...path: string[]) => page.evaluate(async parts => {
    let dir = await navigator.storage.getDirectory()
    for (const name of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(name)
    return (await (await dir.getFileHandle(parts[parts.length - 1])).getFile()).text()
  }, path)
  const readme = await text('MyWorkerMarkdown', 'README.md')
  expect(readme).toContain('about once an hour')
  expect(readme.replace(/\.\.\/MyWorkerAssets\//, '')).not.toMatch(/MyWorker|Obsidian/i)
  expect(await text('MyWorkerMarkdown', 'Overview.md')).toContain('# Overview')
  expect(await text('MyWorkerMarkdown', 'Notes', 'Scratch pad.md')).toContain('pinned: true')
})

test('Notebook: notes filter by #tag, and a note lists related notes with the reason', async ({ page }) => {
  await startFresh(page)
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19)
  const note = (id: number, title: string, body: string) => ({ id, title, body, created_at: now, updated_at: now })
  const backup = {
    version: 3, appVersion: '0.0.0',
    dropdownOptions: [], tasks: [], workLogEntries: [], contacts: [], savedViews: [], trash: [], journalEntries: [], projects: [],
    notebookPages: [
      note(1, 'Vendor meeting', 'With [[Vendor Review]] #vendor-risk'),
      note(2, 'Risk log', 'Entries for [[Vendor Review]] #Vendor-Risk'),
      note(3, 'Legal list', '#legal items'),
      note(4, 'Lunch', 'soup'),
    ],
  }
  await page.goto('/settings?tab=data')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  })
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('Data imported successfully')).toBeVisible()

  await page.goto('/notebook')
  const list = page.getByRole('region', { name: 'Today' })
  await expect(list).toContainText('Lunch')
  // The tag menu lists every tag in the notes with its count
  await page.getByTitle('Show notes with a tag').click()
  await expect(page.getByRole('button', { name: /#vendor risk\s*2/ })).toBeVisible()
  await page.getByRole('button', { name: /#vendor risk\s*2/ }).click()
  await expect(list).toContainText('Vendor meeting')
  await expect(list).toContainText('Risk log')
  await expect(list).not.toContainText('Lunch')
  await expect(list).not.toContainText('Legal list')
  await page.getByTitle('Show all notes').click()
  await expect(list).toContainText('Lunch')

  // Related notes: the shared tag and link are the reason; a tag filters the list
  await list.getByText('Vendor meeting').click()
  await page.getByRole('button', { name: 'Related notes (1)' }).click()
  const related = page.getByRole('listitem').filter({ hasText: 'Risk log' })
  await expect(related).toContainText('#vendor risk')
  await expect(related).toContainText('Vendor Review')
  await related.getByTitle('Show notes with this tag').click()
  await expect(list).not.toContainText('Lunch')
  await related.getByRole('button', { name: 'Risk log' }).click()
  await expect(page).toHaveURL(/page=2/)
})

test('a checklist line in a note or the Journal becomes a task, and the line is ticked off once it is saved', async ({ page }) => {
  await startFresh(page)
  const project = (id: number, name: string) => ({
    id, work_item: name, work_desc: '', rag_status: 'Green', priority_id: null, latest_status: '', product_area_id: null,
    stakeholders: '[]', created_at: '2026-01-05 08:00:00', updated_at: '2026-01-05 08:00:00',
  })
  const backup = {
    version: 3, appVersion: '0.0.0',
    dropdownOptions: [], tasks: [], workLogEntries: [], contacts: [], savedViews: [], trash: [], journalEntries: [],
    projects: [project(1, 'Vendor Review'), project(2, 'Audit Prep')],
    notebookPages: [{
      id: 1, title: 'Vendor meeting', created_at: '2026-01-05 08:00:00', updated_at: '2026-01-05 08:00:00',
      body: 'Notes on [[Vendor Review]]\n\n- [ ] Send DPA to legal #legal 📅 2026-12-20\n- [ ] Book follow-up',
    }],
  }
  await page.goto('/settings?tab=data')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  })
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('Data imported successfully')).toBeVisible()
  const saved = async () => readFolderJson(page, 'myworker-data.json')

  await page.goto('/notebook?page=1')
  const item = (text: string) => page.locator('li[data-checked]', { hasText: text })
  const dialog = page.getByRole('dialog')

  // The button shows when the line is hovered
  await expect(item('Book follow-up').getByRole('button', { name: '→ Task' })).toHaveCSS('opacity', '0')
  await item('Book follow-up').hover()
  await expect(item('Book follow-up').getByRole('button', { name: '→ Task' })).toHaveCSS('opacity', '1')
  // Cancelling leaves the line as it was
  await item('Book follow-up').getByRole('button', { name: '→ Task' }).click()
  await expect(dialog.locator('#task-title')).toHaveValue('Book follow-up')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(item('Book follow-up')).toHaveAttribute('data-checked', 'false')

  // Saving creates the task from the line and ticks the line
  await item('Send DPA').hover()
  await item('Send DPA').getByRole('button', { name: '→ Task' }).click()
  await expect(dialog.locator('#task-title')).toHaveValue('Send DPA to legal')
  await expect(dialog.getByRole('combobox').nth(1)).toContainText('Vendor Review')
  await dialog.getByRole('button', { name: 'Create Task' }).click()
  await expect(item('Send DPA')).toHaveAttribute('data-checked', 'true')
  await expect(item('Send DPA').getByRole('button', { name: '→ Task' })).toHaveCount(0)
  await expect.poll(async () => (await saved())?.tasks?.length).toBe(1)
  const task = (await saved()).tasks[0]
  expect(task).toMatchObject({ title: 'Send DPA to legal', project_id: 1, due_date: '2026-12-20', notes: 'From [[Vendor meeting]]' })
  expect(JSON.parse(task.tags)).toEqual(['legal'])
  await expect.poll(async () => (await saved())?.notebookPages?.[0]?.body).toMatch(/- \[x\] Send DPA to legal #legal 📅 2026-12-20/)
  expect((await saved()).notebookPages[0].body).toMatch(/- \[ \] Book follow-up/)
  // The button is never saved into the note
  expect((await saved()).notebookPages[0].body).not.toContain('→ Task')

  // The same from the Journal
  await page.goto('/journal')
  await journal(page).click()
  await page.keyboard.type('[ ] Prep for [[Audit Prep]]')
  const jItem = page.locator('li[data-checked]', { hasText: 'Prep for' })
  await jItem.hover()
  await jItem.getByRole('button', { name: '→ Task' }).click()
  await expect(dialog.locator('#task-title')).toHaveValue('Prep for Audit Prep')
  await expect(dialog.getByRole('combobox').nth(1)).toContainText('Audit Prep')
  await dialog.getByRole('button', { name: 'Create Task' }).click()
  await expect(jItem).toHaveAttribute('data-checked', 'true')
  await expect.poll(async () => (await saved())?.tasks?.length).toBe(2)
  expect((await saved()).tasks.find((t: { title: string }) => t.title === 'Prep for Audit Prep')).toMatchObject({ project_id: 2 })
})

test('the link dialog inserts the link on Enter from either box, in the rich editor and raw markdown', async ({ page }) => {
  await startFresh(page)
  await page.goto('/notebook')
  await page.getByTitle('New page').click()
  const editor = page.locator('.ProseMirror').last()
  const dialog = page.getByRole('dialog', { name: 'Insert link' })

  // Selected text: the URL box has focus; Enter inserts
  await editor.click()
  await page.keyboard.type('hello world')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press('ControlOrMeta+Shift+k')
  await expect(dialog.getByLabel('URL')).toBeFocused()
  await expect(dialog.getByLabel('URL')).toHaveAttribute('autocomplete', 'off')
  await expect(dialog.getByLabel('Text to display')).toHaveAttribute('autocomplete', 'off')
  await page.keyboard.type('example.com')
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  await expect(editor.locator('a[href="https://example.com"]')).toHaveText('hello world')

  // Nothing selected: fill the URL, go back to the text box, Enter there inserts too
  await expect(editor).toBeFocused()
  await page.keyboard.press('End')
  await page.keyboard.type(' ')
  await page.keyboard.press('ControlOrMeta+Shift+k')
  await expect(dialog.getByLabel('Text to display')).toBeFocused()
  await dialog.getByLabel('URL').fill('example.org')
  await dialog.getByLabel('Text to display').fill('second')
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  await expect(editor.locator('a[href="https://example.org"]')).toHaveText('second')

  // Without a URL, Enter does nothing and the dialog stays open
  await expect(editor).toBeFocused()
  await page.keyboard.type(' ')
  await page.keyboard.press('ControlOrMeta+Shift+k')
  await expect(dialog.getByLabel('Text to display')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  // Raw markdown
  await page.getByTitle('Edit raw markdown (view/edit URLs and source)').first().click()
  const raw = page.locator('textarea').last()
  await raw.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.press('ControlOrMeta+Shift+k')
  await page.keyboard.type('raw')
  await page.keyboard.press('Tab')
  await page.keyboard.type('example.net')
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  await expect(raw).toHaveValue(/\[raw\]\(https:\/\/example\.net\)$/)
})

test('a web link in a note opens in a new browser tab when clicked; the note is unchanged', async ({ page, context }) => {
  await startFresh(page)
  await context.route('https://example.com/**', r => r.fulfill({ contentType: 'text/html', body: '<title>Example</title>ok' }))
  await page.goto('/notebook')
  await page.getByTitle('New page').click()
  const editor = page.locator('.ProseMirror').last()
  await editor.click()
  await page.keyboard.type('see the site')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press('ControlOrMeta+Shift+k')
  await page.keyboard.type('example.com/report')
  await page.keyboard.press('Enter')
  const link = editor.locator('a[href="https://example.com/report"]')
  await expect(link).toHaveText('see the site')
  await expect(editor).toBeFocused()
  await page.keyboard.press('End')
  await page.keyboard.type(' after')
  await expect(editor).toHaveText('see the site after')

  // A plain click opens it in a new tab (not inside the app) and leaves the text alone
  const [tab] = await Promise.all([context.waitForEvent('page'), link.click()])
  await tab.waitForLoadState()
  expect(tab.url()).toBe('https://example.com/report')
  expect(await tab.evaluate(() => window.opener)).toBeNull()
  await tab.close()
  await expect(page).toHaveURL(/\/notebook/)
  await expect(editor).toHaveText('see the site after')

  // Right-click and Alt-click don't open anything (Copy link / place the caret)
  let opened = 0
  context.on('page', () => { opened++ })
  await link.click({ button: 'right' })
  await page.keyboard.press('Escape')
  await link.click({ modifiers: ['Alt'] })
  await page.keyboard.type('X')
  await expect(editor).toContainText('X')
  expect(opened).toBe(0)
})

test('a checklist pasted from another app (invisible characters on its blank lines) saves and shows without gaps', async ({ page }) => {
  await startFresh(page)
  const backup = {
    version: 3, appVersion: '0.0.0', dropdownOptions: [], contacts: [], savedViews: [], trash: [], journalEntries: [], tasks: [], workLogEntries: [], notebookPages: [],
    projects: [{ id: 1, work_item: 'P', work_desc: '', rag_status: 'Green', latest_status: '', stakeholders: '[]', product_area_id: null,
      tags: '[]', outcome: 'o', business_value: 'b', created_at: '2026-01-05 08:00:00', updated_at: '2026-01-05 08:00:00' }],
  }
  await page.goto('/settings?tab=data')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('Data imported successfully')).toBeVisible()
  await page.goto('/projects/1')
  const box = page.locator('#worklog-entry-note')
  await box.click()
  await box.evaluate(el => {
    const dt = new DataTransfer()
    dt.setData('text/plain', '- [ ] Alpha task\r\n\u00a0\r\n- [ ] Beta task\r\n\u200b\r\n- [x] Gamma task\r\n')
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  })
  await expect(box.locator('li')).toHaveCount(3)
  await expect(box.locator('li br:not(.ProseMirror-trailingBreak)')).toHaveCount(0)
  await page.getByRole('button', { name: '+ Add Entry' }).click()
  await expect.poll(async () => (await readFolderJson(page, 'myworker-data.json'))?.workLogEntries?.[0]?.note)
    .toBe('- [ ] Alpha task\n- [ ] Beta task\n- [x] Gamma task')
  // The saved entry shows the three tasks one under another
  const entry = page.locator('.prose').filter({ hasText: 'Gamma task' }).first()
  const tops = await entry.locator('li').evaluateAll(els => els.map(e => e.getBoundingClientRect().top))
  expect(tops).toHaveLength(3)
  expect(tops[2] - tops[0]).toBeLessThan(70)
})

test('Projects screen: sections by Area open and close and are remembered; the screen can show only projects or only tasks', async ({ page }) => {
  await startFresh(page)
  const project = (id: number, name: string, areaId: number | null) => ({
    id, work_item: name, work_desc: '', rag_status: 'Green', latest_status: '', stakeholders: '[]', product_area_id: areaId,
    tags: '[]', outcome: 'o', business_value: 'b', created_at: '2026-01-05 08:00:00', updated_at: '2026-01-05 08:00:00',
  })
  const backup = {
    version: 3, appVersion: '0.0.0',
    dropdownOptions: [
      { id: 10, type: 'product_area', label: 'Third Party', sort_order: 1, color: '' },
      { id: 11, type: 'product_area', label: 'Cyber', sort_order: 0, color: '' },
      { id: 12, type: 'product_area', label: 'Unused', sort_order: 2, color: '' },
    ],
    projects: [project(1, 'Alpha vendor', 10), project(2, 'Zed firewall', 11), project(3, 'Loose project', null)],
    tasks: [{ id: 1, project_id: null, product_area_id: null, title: 'Inbox chore', description: '', status: 'open', notes: '', tags: '[]', created_at: '2026-01-05 08:00:00', updated_at: '2026-01-05 08:00:00' }],
    workLogEntries: [], contacts: [], notebookPages: [], savedViews: [], trash: [], journalEntries: [],
  }
  await page.goto('/settings?tab=data')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('Data imported successfully')).toBeVisible()

  await page.goto('/')
  // Sections follow the Area list order, No area last; an unused area has no section
  const sections = page.getByRole('button', { name: /^(Cyber|Third Party|No area|Unused) \(\d+\)$/ })
  await expect(sections).toHaveText([/^Cyber\s*\(1\)$/, /^Third Party\s*\(1\)$/, /^No area\s*\(1\)$/])
  const rows = page.getByRole('row').filter({ hasText: /Alpha vendor|Zed firewall|Loose project/ })
  await expect(rows).toHaveText([/Zed firewall/, /Alpha vendor/, /Loose project/])

  // The Review steps through the projects in section order
  await page.getByRole('button', { name: /^Review \(3\)/ }).click()
  await expect(page.getByRole('dialog')).toContainText('Zed firewall')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()

  // Closing a section hides its projects, and it stays closed after a reload
  const cyber = page.getByRole('button', { name: 'Cyber (1)' })
  await cyber.click()
  await expect(cyber).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('row', { name: /Zed firewall/ })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('row', { name: /Alpha vendor/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /Zed firewall/ })).toHaveCount(0)

  // Close all / open all
  await page.getByTitle('Close all area sections').click()
  await expect(rows).toHaveCount(0)
  await page.getByTitle('Open all area sections').click()
  await expect(rows).toHaveCount(3)

  // By area off: one list in the sort order, no sections
  await page.getByRole('button', { name: 'By area' }).click()
  await expect(sections).toHaveCount(0)
  await expect(rows).toHaveText([/Alpha vendor/, /Loose project/, /Zed firewall/])
  await page.getByRole('button', { name: 'By area' }).click()
  await expect(sections).toHaveCount(3)

  // Show only the projects, or only General Tasks; the choice is remembered
  const show = page.getByRole('group', { name: 'Show' })
  const generalTasks = page.getByText('General Tasks', { exact: true })
  await expect(generalTasks).toBeVisible()
  await show.getByRole('button', { name: 'Projects' }).click()
  await expect(generalTasks).toBeHidden()
  await expect(rows).toHaveCount(3)
  await show.getByRole('button', { name: 'Tasks' }).click()
  await expect(generalTasks).toBeVisible()
  await expect(page.getByText('Inbox chore')).toBeVisible()
  await expect(rows).toHaveCount(0)
  await page.reload()
  await expect(page.getByText('Inbox chore')).toBeVisible()
  await expect(page.getByRole('row', { name: /Alpha vendor/ })).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Tasks' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Both' }).click()
  await expect(page.getByRole('row', { name: /Alpha vendor/ })).toBeVisible()
  await expect(page.getByText('Inbox chore')).toBeVisible()
})

test('Projects screen: the newest entry, linked note or mention shows as one plain line with links kept; a linked note counts as activity', async ({ page }) => {
  await startFresh(page)
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().replace('T', ' ').slice(0, 19)
  const project = (id: number, name: string) => ({
    id, work_item: name, work_desc: '', rag_status: 'Green', latest_status: '', stakeholders: '[]', product_area_id: null,
    tags: '[]', outcome: 'o', business_value: 'b', created_at: ago(90), updated_at: ago(90),
  })
  const backup = {
    version: 3, appVersion: '0.0.0', dropdownOptions: [], contacts: [], savedViews: [], trash: [], tasks: [],
    projects: [project(1, 'Heading Log'), project(2, 'Meeting Notes'), project(3, 'Journal Talk'), project(4, 'Quiet Control')],
    workLogEntries: [
      { id: 1, project_id: 1, note: '## Vendor call\n\nAgreed **new** dates with [[Meeting Notes]] and https://example.com/x', is_system: 0, created_at: ago(1) },
      { id: 2, project_id: 2, note: 'Old entry', is_system: 0, created_at: ago(40) },
      { id: 3, project_id: 3, note: 'Older entry', is_system: 0, created_at: ago(5) },
      { id: 4, project_id: 4, note: 'Quiet entry', is_system: 0, created_at: ago(40) },
    ],
    notebookPages: [{ id: 1, title: 'Vendor sync', body: '# Vendor sync\n\n- Attendees for [[Meeting Notes]]: _Sam_', created_at: ago(60), updated_at: ago(0) }],
    journalEntries: [{ id: 1, entry_date: ago(0).slice(0, 10), body: 'Talked about\n> [[Journal Talk]] scope', updated_at: ago(0) }],
  }
  await page.goto('/settings?tab=data')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('Data imported successfully')).toBeVisible()

  await page.goto('/')
  const line = (name: string) => page.locator('tbody', { has: page.getByTitle(name, { exact: true }) }).getByTestId('latest-line')
  // A work log entry: the heading is skipped, markers are gone, links stay links
  await expect(line('Heading Log')).toHaveText('Agreed new dates with Meeting Notes and https://example.com/x')
  await expect(line('Heading Log').locator('h1, h2, strong, .prose')).toHaveCount(0)
  await expect(line('Heading Log').getByRole('link', { name: 'https://example.com/x' })).toHaveAttribute('href', 'https://example.com/x')
  // A linked note edited today is newer than the project's own entry
  await expect(line('Meeting Notes')).toHaveText('Vendor sync — Attendees for Meeting Notes: Sam')
  // A Journal mention today
  await expect(line('Journal Talk')).toContainText('Journal ')
  await expect(line('Journal Talk')).toContainText('— Journal Talk scope')
  await expect(line('Quiet Control')).toHaveText('Quiet entry')

  // The wiki link opens its project, not the row's project
  await line('Heading Log').getByRole('link', { name: 'Meeting Notes' }).click()
  await expect(page).toHaveURL(/\/projects\/2$/)
  // The note's title opens the note
  await page.goto('/')
  await line('Meeting Notes').getByRole('link', { name: 'Vendor sync' }).click()
  await expect(page).toHaveURL(/\/notebook\?page=1$/)

  // Dashboard: the linked note counts as activity; the control project is still quiet
  await page.goto('/reporting')
  await expect(page.getByText(/No activity in \d+d/)).toHaveCount(1)
  await expect(page.getByText(/No activity in \d+d/)).toContainText('last: work log entry')
})

test('Project Detail: a very long description opens in its own scroll box, so Show less stays in reach', async ({ page }) => {
  await startFresh(page)
  const desc = Array.from({ length: 150 }, (_, i) => `Line ${i + 1} of the description`).join('\n\n')
  const backup = {
    version: 3, appVersion: '0.0.0', dropdownOptions: [], contacts: [], savedViews: [], trash: [], tasks: [], workLogEntries: [], notebookPages: [], journalEntries: [],
    projects: [{ id: 1, work_item: 'Long One', work_desc: desc, rag_status: 'Green', latest_status: '', stakeholders: '[]', tags: '[]', outcome: 'o', business_value: 'b',
      created_at: '2026-01-05 08:00:00', updated_at: '2026-01-05 08:00:00' }],
  }
  await page.goto('/settings?tab=data')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('Data imported successfully')).toBeVisible()

  await page.setViewportSize({ width: 1300, height: 800 })
  await page.goto('/projects/1')
  await page.getByRole('button', { name: 'Show more ↓' }).click()
  const box = page.getByTestId('project-description')
  await expect(box).toContainText('Line 150 of the description')
  // The box scrolls; the toggle and the work log stay on screen
  expect(await box.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  await box.evaluate(el => { el.scrollTop = el.scrollHeight })
  await expect(page.getByText('Line 150 of the description')).toBeInViewport()
  const less = page.getByRole('button', { name: 'Show less ↑' })
  await expect(less).toBeInViewport()
  await expect(page.getByText('Work Log', { exact: true }).first()).toBeInViewport()
  await less.click()
  await expect(page.getByRole('button', { name: 'Show more ↓' })).toBeInViewport()
})

// ── Long text audit: everything typed can always be scrolled into view ─────
/**
 * Fails when `locator` can't be brought on screen by scrolling: some ancestor
 * cuts it off (overflow hidden / clip) or a scroll box's range ends before it.
 * Then scrolls to it and checks it is visible.
 */
async function expectReachable(locator: import('@playwright/test').Locator, what: string) {
  await expect(locator, what).toBeAttached()
  const blocked = await locator.evaluate(el => {
    const name = (a: Element) => `${a.tagName.toLowerCase()}.${String(a.className).split(' ').slice(0, 6).join('.')}`
    const r = el.getBoundingClientRect()
    let top = r.top, bottom = r.bottom
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a)
      if (cs.overflowY === 'visible') continue
      const ar = a.getBoundingClientRect()
      if (bottom > ar.bottom + 1 || top < ar.top - 1) {
        if (cs.overflowY !== 'auto' && cs.overflowY !== 'scroll') return `cut off by ${name(a)} (overflow-y ${cs.overflowY})`
        if (bottom - ar.bottom > a.scrollHeight - a.clientHeight - a.scrollTop + 2) return `past the end of scroll box ${name(a)}`
        top = Math.max(top, ar.top); bottom = Math.min(bottom, ar.bottom)
      }
    }
    if (bottom > innerHeight + 1) {
      const root = document.scrollingElement!
      if (root.scrollHeight - innerHeight < bottom - innerHeight - 2 || getComputedStyle(document.body).overflowY === 'hidden')
        return 'below the window, and the page does not scroll'
    }
    return null
  })
  expect(blocked, what).toBeNull()
  await locator.scrollIntoViewIfNeeded()
  await expect(locator, what).toBeInViewport()
}

test('long text: every large text field and view can be scrolled to its end, with its buttons in reach', async ({ page }) => {
  test.setTimeout(120_000)
  await startFresh(page)
  const long = (tag: string, lines = 120) => Array.from({ length: lines }, (_, i) => `${tag} line ${i + 1}`).join('\n\n') + `\n\nEND-${tag}`
  const longLine = (tag: string) => `${'word '.repeat(400)}END-${tag}`
  const at = '2026-01-05 08:00:00'
  const today = new Date(); const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const backup = {
    version: 3, appVersion: '0.0.0', savedViews: [], trash: [],
    dropdownOptions: [{ id: 10, type: 'product_area', label: 'Area', sort_order: 0, color: '' }],
    projects: [{ id: 1, work_item: 'Long Project', work_desc: long('DESC'), rag_status: 'Green', latest_status: longLine('STATUS'), stakeholders: '[]',
      product_area_id: 10, tags: '[]', outcome: longLine('OUTCOME'), business_value: longLine('VALUE'), weekly_update: 1, created_at: at, updated_at: at }],
    tasks: [{ id: 1, project_id: 1, title: 'Long task', description: long('TDESC'), notes: long('TNOTES'), status: 'open', tags: '[]', created_at: at, updated_at: at }],
    workLogEntries: [{ id: 1, project_id: 1, note: long('LOG'), is_system: 0, created_at: at }],
    notebookPages: [{ id: 1, title: 'Long note', body: long('NOTE'), is_home: 1, created_at: at, updated_at: at }],
    journalEntries: [{ id: 1, entry_date: ymd, body: long('JOURNAL'), created_at: at, updated_at: at }],
    contacts: [{ id: 1, name: 'Long Contact', role: '', group_name: '', notes: long('CNOTES'), whos_who: '', tags: '[]', created_at: at, updated_at: at }],
  }
  await page.goto('/settings?tab=data')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('Data imported successfully')).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 720 })
  const end = (tag: string) => page.getByText(`END-${tag}`, { exact: false }).last()

  // Project Detail: header (description opened, status, outcome, value), the work log, the task list
  await page.goto('/projects/1')
  await page.getByRole('button', { name: 'Show more ↓' }).click()
  for (const tag of ['DESC', 'STATUS', 'OUTCOME', 'VALUE', 'LOG']) await expectReachable(end(tag), `Project Detail ${tag}`)
  await expectReachable(page.getByRole('button', { name: 'Show less ↑' }), 'Show less')
  await expectReachable(page.locator('#worklog-entry-note'), 'new work log entry box')
  await expectReachable(page.getByText('Long task').first(), 'task row')

  // Editing the work log entry: the end of the text and Save
  await page.getByText('LOG line 1', { exact: true }).hover()
  await page.getByTitle('Edit entry').click()
  await expectReachable(end('LOG'), 'work log edit text')
  await expectReachable(page.getByRole('button', { name: 'Save', exact: true }), 'work log edit Save')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()

  // A long new work log entry while typing
  await page.locator('#worklog-entry-note').click()
  await page.keyboard.insertText(long('NEWLOG', 60))
  await expectReachable(end('NEWLOG'), 'new work log entry text')
  await expectReachable(page.getByRole('button', { name: '+ Add Entry' }), 'new work log entry Add')

  // Task modal: description and notes, and Save
  await page.getByText('Long task').first().click()
  const task = page.getByRole('dialog')
  await expect(task).toBeVisible()
  for (const tag of ['TDESC', 'TNOTES']) await expectReachable(task.getByText(`END-${tag}`).last(), `Task modal ${tag}`)
  await expectReachable(task.getByRole('button', { name: /^Save/ }).first(), 'Task modal Save')
  await page.keyboard.press('Escape')
  await expect(task).toBeHidden()

  // Edit project dialog
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const pm = page.getByRole('dialog')
  for (const tag of ['DESC']) await expectReachable(pm.getByText(`END-${tag}`).last(), `Project modal ${tag}`)
  await expectReachable(pm.getByRole('button', { name: /^Save/ }).first(), 'Project modal Save')
  await page.keyboard.press('Escape')

  // Close Project dialog: its box dragged taller than the window still leaves the buttons in reach
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: '✓ Mark Complete' }).click()
  const close = page.getByRole('dialog', { name: 'Close Project' })
  await expect(close).toBeVisible()
  await close.locator('textarea').evaluate(el => { (el as HTMLElement).style.height = '3000px' })
  await expectReachable(close.getByRole('button', { name: 'Cancel' }), 'Close Project Cancel')
  await close.getByRole('button', { name: 'Cancel' }).click()

  // Weekly update dialog
  await page.getByRole('button', { name: /Weekly update/ }).click()
  const wu = page.getByRole('dialog')
  await expect(wu).toBeVisible()
  await expectReachable(wu.getByRole('button', { name: 'Copy & save to work log' }), 'Weekly update Save')
  await page.keyboard.press('Escape')

  // Notebook page
  await page.goto('/notebook?page=1')
  await expectReachable(end('NOTE'), 'Notebook page')

  // Journal and its Home note
  await page.goto('/journal')
  await expectReachable(end('JOURNAL'), 'Journal entry')
  await expectReachable(end('NOTE'), 'Journal Home note')

  // Contacts: shown and edited
  await page.goto('/contacts')
  await page.getByText('Long Contact').first().click()
  await expectReachable(end('CNOTES'), 'Contact notes')
  await page.getByText('Long Contact').first().hover()
  await page.getByTitle('Edit contact').first().click()
  await expectReachable(end('CNOTES'), 'Contact edit notes')
  await expectReachable(page.getByRole('button', { name: /^Save/ }).first(), 'Contact Save')

  // Weekly Review card
  await page.goto('/')
  await page.getByRole('button', { name: /^Review \(1\)/ }).click()
  const review = page.getByRole('dialog')
  await expect(review).toBeVisible()
  for (const tag of ['STATUS', 'LOG']) await expectReachable(review.getByText(`END-${tag}`).last(), `Review ${tag}`)
  await expectReachable(review.getByRole('button', { name: /Reviewed & next|Reviewed/ }).first(), 'Review button')
})
