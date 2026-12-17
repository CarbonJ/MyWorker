/**
 * Writes the markdown mirror (lib/markdownMirror.ts) into the storage folder:
 * MyWorkerMarkdown/, a readable copy of everything, refreshed at most once an hour after
 * the first folder save (and on demand from Settings → Data).
 *
 * Only files whose content changed are rewritten, so OneDrive syncs little and
 * its version history stays meaningful. A manifest in the folder records the
 * files this app wrote and a checksum of each; a file the app wrote earlier
 * that no longer belongs (a deleted or renamed record) is removed. Files the
 * user adds to the folder are never touched.
 *
 * Every folder call is time-limited, and a failure is logged, never shown: the
 * main save has already succeeded, and tomorrow's run tries again. A file that
 * can't be written is skipped (its old copy, if any, is kept) and counted, so
 * one bad file never stops the rest.
 */

import { getStorageFolder, onAfterFolderSave, snapshotUserData } from './index'
import { getAssetsFolderName } from './assets'
import { buildMarkdownMirror, MIRROR_FOLDER } from '@/lib/markdownMirror'
import { crc32 } from '@/lib/noteExport'
import { localToday } from '@/lib/utils'
import { withTimeout } from '@/lib/withTimeout'

export { MIRROR_FOLDER }

const MANIFEST = '.myworker-mirror.json'
// Device-local display state, so not under the myworker: prefix that backups collect
const MIRROR_STATUS_KEY = 'mw-markdown-mirror-status'
/** Window event fired when a mirror run finishes (Settings shows the result). */
export const MIRROR_EVENT = 'myworker:markdown-mirror'

interface Manifest {
  /** Local date of the last complete run. */
  date: string
  /** Local hour of the last complete run ("YYYY-MM-DD HH"); older copies only have the date. */
  period?: string
  /** Path (relative to the mirror folder) → crc32 of the content written. */
  files: Record<string, number>
}

export interface MirrorResult {
  date: string
  /** Local "YYYY-MM-DD HH:MM" of the run (older results only have the date) */
  at?: string
  files: number
  written: number
  removed: number
  /** Files that couldn't be written this run (retried on the next one) */
  failed?: number
}

const step = <T>(p: Promise<T>, label: string) => withTimeout(p, 10_000, `Markdown copy: ${label}`)

async function readManifest(root: FileSystemDirectoryHandle): Promise<Manifest | null> {
  try {
    const file = await step(root.getFileHandle(MANIFEST).then(h => h.getFile()), 'reading manifest')
    const parsed = JSON.parse(await file.text())
    return parsed && typeof parsed.files === 'object' ? parsed as Manifest : null
  } catch {
    return null
  }
}

async function folderFor(root: FileSystemDirectoryHandle, path: string, create: boolean): Promise<[FileSystemDirectoryHandle, string]> {
  const parts = path.split('/')
  const name = parts.pop()!
  let dir = root
  for (const part of parts) dir = await step(dir.getDirectoryHandle(part, { create }), `opening ${part}`)
  return [dir, name]
}

/** Every file under the mirror folder, as lower-case relative paths, listing each folder once. */
async function listFiles(root: FileSystemDirectoryHandle): Promise<Set<string>> {
  const found = new Set<string>()
  const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
    for await (const [name, handle] of dir.entries()) {
      if (handle.kind === 'directory') await walk(handle as FileSystemDirectoryHandle, `${prefix}${name}/`)
      else found.add(`${prefix}${name}`.toLowerCase())
    }
  }
  await withTimeout(walk(root, ''), 60_000, 'Markdown copy: listing files')
  return found
}

async function exists(root: FileSystemDirectoryHandle, path: string): Promise<boolean> {
  try {
    const [dir, name] = await folderFor(root, path, false)
    await step(dir.getFileHandle(name), `checking ${path}`)
    return true
  } catch {
    return false
  }
}

async function writeText(root: FileSystemDirectoryHandle, path: string, content: string): Promise<void> {
  const [dir, name] = await folderFor(root, path, true)
  const handle = await step(dir.getFileHandle(name, { create: true }), `creating ${path}`)
  const writable = await step(handle.createWritable(), `opening ${path}`)
  try {
    await step(writable.write(content), `writing ${path}`)
    await step(writable.close(), `saving ${path}`)
  } catch (err) {
    await writable.abort().catch(() => {})
    throw err
  }
}

let running: Promise<MirrorResult | null> | null = null
// The folder and hour of the last complete run in this session, so the check after
// every folder save needs no folder access once this hour's run is done
let lastRun: { dir: FileSystemDirectoryHandle; period: string } | null = null

const pad = (n: number) => String(n).padStart(2, '0')
/** The local hour, "YYYY-MM-DD HH": the copy is brought up to date at most once in each. */
function currentPeriod(): string {
  return `${localToday()} ${pad(new Date().getHours())}`
}

/**
 * Bring the mirror up to date from `data` (a snapshotUserData() result).
 * Without `force` it runs at most once an hour (the first save in each hour). Returns null when skipped. A
 * forced run asked for while another is going runs after it.
 */
export function writeMarkdownMirror(dir: FileSystemDirectoryHandle, data: Record<string, unknown>, force = false): Promise<MirrorResult | null> {
  if (running) {
    return force ? running.catch(() => null).then(() => writeMarkdownMirror(dir, data, true)) : running
  }
  if (!force && lastRun?.dir === dir && lastRun.period === currentPeriod()) return Promise.resolve(null)
  running = run(dir, data, force).finally(() => { running = null })
  return running
}

async function run(dir: FileSystemDirectoryHandle, data: Record<string, unknown>, force: boolean): Promise<MirrorResult | null> {
  const today = localToday()
  const period = currentPeriod()
  const now = new Date()
  const at = `${today} ${pad(now.getHours())}:${pad(now.getMinutes())}`
  const root = await step(dir.getDirectoryHandle(MIRROR_FOLDER, { create: true }), 'opening folder')
  const previous = await readManifest(root)
  // Another browser on the same folder may have done this hour already
  if (!force && previous?.period === period) {
    lastRun = { dir, period }
    return null
  }

  const started = performance.now()
  const files = buildMarkdownMirror(data, { assetsFolder: getAssetsFolderName(), today, updatedAt: at })
  const encoder = new TextEncoder()
  const next: Record<string, number> = {}
  // One listing instead of a lookup per file; per-file checks if listing fails
  const present = await listFiles(root).catch(err => { console.warn('[db] Markdown copy: listing failed', err); return null })
  const isThere = async (path: string) => present ? present.has(path.toLowerCase()) : exists(root, path)
  let written = 0
  let failed = 0
  for (const [path, content] of files) {
    const sum = crc32(encoder.encode(content))
    if (previous?.files[path] === sum && await isThere(path)) {
      next[path] = sum
      continue
    }
    try {
      await writeText(root, path, content)
      next[path] = sum
      written++
    } catch (err) {
      // Keep the old copy's entry so it isn't removed below; the changed checksum retries it next run
      if (previous?.files[path] !== undefined) next[path] = previous.files[path]
      failed++
      console.warn(`[db] Markdown copy: skipped ${path}`, err)
    }
  }

  // Remove what this app wrote before that no longer belongs. A path that differs
  // only in capitals from a current one is the same file on Windows and macOS.
  const current = new Set(Object.keys(next).map(p => p.toLowerCase()))
  let removed = 0
  for (const path of Object.keys(previous?.files ?? {})) {
    if (current.has(path.toLowerCase())) continue
    try {
      const [folder, name] = await folderFor(root, path, false)
      await step(folder.removeEntry(name), `removing ${path}`)
      removed++
    } catch { /* already gone */ }
  }

  await writeText(root, MANIFEST, JSON.stringify({ date: today, period, files: next } satisfies Manifest))
  const result: MirrorResult = { date: today, at, files: files.size, written, removed, ...(failed ? { failed } : {}) }
  lastRun = { dir, period }
  console.info(`[MyWorker] Markdown copy updated: ${written} written, ${removed} removed, ${failed} skipped, ${files.size} files (${Math.round(performance.now() - started)} ms)`)
  try { localStorage.setItem(MIRROR_STATUS_KEY, JSON.stringify(result)) } catch { /* display only */ }
  window.dispatchEvent(new Event(MIRROR_EVENT))
  return result
}

/** The last run in this browser, for display in Settings. */
export function getLastMirrorResult(): MirrorResult | null {
  try {
    const raw = localStorage.getItem(MIRROR_STATUS_KEY)
    return raw ? JSON.parse(raw) as MirrorResult : null
  } catch {
    return null
  }
}

/** Settings → "Update now": rewrite the mirror from the current data. */
export async function updateMarkdownMirrorNow(): Promise<MirrorResult | null> {
  const dir = getStorageFolder()
  if (!dir) throw new Error('No storage folder is set')
  return writeMarkdownMirror(dir, await snapshotUserData(), true)
}

/** Call once at startup: a run follows the first folder save in each hour. */
export function startMarkdownMirror(): void {
  onAfterFolderSave((dir, data) => {
    writeMarkdownMirror(dir, data).catch(err => console.warn('[db] Markdown copy failed', err))
  })
}
