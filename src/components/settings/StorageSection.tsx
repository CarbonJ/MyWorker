import { useEffect, useState, useRef } from 'react'
import { toast } from 'sonner'
import { useNavigate } from 'react-router-dom'
import { exportToJson, importFromJson } from '@/db/importExport'
import { getAssetsFolderName, setAssetsFolderName, DEFAULT_ASSETS_FOLDER, findUnusedAssets, deleteAssetImage, type UnusedAsset } from '@/db/assets'
import { Input } from '@/components/ui/input'
import { setUserFolderHandle, query, checkFolderSync, persistToUserFolder, getFolderSaveStatus, FOLDER_SAVE_EVENT, listSnapshots, checkSavedCopies, type SavedCopyCheck, getStorageFolder, SNAPSHOT_FOLDER, SNAPSHOT_DAYS, SNAPSHOT_MONTHS, isStoragePersisted, requestPersistentStorage } from '@/db'
import { TRASH_DAYS } from '@/db/trash'
import { getAllNotebookPages } from '@/db/notebook'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { exportAllNotes, exportAllNotesZip, type NoteExportFormat } from '@/lib/noteExport'
import { Button } from '@/components/ui/button'
import { SCREEN_ICONS } from '@/lib/icons'
import { getLastMirrorResult, updateMarkdownMirrorNow, MIRROR_EVENT, MIRROR_FOLDER, type MirrorResult } from '@/db/markdownMirror'
import { Separator } from '@/components/ui/separator'
import { SectionHeader } from '@/components/settings/SettingsParts'
import { askConfirm } from '@/lib/confirm'
import { formatDateTime, formatTime } from '@/lib/dateFormat'

interface DataStats {
  projects: number
  tasksActive: number
  tasksDone: number
  workLogEntries: number
  dbSizeMb: string
}

/** What keeps earlier copies, and for how long (fixed on purpose: a shorter safety net is never what you want). */
const RETENTION: [string, string][] = [
  ['Trash', `Deleted projects, tasks, log entries, notes, contacts and reports: ${TRASH_DAYS} days`],
  ['Daily snapshots', `Every day for ${SNAPSHOT_DAYS} days, then the first of each month for ${SNAPSHOT_MONTHS} months`],
  ['Large-loss guard', 'The file a big removal replaces is kept in the snapshots folder until you delete it'],
  ['Conflict copies', 'The copy not chosen after a sync conflict is kept until you tidy it in Data Health'],
  ['OneDrive', 'Version history of every file in the folder, as your OneDrive keeps it'],
]

export function StorageSection() {
  const importRef = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  const [assetsFolder, setAssetsFolder] = useState(() => getAssetsFolderName())
  const [dataStats, setDataStats] = useState<DataStats | null>(null)
  const [folderSave, setFolderSave] = useState(getFolderSaveStatus)
  const [snapshots, setSnapshots] = useState<string[] | null>(null)
  const [copyCheck, setCopyCheck] = useState<SavedCopyCheck[] | 'checking' | null>(null)
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(isStoragePersisted)
  const navigate = useNavigate()
  useEffect(() => { listSnapshots().then(setSnapshots).catch(() => setSnapshots([])) }, [folderSave.lastSavedAt])
  // Browsers reveal only the chosen folder's own name, not its full location
  const [storageFolderName, setStorageFolderName] = useState(() => getStorageFolder()?.name ?? null)
  const [mirror, setMirror] = useState<MirrorResult | null>(() => getLastMirrorResult())
  const [mirrorBusy, setMirrorBusy] = useState(false)
  useEffect(() => {
    const refresh = () => setMirror(getLastMirrorResult())
    window.addEventListener(MIRROR_EVENT, refresh)
    return () => window.removeEventListener(MIRROR_EVENT, refresh)
  }, [])
  const updateMirror = async () => {
    setMirrorBusy(true)
    try {
      const result = await updateMarkdownMirrorNow()
      if (result?.failed) toast.warning(`Markdown copy updated, but ${result.failed} file${result.failed === 1 ? '' : 's'} couldn't be written (see the browser console)`)
      else if (result) toast.success(`Markdown copy updated (${result.written} of ${result.files} files changed)`)
    } catch (err) {
      toast.error(`Couldn't update the markdown copy: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setMirrorBusy(false)
    }
  }
  useEffect(() => {
    const handler = () => setFolderSave(getFolderSaveStatus())
    window.addEventListener(FOLDER_SAVE_EVENT, handler)
    return () => window.removeEventListener(FOLDER_SAVE_EVENT, handler)
  }, [])
  // null = not scanned yet
  const [unusedAssets, setUnusedAssets] = useState<UnusedAsset[] | null>(null)
  const [scanningAssets, setScanningAssets] = useState(false)

  const scanUnusedAssets = async () => {
    setScanningAssets(true)
    try {
      setUnusedAssets(await findUnusedAssets())
    } catch (err) {
      toast.error(`Failed to scan images: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setScanningAssets(false)
    }
  }

  const deleteUnusedAssets = async () => {
    if (!unusedAssets?.length) return
    if (!(await askConfirm(`Delete ${unusedAssets.length} unused image file(s) from the ${getAssetsFolderName()} folder? OneDrive's recycle bin keeps deleted files for a while.`, { title: 'Delete?', confirmLabel: 'Delete', destructive: true }))) return
    setScanningAssets(true)
    try {
      // Re-scan right before deleting so a reference added since the last scan is respected
      const fresh = await findUnusedAssets()
      for (const a of fresh) await deleteAssetImage(a.filename)
      toast.success(`Deleted ${fresh.length} unused image file(s)`)
      setUnusedAssets([])
    } catch (err) {
      toast.error(`Failed to delete images: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setScanningAssets(false)
    }
  }
  useEffect(() => {
    Promise.all([
      query('SELECT COUNT(*) as n FROM projects'),
      query("SELECT COUNT(*) as n FROM tasks WHERE status != 'done'"),
      query("SELECT COUNT(*) as n FROM tasks WHERE status = 'done'"),
      query('SELECT COUNT(*) as n FROM work_log_entries'),
      query('PRAGMA page_count'),
      query('PRAGMA page_size'),
    ]).then(([ps, tsActive, tsDone, wl, pageCount, pageSize]) => {
      const bytes = Number((pageCount[0] as Record<string, unknown>).page_count)
                  * Number((pageSize[0]  as Record<string, unknown>).page_size)
      setDataStats({
        projects:       Number((ps[0]       as Record<string, unknown>).n),
        tasksActive:    Number((tsActive[0] as Record<string, unknown>).n),
        tasksDone:      Number((tsDone[0]   as Record<string, unknown>).n),
        workLogEntries: Number((wl[0]       as Record<string, unknown>).n),
        dbSizeMb: (bytes / 1024 / 1024).toFixed(2),
      })
    }).catch(() => { /* non-critical */ })
  }, [])

  const handleExport = async () => {
    try {
      await exportToJson()
      toast.success('Backup downloaded')
    } catch (err) {
      toast.error(`Export failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!(await askConfirm('This will replace ALL existing data. Are you sure?', { title: 'Replace all data?', confirmLabel: 'Replace', destructive: true }))) {
      e.target.value = ''
      return
    }
    setImporting(true)
    try {
      await importFromJson(file)
      toast.success('Data imported successfully — refresh to see changes')
    } catch (err) {
      toast.error(`Import failed: ${err instanceof Error ? err.message : 'Unknown error'}`)
    } finally {
      setImporting(false)
      e.target.value = ''
    }
  }

  const handleChangeFolder = async () => {
    if (!('showDirectoryPicker' in window)) {
      toast.error('Folder sync requires Chrome or Edge. Firefox and Safari are not supported.')
      return
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' })
      setUserFolderHandle(handle)
      setStorageFolderName(handle.name)
      // Persist to IndexedDB
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('myworker-meta', 1)
        req.onsuccess = () => {
          const tx = req.result.transaction('handles', 'readwrite')
          tx.objectStore('handles').put(handle, 'folderHandle')
          tx.oncomplete = () => resolve()
          tx.onerror = () => reject(tx.error)
        }
        req.onerror = () => reject(req.error)
      })
      // The new folder may already hold a different data file — never overwrite it
      // blindly. On a mismatch, reload so the startup chooser asks which copy to keep.
      if (await checkFolderSync()) {
        window.location.reload()
        return
      }
      await persistToUserFolder()
      toast.success('Storage folder updated')
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        toast.error(`Failed to change folder: ${err.message}`)
      }
      // AbortError = user cancelled the picker, nothing to do
    }
  }

  const section = 'space-y-4'
  const sectionTitle = 'text-base font-semibold'

  return (
    <div className="space-y-8 max-w-3xl">
      <SectionHeader title="Storage &amp; Backups">Where your data is saved, the copies kept for you, and import / export.</SectionHeader>
      {/* Maintenance: Data Health and Trash, up top so they're easy to find */}
      <section className="flex items-center gap-3 flex-wrap rounded-lg border bg-muted/30 px-4 py-3">
        <Button variant="outline" onClick={() => navigate('/health')}>
          <SCREEN_ICONS.health className="h-4 w-4" /> Data Health
        </Button>
        <Button variant="outline" onClick={() => navigate('/trash')}>
          <SCREEN_ICONS.trash className="h-4 w-4" /> Trash
        </Button>
        <p className="text-xs text-muted-foreground">
          Find broken links, similar tags, empty notes and other clutter, or restore deleted items.
        </p>
      </section>

      {/* Storage */}
      <section className={section}>
        <h2 className={sectionTitle}>Storage</h2>
        {'showDirectoryPicker' in window ? (
          <>
            <p className="text-sm text-muted-foreground">
              MyWorker saves your database to your chosen folder (e.g. OneDrive) automatically on every change.
            </p>
            <div className="flex items-center gap-3 flex-wrap">
              <Button variant="outline" onClick={handleChangeFolder}>
                Change storage folder…
              </Button>
              {folderSave.error ? (
                <span className="text-sm text-destructive">
                  Last save to the folder failed: {folderSave.error}
                </span>
              ) : folderSave.lastSavedAt ? (
                <span className="text-sm text-muted-foreground">
                  Last saved to folder at {formatTime(new Date(folderSave.lastSavedAt))}
                </span>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground/70 font-mono -mt-2"
              title="Browsers only reveal the name of the folder you picked, not where it is on disk">
              {storageFolderName !== null ? `…/${storageFolderName}/myworker-data.json` : 'No folder chosen'}
            </p>
            <div className="pt-2 space-y-1.5 max-w-sm">
              <label htmlFor="assets-folder" className="text-sm font-medium">Image assets folder</label>
              <Input
                id="assets-folder"
                value={assetsFolder}
                placeholder={DEFAULT_ASSETS_FOLDER}
                onChange={e => setAssetsFolder(e.target.value)}
                onBlur={() => {
                  const clean = assetsFolder.trim() || DEFAULT_ASSETS_FOLDER
                  setAssetsFolderName(clean)
                  setAssetsFolder(clean)
                }}
              />
              {storageFolderName && (
                <p className="text-xs text-muted-foreground/70 font-mono">…/{storageFolderName}/{assetsFolder.trim() || DEFAULT_ASSETS_FOLDER}/</p>
              )}
              <p className="text-xs text-muted-foreground">
                Subfolder (next to your database) where pasted images are stored. Changing this only affects newly pasted images; existing files stay in the earlier folder and keep working from there.
              </p>
            </div>
            <div className="pt-2 space-y-1.5">
              <p className="text-sm font-medium">Unused images</p>
              <p className="text-xs text-muted-foreground max-w-xl">
                Removing an image or deleting a note keeps the image file, so Cancel and undo always work.
                Find files no note references anymore (older than a day) and delete them here.
              </p>
              <div className="flex items-center gap-3">
                <Button variant="outline" size="sm" onClick={scanUnusedAssets} disabled={scanningAssets}>
                  {scanningAssets ? 'Scanning…' : 'Find unused images'}
                </Button>
                {unusedAssets !== null && (
                  unusedAssets.length === 0 ? (
                    <span className="text-sm text-muted-foreground">No unused images found.</span>
                  ) : (
                    <>
                      <span className="text-sm text-muted-foreground">
                        {unusedAssets.length} file(s), {(unusedAssets.reduce((n, a) => n + a.size, 0) / 1024 / 1024).toFixed(1)} MB
                      </span>
                      <Button variant="destructive" size="sm" onClick={deleteUnusedAssets} disabled={scanningAssets}>
                        Delete unused
                      </Button>
                    </>
                  )
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="rounded-md border border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300 px-4 py-3 text-sm space-y-1">
            <p className="font-medium">Folder sync not available in this browser</p>
            <p>
              Your data is safely stored in browser storage (IndexedDB).
              To enable automatic OneDrive sync, open MyWorker in <strong>Chrome</strong> or <strong>Edge</strong>.
            </p>
            <p className="text-xs opacity-75">
              Firefox and Safari do not support the File System Access API required for folder sync.
              Use <strong>Export backup (JSON)</strong> below to manually back up your data in any browser.
            </p>
          </div>
        )}
      </section>

      <Separator />

      <section className={section}>
        <h2 className={sectionTitle}>What's kept, and for how long</h2>
        <table className="w-full text-sm">
          <tbody>
            {RETENTION.map(([what, how]) => (
              <tr key={what} className="border-b border-border/50 last:border-0">
                <td className="py-1.5 pr-4 font-medium align-top whitespace-nowrap">{what}</td>
                <td className="py-1.5 text-muted-foreground">{how}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <Separator />

      {/* Import / Export */}
      <section className={section}>
        <h2 className={sectionTitle}>Backup &amp; Restore</h2>
        <div className="text-sm text-muted-foreground space-y-1 max-w-2xl">
          <p>
            <span className="font-medium text-foreground">Daily snapshots:</span> once a day a dated copy is saved in
            the <span className="font-mono">{SNAPSHOT_FOLDER}</span> folder next to your data file. Every copy from the
            last {SNAPSHOT_DAYS} days is kept, plus the first copy of each month for {SNAPSHOT_MONTHS} months. {snapshots === null ? '' : snapshots.length === 0
              ? 'No snapshots yet.'
              : `${snapshots.length} snapshot${snapshots.length === 1 ? '' : 's'}, newest ${new Date(snapshots[0] + 'T12:00:00').toLocaleDateString()}.`}
            {' '}To roll back to one, use Import below and pick that file.{' '}
            {snapshots && snapshots.length > 0 && (
              <button type="button" disabled={copyCheck === 'checking'}
                onClick={async () => {
                  setCopyCheck('checking')
                  try {
                    setCopyCheck(await checkSavedCopies())
                  } catch (err) {
                    setCopyCheck(null)
                    toast.error(`Couldn't check the saved copies: ${err instanceof Error ? err.message : String(err)}`)
                  }
                }}
                className="text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50">
                {copyCheck === 'checking' ? 'Checking…' : 'Check that they read back'}
              </button>
            )}
          </p>
          {Array.isArray(copyCheck) && (() => {
            const bad = copyCheck.filter(c => !c.ok)
            const dataFile = copyCheck.find(c => c.name === 'myworker-data.json')
            return bad.length === 0 ? (
              <p className="text-green-700 dark:text-green-400">
                ✓ All {copyCheck.length} saved copies read back correctly
                {dataFile?.ok ? ` (the data file holds ${dataFile.records.toLocaleString()} records)` : ''}.
              </p>
            ) : (
              <div className="text-destructive">
                <p>{bad.length} of {copyCheck.length} saved copies can't be restored. The others are fine, so nothing is lost; restore OneDrive's earlier version of a damaged file if you want it back.</p>
                <ul className="list-disc pl-5">
                  {bad.map(c => <li key={c.name}><span className="font-mono">{c.name}</span>: {!c.ok && c.problem}</li>)}
                </ul>
              </div>
            )
          })()}
          {'showDirectoryPicker' in window ? (
            <p>
              <span className="font-medium text-foreground">Markdown copy:</span> after the first change in each hour,
              everything is also written as readable .md files in the <span className="font-mono">{MIRROR_FOLDER}</span> folder —
              projects with their tasks and work log, notes, contacts and journal, plus Overview.md (active projects, open tasks
              by due date, recent work) and a README explaining the layout — so your data can be read without the app, or by an
              assistant such as Copilot. It's overwritten each time, so edit in MyWorker, not there.{' '}
              {mirror ? `Last updated ${mirror.at ? formatDateTime(new Date(mirror.at.replace(' ', 'T'))) : new Date(`${mirror.date}T12:00:00`).toLocaleDateString()}, ${mirror.files} files${mirror.failed ? `, ${mirror.failed} couldn't be written` : ''}.` : 'Not written yet.'}{' '}
              <button type="button" disabled={mirrorBusy} onClick={updateMirror}
                className="text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50">
                {mirrorBusy ? 'Updating…' : 'Update now'}
              </button>
            </p>
          ) : null}
          <p>
            <span className="font-medium text-foreground">Large-loss guard:</span> if a change would remove many
            records at once (not counting items moved to the Trash), saving to the folder pauses and you are asked
            whether to keep the change. If you keep it, the file it replaces is kept in{' '}
            <span className="font-mono">{SNAPSHOT_FOLDER}</span> as <span className="font-mono">myworker-before-drop-…json</span>.
          </p>
          <p>
            <span className="font-medium text-foreground">Browser storage:</span>{' '}
            {storagePersisted === true
              ? 'protected — the browser won’t clear this app’s working copy when disk space runs low.'
              : storagePersisted === false
                ? 'not protected — the browser may clear this app’s working copy if disk space runs low (your folder copy is unaffected). The browser decides; bookmarking the app or using it regularly usually earns protection.'
                : 'protection status unknown in this browser.'}
            {storagePersisted === false && (
              <>
                {' '}
                <button type="button" className="text-blue-600 dark:text-blue-400 hover:underline"
                  onClick={async () => setStoragePersisted(await requestPersistentStorage())}>
                  Ask again
                </button>
              </>
            )}
          </p>
          <p>
            <span className="font-medium text-foreground">Trash:</span> deleted projects, tasks, log entries, notes,
            contacts and reports can be restored for {TRASH_DAYS} days.{' '}
            <button type="button" onClick={() => navigate('/trash')} className="text-blue-600 dark:text-blue-400 hover:underline">
              Open Trash
            </button>
          </p>
        </div>
        <div className="flex gap-3">
          <Button variant="outline" onClick={handleExport}>
            Export backup (JSON)
          </Button>
          <Button
            variant="outline"
            onClick={() => importRef.current?.click()}
            disabled={importing}
          >
            {importing ? 'Importing…' : 'Import backup (JSON)'}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Import will replace all existing data. Make sure to export a backup first.
        </p>
        <input
          ref={importRef}
          type="file"
          accept=".json"
          className="hidden"
          onChange={handleImport}
        />
      </section>

      <Separator />

      {/* Notebook Export */}
      <section className={section}>
        <h2 className={sectionTitle}>Notebook Export</h2>
        <div className="flex gap-3 items-center">
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline">Export all notes…</Button>
            </PopoverTrigger>
            <PopoverContent className="w-40 p-1" align="start">
              {(['md', 'pdf'] as NoteExportFormat[]).map(fmt => (
                <button
                  key={fmt}
                  type="button"
                  className="w-full text-left px-2 py-1 text-sm rounded hover:bg-accent transition-colors"
                  onClick={async () => {
                    try {
                      const pages = await getAllNotebookPages()
                      if (pages.length === 0) { toast.info('No notebook pages to export'); return }
                      exportAllNotes(pages.map(p => ({ title: p.title, body: p.body })), fmt)
                      if (fmt !== 'pdf') toast.success(`Exported ${pages.length} note${pages.length !== 1 ? 's' : ''}`)
                    } catch (err) {
                      toast.error(`Export failed: ${err instanceof Error ? err.message : String(err)}`)
                    }
                  }}
                >
                  {fmt === 'md' ? 'Markdown (single .md)' : 'PDF (print)'}
                </button>
              ))}
              <button
                type="button"
                className="w-full text-left px-2 py-1 text-sm rounded hover:bg-accent transition-colors"
                onClick={async () => {
                  try {
                    const pages = await getAllNotebookPages()
                    if (pages.length === 0) { toast.info('No notebook pages to export'); return }
                    exportAllNotesZip(pages.map(p => ({ title: p.title, body: p.body })))
                    toast.success(`Exported ${pages.length} note${pages.length !== 1 ? 's' : ''} to ZIP`)
                  } catch (err) {
                    toast.error(`Export failed: ${err instanceof Error ? err.message : String(err)}`)
                  }
                }}
              >
                ZIP (one .md per note)
              </button>
            </PopoverContent>
          </Popover>
        </div>
        <p className="text-xs text-muted-foreground">Markdown/PDF combine all pages into one file; ZIP contains a separate .md file per note. PDF opens a print dialog.</p>
      </section>

      <Separator />

      {/* Data Usage */}
      <section className={section}>
        <h2 className={sectionTitle}>Data Usage</h2>
        {dataStats ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: 'Projects',       value: dataStats.projects },
              { label: 'Work Log Notes', value: dataStats.workLogEntries },
            ].map(({ label, value }) => (
              <div key={label} className="rounded-md border px-4 py-3 text-center">
                <p className="text-2xl font-semibold tabular-nums">{value}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
              </div>
            ))}
            <div className="rounded-md border px-4 py-3 text-center">
              <p className="text-2xl font-semibold tabular-nums">
                {dataStats.tasksActive}
                <span className="text-base font-normal text-muted-foreground mx-1">|</span>
                {dataStats.tasksDone}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">Tasks Open | Done</p>
            </div>
            <div className="rounded-md border px-4 py-3 text-center">
              <p className="text-2xl font-semibold tabular-nums">{dataStats.dbSizeMb}</p>
              <p className="text-xs text-muted-foreground mt-0.5">DB Size (MB)</p>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Loading…</p>
        )}
      </section>
    </div>
  )
}
