import { useEffect, useState, useRef } from 'react'
import { loadUpcomingBusinessDays, UPCOMING_BUSINESS_DAYS_KEY } from '@/lib/utils'
import { loadNormalLoadSetting, NORMAL_LOAD_KEY } from '@/lib/calendarLoad'
import { TEXT_COLOR_HEX, buttonStyle, workItemStyle } from '@/lib/guiSettings'
import { toast } from 'sonner'
import { exportToJson, importFromJson } from '@/db/importExport'
import { getAssetsFolderName, setAssetsFolderName, DEFAULT_ASSETS_FOLDER, findUnusedAssets, deleteAssetImage, type UnusedAsset } from '@/db/assets'
import { Input } from '@/components/ui/input'
import { setUserFolderHandle, query, checkFolderSync, persistToUserFolder, getFolderSaveStatus, FOLDER_SAVE_EVENT, listSnapshots, checkSavedCopies, type SavedCopyCheck, getStorageFolder, SNAPSHOT_FOLDER, SNAPSHOT_DAYS, SNAPSHOT_MONTHS, isStoragePersisted, requestPersistentStorage } from '@/db'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { TRASH_DAYS } from '@/db/trash'
import { getAllNotebookPages } from '@/db/notebook'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { exportAllNotes, exportAllNotesZip, type NoteExportFormat } from '@/lib/noteExport'
import { MarkdownContent } from '@/components/MarkdownContent'
import { Button } from '@/components/ui/button'
import { SCREEN_ICONS } from '@/lib/icons'
import { getLastMirrorResult, updateMarkdownMirrorNow, MIRROR_EVENT, MIRROR_FOLDER, type MirrorResult } from '@/db/markdownMirror'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Checkbox } from '@/components/ui/checkbox'
import { ColorPicker } from '@/components/settings/ColorPicker'
import { OptionList } from '@/components/settings/OptionList'
import { askConfirm } from '@/lib/confirm'
import { DEFAULT_APP_NAME, getAppName, setAppName } from '@/lib/appName'

// ── Settings Page ─────────────────────────────────────────────────────────────

interface DataStats {
  projects: number
  tasksActive: number
  tasksDone: number
  workLogEntries: number
  dbSizeMb: string
}

const AREA_BTN_PROJECTS_KEY = 'myworker:area-filter-buttons-projects'

export default function Settings() {
  const importRef = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  const [assetsFolder, setAssetsFolder] = useState(() => getAssetsFolderName())
  const [dataStats, setDataStats] = useState<DataStats | null>(null)
  const [folderSave, setFolderSave] = useState(getFolderSaveStatus)
  const [snapshots, setSnapshots] = useState<string[] | null>(null)
  const [copyCheck, setCopyCheck] = useState<SavedCopyCheck[] | 'checking' | null>(null)
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(isStoragePersisted)
  const navigate = useNavigate()
  // ?tab=data opens a tab directly (e.g. from Data Health)
  const [searchParams] = useSearchParams()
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
  // Area filter buttons on Projects screen — defaults to true (enabled)
  const [areaFilterButtonsProjects, setAreaFilterButtonsProjects] = useState(
    () => localStorage.getItem(AREA_BTN_PROJECTS_KEY) !== 'false'
  )

  const toggleAreaFilterButtonsProjects = (checked: boolean) => {
    setAreaFilterButtonsProjects(checked)
    localStorage.setItem(AREA_BTN_PROJECTS_KEY, String(checked))
  }

  // GUI color settings
  const [appName, setAppNameDraft] = useState(() => getAppName() === DEFAULT_APP_NAME ? '' : getAppName())
  const [guiButtonColor,   setGuiButtonColor]   = useState(() => localStorage.getItem('myworker:gui-button-color')         ?? '')
  const [guiButtonOpacity, setGuiButtonOpacity] = useState(() => Number(localStorage.getItem('myworker:gui-button-opacity') ?? '20'))

  // Work Item font settings
  const [workItemSize,   setWorkItemSize]   = useState(() => Number(localStorage.getItem('myworker:workitem-size')   ?? '14'))
  const [workItemWeight, setWorkItemWeight] = useState(() => localStorage.getItem('myworker:workitem-weight')        ?? 'medium')
  const [workItemItalic, setWorkItemItalic] = useState(() => localStorage.getItem('myworker:workitem-italic')        === 'true')
  const [workItemColor,  setWorkItemColor]  = useState(() => localStorage.getItem('myworker:workitem-color')         ?? '')

  const [dueFilterShowAll, setDueFilterShowAll] = useState(
    () => localStorage.getItem('myworker:due-filter-show-all') === 'true'
  )
  const [upcomingBusinessDays, setUpcomingBusinessDays] = useState(loadUpcomingBusinessDays)
  // Calendar "normal" daily load: '' = Auto
  const [normalLoad, setNormalLoad] = useState(() => {
    const n = loadNormalLoadSetting()
    return n === null ? '' : String(n)
  })
  const saveNormalLoad = (raw: string) => {
    const n = Number(raw)
    const clean = raw.trim() !== '' && Number.isFinite(n) && n > 0 ? String(Math.round(n * 10) / 10) : ''
    setNormalLoad(clean)
    if (clean) localStorage.setItem(NORMAL_LOAD_KEY, clean)
    else localStorage.removeItem(NORMAL_LOAD_KEY)
  }

  const [proseSpacing, setProseSpacing] = useState(
    () => localStorage.getItem('myworker:prose-spacing') ?? 'normal'
  )
  const applyProseSpacing = (val: string) => {
    const map: Record<string, string> = { compact: '0.4em', normal: '1em', relaxed: '1.75em' }
    document.documentElement.style.setProperty('--prose-p-spacing', map[val] ?? '1em')
  }
  useEffect(() => {
    applyProseSpacing(proseSpacing)
  }, [proseSpacing])

  const [listSpacing, setListSpacing] = useState(
    () => localStorage.getItem('myworker:prose-list-spacing') ?? 'normal'
  )
  const applyListSpacing = (val: string) => {
    const map: Record<string, string> = { compact: '0em', normal: '0.1em', relaxed: '0.4em' }
    document.documentElement.style.setProperty('--prose-li-spacing', map[val] ?? '0.1em')
  }
  useEffect(() => { applyListSpacing(listSpacing) }, [listSpacing])

  const [baseFontSize, setBaseFontSize] = useState(
    () => localStorage.getItem('myworker:prose-base-size') ?? 'm'
  )
  const applyBaseFontSize = (val: string) => {
    const map: Record<string, string> = { s: '0.8125rem', m: '0.875rem', l: '1rem' }
    document.documentElement.style.setProperty('--prose-base-size', map[val] ?? '0.875rem')
  }
  useEffect(() => { applyBaseFontSize(baseFontSize) }, [baseFontSize])

  const [codeWrap, setCodeWrap] = useState(
    () => localStorage.getItem('myworker:prose-code-wrap') === 'true'
  )
  useEffect(() => {
    document.documentElement.classList.toggle('code-wrap', codeWrap)
  }, [codeWrap])

  // Blockquote quotation marks — off by default (class present = marks removed)
  const [blockquoteQuotes, setBlockquoteQuotes] = useState(
    () => localStorage.getItem('myworker:blockquote-quotes') === 'true'
  )
  useEffect(() => {
    document.documentElement.classList.toggle('no-bq-quotes', !blockquoteQuotes)
  }, [blockquoteQuotes])

  useEffect(() => {
    localStorage.setItem('myworker:gui-button-color', guiButtonColor)
    window.dispatchEvent(new Event('myworker:gui-settings-changed'))
  }, [guiButtonColor])
  useEffect(() => {
    localStorage.setItem('myworker:gui-button-opacity', String(guiButtonOpacity))
    window.dispatchEvent(new Event('myworker:gui-settings-changed'))
  }, [guiButtonOpacity])
  useEffect(() => {
    localStorage.setItem('myworker:workitem-size', String(workItemSize))
    window.dispatchEvent(new Event('myworker:gui-settings-changed'))
  }, [workItemSize])
  useEffect(() => {
    localStorage.setItem('myworker:workitem-weight', workItemWeight)
    window.dispatchEvent(new Event('myworker:gui-settings-changed'))
  }, [workItemWeight])
  useEffect(() => {
    localStorage.setItem('myworker:workitem-italic', String(workItemItalic))
    window.dispatchEvent(new Event('myworker:gui-settings-changed'))
  }, [workItemItalic])
  useEffect(() => {
    localStorage.setItem('myworker:workitem-color', workItemColor)
    window.dispatchEvent(new Event('myworker:gui-settings-changed'))
  }, [workItemColor])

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
    <div className="max-w-7xl mx-auto px-6 py-8">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <p className="text-sm text-muted-foreground mb-6">v{__APP_VERSION__}</p>

      <Tabs defaultValue={searchParams.get('tab') ?? 'customization'}>
        <TabsList>
          <TabsTrigger value="customization">Customization</TabsTrigger>
          <TabsTrigger value="data">Data</TabsTrigger>
          <TabsTrigger value="markdown">Markdown</TabsTrigger>
          <TabsTrigger value="license">License</TabsTrigger>
        </TabsList>

        {/* ── Customization tab ───────────────────────────────────────── */}
        <TabsContent value="customization">
          <div className="grid grid-cols-[2fr_1fr_1fr] gap-8 pt-4">
            <section className={section}>
              <h2 className={sectionTitle}>Dropdown Options</h2>
              <OptionList type="priority" title="Priority Values" />
              <Separator />
              <OptionList type="product_area" title="Areas" />
              <Separator />
              <OptionList type="project_status" title="Status Values" />
            </section>

            <section className={section}>
              <h2 className={sectionTitle}>Filters</h2>
              <div className="flex flex-col gap-3 pl-1">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="area-filter-buttons-projects"
                    checked={areaFilterButtonsProjects}
                    onCheckedChange={v => toggleAreaFilterButtonsProjects(v === true)}
                  />
                  <label htmlFor="area-filter-buttons-projects" className="text-sm cursor-pointer select-none text-muted-foreground">
                    Show area filter as buttons on the Projects screen
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="due-filter-show-all"
                    checked={dueFilterShowAll}
                    onCheckedChange={v => {
                      const next = v === true
                      setDueFilterShowAll(next)
                      localStorage.setItem('myworker:due-filter-show-all', String(next))
                      window.dispatchEvent(new Event('myworker:gui-settings-changed'))
                    }}
                  />
                  <label htmlFor="due-filter-show-all" className="text-sm cursor-pointer select-none text-muted-foreground">
                    Show all tasks (not just due/overdue) in Due/Overdue filter mode
                  </label>
                </div>
                <div className="flex items-start gap-2">
                  <Checkbox
                    id="upcoming-business-days"
                    className="mt-0.5"
                    checked={upcomingBusinessDays}
                    onCheckedChange={v => {
                      const next = v === true
                      setUpcomingBusinessDays(next)
                      localStorage.setItem(UPCOMING_BUSINESS_DAYS_KEY, String(next))
                    }}
                  />
                  <label htmlFor="upcoming-business-days" className="text-sm cursor-pointer select-none text-muted-foreground">
                    Business days only (Mon–Fri)
                    <span className="block text-xs text-muted-foreground/70">
                      Used by the Tomorrow / 3 days / Week filters, date-picker shortcuts and the Calendar,
                      which then shows Mon–Fri only (weekend due dates appear on the Friday before).
                      Off: every day counts and the Calendar shows weekends.
                    </span>
                  </label>
                </div>
                <div className="flex items-start gap-2">
                  <label htmlFor="calendar-normal-load" className="text-sm text-muted-foreground space-y-1">
                    <span className="block">Calendar — normal items due per day</span>
                    <span className="flex items-center gap-2">
                      <Input
                        id="calendar-normal-load"
                        type="number"
                        min={0.5}
                        step={0.5}
                        value={normalLoad}
                        placeholder="Auto"
                        onChange={e => setNormalLoad(e.target.value)}
                        onBlur={e => saveNormalLoad(e.target.value)}
                        className="h-8 w-24"
                      />
                      {normalLoad && (
                        <button type="button" onClick={() => saveNormalLoad('')} className="text-xs text-blue-600 dark:text-blue-400 hover:underline">
                          Use Auto
                        </button>
                      )}
                    </span>
                    <span className="block text-xs text-muted-foreground/70">
                      Days are shaded Free / Light / Normal / Busy / Overloaded against this. Auto uses your
                      average over the next 8 weeks.
                    </span>
                  </label>
                </div>
              </div>
            </section>

            {/* ── GUI column ─────────────────────────────────────── */}
            <section className={section}>
              <h2 className={sectionTitle}>GUI</h2>
              <div className="space-y-5">

                {/* Display name */}
                <div className="space-y-2">
                  <h3 className="font-medium text-sm">Display Name</h3>
                  <div className="border rounded-md p-3 space-y-1.5">
                    <Input
                      value={appName}
                      onChange={e => setAppNameDraft(e.target.value)}
                      onBlur={() => setAppName(appName)}
                      onKeyDown={e => { if (e.key === 'Enter') setAppName(appName) }}
                      placeholder={DEFAULT_APP_NAME}
                      maxLength={40}
                      className="h-8 text-sm"
                      aria-label="Display name"
                    />
                    <p className="text-xs text-muted-foreground">
                      Shown in the browser tab, nav bar and an installed app's window, e.g. "Work Notebook" for screen shares. Leave empty for {DEFAULT_APP_NAME}.
                    </p>
                  </div>
                </div>

                {/* Button Color */}
                <div className="space-y-2">
                  <h3 className="font-medium text-sm">Button Color</h3>
                  <div className="border rounded-md p-3 space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground w-16 shrink-0">Color</span>
                      <ColorPicker value={guiButtonColor} onChange={setGuiButtonColor} />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground w-16 shrink-0">Opacity</span>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        value={guiButtonOpacity}
                        onChange={e => setGuiButtonOpacity(Number(e.target.value))}
                        className="flex-1 cursor-pointer accent-primary h-1.5"
                      />
                      <span className="text-xs text-muted-foreground w-8 text-right tabular-nums">{guiButtonOpacity}%</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground w-16 shrink-0">Preview</span>
                      <div className="flex gap-2 items-center">
                        <span className="h-6 px-3 rounded text-[10px] border bg-primary text-primary-foreground flex items-center leading-none">
                          Default
                        </span>
                        <span
                          className="h-6 px-3 rounded text-[10px] border bg-primary text-primary-foreground flex items-center leading-none"
                          style={buttonStyle(guiButtonColor, guiButtonOpacity)}
                        >
                          Colored
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Work Item Style */}
                <div className="space-y-2">
                  <h3 className="font-medium text-sm">Work Item Style</h3>
                  <div className="border rounded-md p-3 space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground w-16 shrink-0">Size</span>
                      <input
                        type="range"
                        min="11"
                        max="20"
                        step="1"
                        value={workItemSize}
                        onChange={e => setWorkItemSize(Number(e.target.value))}
                        className="flex-1 cursor-pointer accent-primary h-1.5"
                      />
                      <span className="text-xs text-muted-foreground w-8 text-right tabular-nums">{workItemSize}px</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground w-16 shrink-0">Weight</span>
                      <div className="flex gap-1">
                        {(['normal', 'medium', 'semibold', 'bold'] as const).map(w => (
                          <button
                            key={w}
                            type="button"
                            onClick={() => setWorkItemWeight(w)}
                            className={`px-2 py-0.5 rounded text-xs border transition-colors capitalize ${workItemWeight === w ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent'}`}
                          >
                            {w}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground w-16 shrink-0">Style</span>
                      <button
                        type="button"
                        onClick={() => setWorkItemItalic(!workItemItalic)}
                        className={`px-2 py-0.5 rounded text-xs border italic transition-colors ${workItemItalic ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent'}`}
                      >
                        Italic
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground w-16 shrink-0">Color</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          title="Default (theme color)"
                          onClick={() => setWorkItemColor('')}
                          className={`w-4 h-4 rounded-full border border-dashed border-slate-400 bg-transparent flex items-center justify-center text-slate-400 text-[9px] leading-none ${workItemColor === '' ? 'ring-2 ring-offset-1 ring-foreground' : 'opacity-60 hover:opacity-100'}`}
                        >
                          ×
                        </button>
                        {Object.entries(TEXT_COLOR_HEX).map(([name, hex]) => (
                          <button
                            key={name}
                            type="button"
                            title={name.charAt(0).toUpperCase() + name.slice(1)}
                            onClick={() => setWorkItemColor(name)}
                            className={`w-4 h-4 rounded-full border-2 transition-all ${workItemColor === name ? 'ring-2 ring-offset-1 ring-foreground scale-110' : 'opacity-70 hover:opacity-100 border-transparent'}`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground w-16 shrink-0">Preview</span>
                      <span
                        className="truncate"
                        style={workItemStyle({ workItemSize, workItemWeight, workItemItalic, workItemColor })}
                      >
                        My Work Item Title
                      </span>
                    </div>
                  </div>
                </div>

              </div>
            </section>
          </div>

          {/* ── Keyboard Shortcuts ─────────────────────────────────────── */}
          <Separator className="mt-6" />
          <section className="space-y-4 pt-4">
            <h2 className={sectionTitle}>Keyboard Shortcuts</h2>

            {/* Command Palette */}
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <h3 className="font-medium text-sm">Command Palette</h3>
                <div className="flex items-center gap-1">
                  <kbd className="inline-flex h-5 items-center rounded border border-border bg-muted px-1.5 font-mono text-[11px] text-muted-foreground">⌘</kbd>
                  <kbd className="inline-flex h-5 items-center rounded border border-border bg-muted px-1.5 font-mono text-[11px] text-muted-foreground">K</kbd>
                  <span className="text-xs text-muted-foreground ml-1">/ Ctrl+K</span>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Opens a searchable pop-up giving fast access to every screen and action without using the nav bar.
                Type any word to filter — results update instantly. Works everywhere, including while typing in a note.
              </p>
              <div className="border rounded-md divide-y divide-border text-sm overflow-hidden">
                {/* Navigate */}
                <div className="px-3 py-2 bg-muted/40">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Navigate</span>
                </div>
                {[
                  { label: 'Prime',          desc: 'Project list — your main working view' },
                  { label: 'Daily Digest',   desc: 'A focused daily summary of your active projects and open tasks' },
                  { label: 'Weekly Report',  desc: 'Work log entries grouped by project for the current week, ready to copy' },
                  { label: 'Monthly Report', desc: 'Same as Weekly Report but spanning a full calendar month' },
                  { label: 'Reporting',      desc: 'Dense read-only table for on-screen use during meetings' },
                  { label: 'Archive',        desc: 'Closed / completed projects' },
                  { label: 'Contacts',       desc: 'People and stakeholder directory' },
                  { label: 'Notebook',       desc: 'Personal notes and knowledge base with wiki-links' },
                  { label: 'Settings',       desc: 'This page' },
                ].map(({ label, desc }) => (
                  <div key={label} className="flex items-baseline gap-3 px-3 py-2">
                    <span className="w-28 shrink-0 font-medium text-sm">{label}</span>
                    <span className="text-xs text-muted-foreground">{desc}</span>
                  </div>
                ))}

                {/* Actions */}
                <div className="px-3 py-2 bg-muted/40">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Actions</span>
                </div>
                {[
                  { label: 'New Project', desc: 'Opens the project creation form' },
                  { label: 'New Task',    desc: 'Opens the quick task creation modal' },
                  { label: 'New Note',    desc: 'Opens the Notebook with a blank new page ready to write' },
                ].map(({ label, desc }) => (
                  <div key={label} className="flex items-baseline gap-3 px-3 py-2">
                    <span className="w-28 shrink-0 font-medium text-sm">{label}</span>
                    <span className="text-xs text-muted-foreground">{desc}</span>
                  </div>
                ))}

                {/* Projects */}
                <div className="px-3 py-2 bg-muted/40">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Projects</span>
                </div>
                <div className="px-3 py-2">
                  <span className="text-xs text-muted-foreground">
                    All your projects are listed and searchable by name. Selecting one jumps directly to its detail page.
                  </span>
                </div>
              </div>
            </div>

            {/* Other shortcuts */}
            <div className="space-y-2">
              <h3 className="font-medium text-sm">Other Shortcuts</h3>
              <div className="border rounded-md divide-y divide-border overflow-hidden">
                {[
                  {
                    keys: ['⌘', 'Shift', 'T'],
                    alt:  'Ctrl+Shift+T',
                    desc: 'Open quick task creation modal (global)',
                  },
                  {
                    keys: ['⌘', 'Shift', 'K'],
                    alt:  'Ctrl+Shift+K',
                    desc: 'In a text editor: insert a link (pre-fills the selected text), or edit the link under the cursor',
                  },
                  {
                    keys: ['⌘', 'Enter'],
                    alt:  'Ctrl+Enter',
                    desc: 'Save in editors and modals',
                  },
                  {
                    keys: ['[['],
                    alt:  null,
                    desc: 'In a text editor: link to a note, project, contact or area (suggestions appear as you type)',
                  },
                  {
                    keys: ['#'],
                    alt:  null,
                    desc: 'In a text editor: add a tag (existing tags are suggested); ⌘/Ctrl-click a tag to open it on the Tags screen',
                  },
                  {
                    keys: ['Esc'],
                    alt:  null,
                    desc: 'Return to main screen when no modal is open',
                  },
                  {
                    keys: ['/'],
                    alt:  null,
                    desc: 'Focus the top search box from anywhere; press Enter to jump to full search results',
                  },
                ].map(({ keys, alt, desc }) => (
                  <div key={desc} className="flex items-center gap-4 px-3 py-2">
                    <div className="flex items-center gap-1 shrink-0 w-44">
                      {keys.map(k => (
                        <kbd key={k} className="inline-flex h-5 items-center rounded border border-border bg-muted px-1.5 font-mono text-[11px] text-muted-foreground">{k}</kbd>
                      ))}
                      {alt && <span className="text-xs text-muted-foreground ml-1">/ {alt}</span>}
                    </div>
                    <span className="text-xs text-muted-foreground">{desc}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </TabsContent>

        {/* ── Data tab ────────────────────────────────────────────────── */}
        <TabsContent value="data" className="space-y-8">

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
                      Last saved to folder at {new Date(folderSave.lastSavedAt).toLocaleTimeString()}
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground/70 font-mono -mt-2"
                  title="Browsers only reveal the name of the folder you picked, not where it is on disk">
                  {storageFolderName ? `…/${storageFolderName}/myworker-data.json` : 'No folder chosen'}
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
                  <span className="font-medium text-foreground">Markdown copy:</span> once a day everything is also written
                  as readable .md files in the <span className="font-mono">{MIRROR_FOLDER}</span> folder — projects with their
                  tasks and work log, notes, contacts and journal — so your data can be read without the app (it opens as an
                  Obsidian vault). It's overwritten each day, so edit in MyWorker, not there.{' '}
                  {mirror ? `Last updated ${new Date(`${mirror.date}T12:00:00`).toLocaleDateString()}, ${mirror.files} files${mirror.failed ? `, ${mirror.failed} couldn't be written` : ''}.` : 'Not written yet.'}{' '}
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
                <span className="font-medium text-foreground">Trash:</span> deleted projects, tasks, log entries, notes and
                contacts can be restored for {TRASH_DAYS} days.{' '}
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

        </TabsContent>

        {/* ── License tab ─────────────────────────────────────────────── */}
        <TabsContent value="markdown" className="pt-4 max-w-2xl space-y-6">
          <div>
            <h3 className="text-sm font-semibold mb-3">Display</h3>
            <p className="text-xs text-muted-foreground mb-4">
              Control how markdown is rendered across all fields. Changes apply live — the previews below update as you adjust each setting.
            </p>

            <div className="space-y-5">
              {/* Paragraph spacing */}
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Paragraph spacing</label>
                <div className="flex gap-1">
                  {(['compact', 'normal', 'relaxed'] as const).map(v => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => { setProseSpacing(v); localStorage.setItem('myworker:prose-spacing', v) }}
                      className={`px-2 py-0.5 rounded text-xs border transition-colors capitalize ${proseSpacing === v ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent'}`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">Vertical gap between paragraphs.</p>
                <div className="border rounded-md p-3 bg-muted/20">
                  <MarkdownContent>{'First paragraph of the preview.\n\nSecond paragraph — spacing above reflects your choice.'}</MarkdownContent>
                </div>
              </div>

              {/* List spacing */}
              <div className="space-y-1.5">
                <label className="text-sm font-medium">List spacing</label>
                <div className="flex gap-1">
                  {(['compact', 'normal', 'relaxed'] as const).map(v => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => { setListSpacing(v); localStorage.setItem('myworker:prose-list-spacing', v) }}
                      className={`px-2 py-0.5 rounded text-xs border transition-colors capitalize ${listSpacing === v ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent'}`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">Vertical gap between list items.</p>
                <div className="border rounded-md p-3 bg-muted/20">
                  <MarkdownContent>{'- First item\n- Second item\n- Third item'}</MarkdownContent>
                </div>
              </div>

              {/* Base font size */}
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Base font size</label>
                <div className="flex gap-1">
                  {([['s', 'Small'], ['m', 'Medium'], ['l', 'Large']] as const).map(([v, lbl]) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => { setBaseFontSize(v); localStorage.setItem('myworker:prose-base-size', v) }}
                      className={`px-2 py-0.5 rounded text-xs border transition-colors ${baseFontSize === v ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent'}`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">Base text size of markdown fields.</p>
                <div className="border rounded-md p-3 bg-muted/20">
                  <MarkdownContent>{'The quick brown fox jumps over the lazy dog.'}</MarkdownContent>
                </div>
              </div>

              {/* Code block line wrapping */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="prose-code-wrap"
                    checked={codeWrap}
                    onCheckedChange={v => { const next = v === true; setCodeWrap(next); localStorage.setItem('myworker:prose-code-wrap', String(next)) }}
                  />
                  <label htmlFor="prose-code-wrap" className="text-sm font-medium cursor-pointer select-none">Wrap long lines in code blocks</label>
                </div>
                <p className="text-xs text-muted-foreground">When off, long lines scroll horizontally instead of wrapping.</p>
                <div className="border rounded-md p-3 bg-muted/20">
                  <MarkdownContent>{'```\nconst reallyLongVariableName = someFunction(withAnArgument, andAnother, andYetAnotherOne)\n```'}</MarkdownContent>
                </div>
              </div>

              {/* Blockquote quote marks */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="blockquote-quotes"
                    checked={blockquoteQuotes}
                    onCheckedChange={v => { const next = v === true; setBlockquoteQuotes(next); localStorage.setItem('myworker:blockquote-quotes', String(next)) }}
                  />
                  <label htmlFor="blockquote-quotes" className="text-sm font-medium cursor-pointer select-none">Show blockquote quotation marks</label>
                </div>
                <p className="text-xs text-muted-foreground">When off, blockquotes show only the left border bar (no “ ” marks).</p>
                <div className="border rounded-md p-3 bg-muted/20">
                  <MarkdownContent>{'> A quoted line of text.'}</MarkdownContent>
                </div>
              </div>
            </div>
          </div>

          <Separator />

          <div>
            <h3 className="text-sm font-semibold mb-3">Markdown Reference</h3>
            <p className="text-xs text-muted-foreground mb-4">
              All text fields in MyWorker use a rich markdown editor. You can type markdown syntax directly or use the formatting toolbar — fixed at the top of the Notebook editor, and floating (appears while editing) in the smaller note fields.
            </p>

            {([
              {
                heading: 'Text Formatting',
                rows: [
                  ['`**text**`', 'Bold'],
                  ['`*text*`', 'Italic'],
                  ['`~~text~~`', 'Strikethrough'],
                  ['`==text==`', 'Highlight (amber background)'],
                  ['`` `text` ``', 'Inline code'],
                ],
              },
              {
                heading: 'Headings',
                rows: [
                  ['`# Heading`', 'Heading 1'],
                  ['`## Heading`', 'Heading 2'],
                  ['`### Heading`', 'Heading 3'],
                ],
              },
              {
                heading: 'Lists',
                rows: [
                  ['`- item`', 'Bullet list (also `*` or `+`)'],
                  ['`1. item`', 'Numbered list'],
                  ['`[ ] task`', 'Task list — type `[ ] ` (or `[x] ` for checked) at the start of a line to get a clickable checkbox. Note: a leading dash (`- [ ] `) makes a normal bullet while typing, but pasted or saved `- [ ] ` markdown still renders as a checkbox.'],
                ],
              },
              {
                heading: 'Blocks',
                rows: [
                  ['`> text`', 'Blockquote'],
                  ['` ``` `', 'Code block'],
                  ['`---`', 'Horizontal rule'],
                ],
              },
              {
                heading: 'Links & Tables',
                rows: [
                  ['`[label](url)`', 'Hyperlink'],
                  ['`[[Name]]`', 'Wiki link — links to a note, project, contact, or area; shows blue if the target exists'],
                  ['`| A | B |`', 'Table — the toolbar table button opens a size picker; with the cursor inside a table, the toolbar shows row/column add & delete controls. Tab / Shift+Tab move between cells.'],
                ],
              },
              {
                heading: 'Auto Typography',
                rows: [
                  ['--', 'En dash (–)'],
                  ['---', 'Em dash (—)'],
                  ['...', 'Ellipsis (…)'],
                  ['"quoted"', 'Curly double quotes (" ")'],
                  ["'quoted'", "Curly single quotes (' ')"],
                  ["1/2  1/4  3/4", 'Fractions (½ ¼ ¾)'],
                  ['(c)  (r)  (tm)', 'Symbols (© ® ™)'],
                ],
              },
              {
                heading: 'Not Supported',
                rows: [
                  ['`^superscript^`', 'Superscript'],
                  ['`~subscript~`', 'Subscript'],
                  ['Merged table cells', 'Markdown pipe tables cannot represent merged cells'],
                  ['Table column widths / alignment', 'Not representable in the stored markdown'],
                ],
              },
            ] as { heading: string; rows: [string, string][] }[]).map(section => (
              <div key={section.heading} className="mb-5">
                <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">{section.heading}</h4>
                <table className="w-full text-sm border-collapse">
                  <tbody>
                    {section.rows.map(([syntax, desc]) => (
                      <tr key={syntax} className="border-b border-border/50 last:border-0">
                        <td className="py-1.5 pr-6 font-mono text-xs whitespace-nowrap text-foreground/80 w-44">{syntax.replace(/^`|`$/g, '').trim()}</td>
                        <td className="py-1.5 text-muted-foreground">{desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

            <p className="text-xs text-muted-foreground border-t pt-4">
              Tip: select any text in the editor to reveal the floating toolbar for bold, italic, highlight, headings, code, and tables.
              Place the cursor inside a table to reveal row and column controls in the same toolbar.
            </p>
          </div>
        </TabsContent>

        <TabsContent value="license" className="space-y-4 pt-4 max-w-2xl">
          <h2 className={sectionTitle}>License</h2>
          <p className="text-sm text-muted-foreground">
            MyWorker is released into the public domain under the <strong>Unlicense</strong> — the most permissive open-source license available.
            You are free to use, copy, modify, publish, sell, or distribute this software for any purpose, with no restrictions.
          </p>
          <pre className="text-xs text-muted-foreground bg-muted rounded-md p-4 whitespace-pre-wrap font-mono leading-relaxed">
{`This is free and unencumbered software released into the public domain.

Anyone is free to copy, modify, publish, use, compile, sell, or
distribute this software, either in source code form or as a compiled
binary, for any purpose, commercial or non-commercial, and by any means.

In jurisdictions that recognize copyright laws, the author or authors
of this software dedicate any and all copyright interest in the software
to the public domain. We make this dedication for the benefit of the
public at large and to the detriment of our heirs and successors.
We intend this dedication to be an overt act of relinquishment in
perpetuity of all present and future rights to this software under
copyright law.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL
THE AUTHORS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

For more information, please refer to <https://unlicense.org>`}
          </pre>
        </TabsContent>

      </Tabs>
    </div>
  )
}
