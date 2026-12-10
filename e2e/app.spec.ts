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
  await page.getByRole('button', { name: 'Choose storage folder' }).click()
  await expect(page.locator('nav')).toBeVisible()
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
  await page.goto('/digest')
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
  await page.goto('/digest')
  await expect(journal(page)).toContainText('Met legal about vendor risk')
  await context.setOffline(false)
})

test('the display name reaches the tab title and the installed-app manifest', async ({ page }) => {
  await startFresh(page)
  await page.evaluate(() => navigator.serviceWorker.ready)
  // The service worker must control the page to serve the manifest
  await page.reload()
  await expect(page.locator('nav')).toBeVisible()

  await page.goto('/settings')
  await page.getByRole('tab', { name: 'Customization' }).click()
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
  await page.goto('/digest')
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

  // Settings → Data reads back the data file and today's snapshot
  await page.goto('/settings?tab=data')
  await page.getByRole('button', { name: 'Check that they read back' }).click()
  await expect(page.getByText(/All \d+ saved copies read back correctly/)).toBeVisible()
})

test('the report export narrows by RAG and status and downloads the brief layout', async ({ page }) => {
  await startFresh(page)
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
    tasks: [], workLogEntries: [], contacts: [], notebookPages: [], savedViews: [], trash: [], journalEntries: [],
    projects: [project(1, 'Red One', 'Red', 30, 40), project(2, 'Amber One', 'Amber', 31, 40), project(3, 'Green One', 'Green', 30, 40), project(4, 'Red Low', 'Red', 30, 41)],
  }
  await page.goto('/settings?tab=data')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  })
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page.getByText('Data imported successfully')).toBeVisible()

  await page.goto('/reporting')
  await page.getByRole('button', { name: 'Export…' }).click()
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
