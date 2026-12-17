import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Trash2, Search, X, FileDown, Star, PanelRight, ArrowUpDown, Check, Pin, PinOff, ChevronRight, ChevronsDownUp, ChevronsUpDown, Hash } from 'lucide-react'
import { ENTITY_ICONS } from '@/lib/icons'
import { usePinnedView } from '@/contexts/PinnedViewContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { exportNote, exportNoteZip, type NoteExportFormat } from '@/lib/noteExport'
import { toast } from 'sonner'
import { MarkdownField } from '@/components/MarkdownField'
import { BacklinksPanel } from '@/components/BacklinksPanel'
import {
  getAllNotebookPages, getNotebookPageById, createNotebookPage,
  updateNotebookPage, deleteNotebookPage, rebuildLinks,
  setNotebookPageStarred, setNotebookPagePinned, getTemplatePage,
} from '@/db/notebook'
import { DEFAULT_OPEN_GROUPS, groupNotes } from '@/lib/noteGroups'
import { pageTags } from '@/lib/relatedNotes'
import { tagLabel } from '@/lib/tags'
import { RelatedNotes } from '@/components/RelatedNotes'
import { useMakeTask } from '@/components/useMakeTask'
import { localToday, utcTimestampToLocalDate } from '@/lib/utils'
import { loadWeekStartDay } from '@/lib/week'
import { useWikiEntities } from '@/hooks/useWikiEntities'
import type { NotebookPage } from '@/types'
import { askConfirm } from '@/lib/confirm'

function relativeTime(dateStr: string): string {
  const d = new Date(dateStr.replace(' ', 'T').replace(/([^Z])$/, '$1Z'))
  const diff = Date.now() - d.getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  if (days < 7) return `${days}d ago`
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

type NoteSort = 'modified' | 'added' | 'name'

const NOTE_SORTS: { value: NoteSort; label: string }[] = [
  { value: 'modified', label: 'Date modified' },
  { value: 'added', label: 'Date added' },
  { value: 'name', label: 'Name' },
]

const SORT_KEY = 'myworker:notebook-sort'

// Sections of the list that are open (Today, This week…); the rest are collapsed
const OPEN_GROUPS_KEY = 'myworker:notebook-open-groups'

function loadOpenGroups(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(OPEN_GROUPS_KEY) ?? 'null')
    return new Set(Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : DEFAULT_OPEN_GROUPS)
  } catch {
    return new Set(DEFAULT_OPEN_GROUPS)
  }
}

function saveOpenGroups(open: Set<string>) {
  try { localStorage.setItem(OPEN_GROUPS_KEY, JSON.stringify([...open])) } catch { /* not remembered */ }
}

function loadNoteSort(): NoteSort {
  try {
    const v = localStorage.getItem(SORT_KEY)
    return NOTE_SORTS.some(s => s.value === v) ? v as NoteSort : 'modified'
  } catch {
    return 'modified'
  }
}

export default function NotebookPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedId = searchParams.get('page') ? Number(searchParams.get('page')) : null
  const { pin } = usePinnedView()

  const [pages, setPages] = useState<NotebookPage[]>([])
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [starred, setStarred] = useState(false)
  const [listSearch, setListSearch] = useState('')
  const [starredOnly, setStarredOnly] = useState(false)
  const [sort, setSort] = useState<NoteSort>(loadNoteSort)
  const [openGroups, setOpenGroups] = useState<Set<string>>(loadOpenGroups)
  // Show only pages with this #tag (a tagKey), or every page
  const [tagFilter, setTagFilter] = useState<string | null>(null)
  const [tagMenuOpen, setTagMenuOpen] = useState(false)
  // "→ Task" on a checklist line; the new task's notes say which page it came from
  const [makeTask, makeTaskModal] = useMakeTask(title.trim() ? `From [[${title.trim()}]]` : 'From the Notebook')
  // The same list every other editor uses (archived projects included), reloaded
  // whenever a page, project, contact or area is created, renamed or deleted.
  const wikiEntities = useWikiEntities()
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved')
  const [isNew, setIsNew] = useState(false)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const currentPageId = useRef<number | null>(null)

  const loadPages = useCallback(async (): Promise<NotebookPage[]> => {
    const p = await getAllNotebookPages()
    setPages(p)
    return p
  }, [])

  useEffect(() => {
    loadPages()
    // ?new=1 from CommandPalette "New Note" action
    if (searchParams.get('new') === '1') {
      // Declared below; effects run after render, when it already exists
      // eslint-disable-next-line react-hooks/immutability
      handleNewPage()
    } else if (searchParams.get('page') === null) {
      // Default to last viewed page if no page is selected
      const lastId = localStorage.getItem('myworker:notebook-last-page')
      if (lastId) setSearchParams({ page: lastId }, { replace: true })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (selectedId === null) {
      if (!isNew) {
        setTitle('')
        setBody('')
        setStarred(false)
      }
      currentPageId.current = null
      return
    }
    localStorage.setItem('myworker:notebook-last-page', String(selectedId))
    // Already showing this page (it was just created here) — reloading would
    // reset the editor and drop anything typed while the create was saving.
    if (selectedId === currentPageId.current) return
    getNotebookPageById(selectedId).then(p => {
      if (p) {
        setTitle(p.title)
        setBody(p.body)
        setStarred(p.starred)
        setIsNew(false)
        setSaveStatus('saved')
        currentPageId.current = p.id
      }
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  // A save is always bound to the page it was typed into (captured when scheduled),
  // never to whatever page happens to be open when the timer fires — otherwise
  // switching pages mid-debounce would write one page's text into another.
  type PendingSave = { pageId: number | null; title: string; body: string }
  const pendingSave = useRef<PendingSave | null>(null)
  // In-flight create for the current unsaved new page, so saves queued before the
  // INSERT resolves update that page instead of creating duplicates.
  const pendingCreate = useRef<Promise<number> | null>(null)

  const doSave = useCallback(async ({ pageId, title: newTitle, body: newBody }: PendingSave) => {
    setSaveStatus('saving')
    try {
      if (pageId === null) {
        let create = pendingCreate.current
        if (create) {
          const id = await create
          await updateNotebookPage(id, newTitle || 'Untitled', newBody)
          await rebuildLinks(id, newBody)
        } else {
          create = createNotebookPage(newTitle || 'Untitled', newBody)
          pendingCreate.current = create
          const id = await create
          await rebuildLinks(id, newBody)
          // Only adopt the new page if the user is still on it
          if (pendingCreate.current === create && currentPageId.current === null) {
            currentPageId.current = id
            setIsNew(false)
            setSearchParams({ page: String(id) })
          }
        }
      } else {
        await updateNotebookPage(pageId, newTitle || 'Untitled', newBody)
        await rebuildLinks(pageId, newBody)
      }
      await loadPages()
      setSaveStatus('saved')
    } catch (err) {
      toast.error(`Failed to save: ${err instanceof Error ? err.message : String(err)}`)
      setSaveStatus('unsaved')
    }
  }, [loadPages, setSearchParams])

  // Use a ref so the timer always calls the latest doSave (avoids stale closure)
  const doSaveRef = useRef(doSave)
  doSaveRef.current = doSave

  /** Save any pending edit immediately (to the page it belongs to). */
  const flushSave = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = null
    const pending = pendingSave.current
    pendingSave.current = null
    if (pending) doSaveRef.current(pending)
  }, [])

  const scheduleSave = useCallback((newTitle: string, newBody: string) => {
    setSaveStatus('unsaved')
    pendingSave.current = { pageId: currentPageId.current, title: newTitle, body: newBody }
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(flushSave, 800)
  }, [flushSave])

  // Flush any pending debounced save immediately when the component unmounts
  // (e.g. user presses Escape or navigates away before the 800ms timer fires).
  useEffect(() => flushSave, [flushSave])

  // …and when the tab is hidden or closed, rather than waiting out the timer
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flushSave() }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [flushSave])

  const handleNewPage = useCallback(() => {
    flushSave()
    pendingCreate.current = null
    setIsNew(true)
    setTitle('')
    setBody('')
    setStarred(false)
    setSaveStatus('unsaved')
    currentPageId.current = null
    setSearchParams({})
    // Start from the new-page template (Settings → Editor), unless something was typed already
    getTemplatePage('page')
      .then(t => { if (t?.body && currentPageId.current === null) setBody(b => b === '' ? t.body : b) })
      .catch(err => console.warn('[MyWorker] Could not load the new-page template', err))
  }, [flushSave, setSearchParams])

  const toggleStar = async () => {
    const id = currentPageId.current
    if (id === null) return
    const next = !starred
    setStarred(next)
    setPages(prev => prev.map(p => p.id === id ? { ...p, starred: next } : p))
    try {
      await setNotebookPageStarred(id, next)
    } catch (err) {
      // Roll back optimistic update on failure
      setStarred(!next)
      setPages(prev => prev.map(p => p.id === id ? { ...p, starred: !next } : p))
      toast.error(`Failed to update star: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // Pinned pages stay at the top of the list whatever the sort; not an edit
  const togglePinned = async (page: NotebookPage) => {
    const next = !page.pinned
    setPages(prev => prev.map(p => p.id === page.id ? { ...p, pinned: next } : p))
    try {
      await setNotebookPagePinned(page.id, next)
    } catch (err) {
      setPages(prev => prev.map(p => p.id === page.id ? { ...p, pinned: !next } : p))
      toast.error(`Failed to update pin: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const handleDelete = async (page: NotebookPage, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!(await askConfirm(`Delete "${page.title || 'Untitled'}"? It moves to the Trash, where you can restore it for 30 days.`, { title: 'Move to Trash?', confirmLabel: 'Move to Trash', destructive: true }))) return
    // Drop an unsaved edit to the page being deleted; flush any other page's edit first
    if (pendingSave.current?.pageId === page.id) {
      if (saveTimer.current) clearTimeout(saveTimer.current)
      saveTimer.current = null
      pendingSave.current = null
    } else {
      flushSave()
    }
    try {
      await deleteNotebookPage(page.id)
      toast.success('Page deleted')
      if (selectedId === page.id || currentPageId.current === page.id) {
        currentPageId.current = null
        setSearchParams({})
        setTitle('')
        setBody('')
        setIsNew(false)
      }
      await loadPages()
    } catch (err) {
      toast.error(`Failed to delete: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // The open page as last saved (title included) — drives the backlinks panel
  const savedPage = !isNew && selectedId !== null ? pages.find(p => p.id === selectedId) ?? null : null

  // Each page's #tags (title and text), and every tag used in the Notebook with its count
  const tagsByPage = useMemo(() => new Map(pages.map(p => [p.id, pageTags(p)])), [pages])
  const notebookTags = useMemo(() => {
    const counts = new Map<string, { name: string; count: number }>()
    for (const tags of tagsByPage.values()) {
      for (const [key, name] of tags) counts.set(key, { name: counts.get(key)?.name ?? name, count: (counts.get(key)?.count ?? 0) + 1 })
    }
    return [...counts].map(([key, v]) => ({ key, ...v }))
      .sort((a, b) => b.count - a.count || tagLabel(a.name).localeCompare(tagLabel(b.name), undefined, { sensitivity: 'base' }))
  }, [tagsByPage])
  const tagFilterLabel = tagFilter ? tagLabel(notebookTags.find(t => t.key === tagFilter)?.name ?? tagFilter) : ''

  const filteredPages = useMemo(() => {
    let list = starredOnly ? pages.filter(p => p.starred) : pages
    if (tagFilter) list = list.filter(p => tagsByPage.get(p.id)?.has(tagFilter))
    const q = listSearch.trim().toLowerCase()
    if (q) {
      list = list.filter(p =>
        (p.title || 'Untitled').toLowerCase().includes(q) ||
        p.body.toLowerCase().includes(q)
      )
    }
    // Dates are newest first; names A–Z
    return [...list].sort((a, b) =>
      sort === 'name' ? (a.title || 'Untitled').localeCompare(b.title || 'Untitled', undefined, { sensitivity: 'base', numeric: true })
        : sort === 'added' ? b.createdAt.localeCompare(a.createdAt)
        : b.updatedAt.localeCompare(a.updatedAt))
  }, [pages, listSearch, starredOnly, sort, tagFilter, tagsByPage])

  const searching = listSearch.trim() !== '' || tagFilter !== null

  const openPage = (id: number) => {
    flushSave()
    pendingCreate.current = null
    setIsNew(false)
    setSearchParams({ page: String(id) })
  }
  const groups = useMemo(() => groupNotes(filteredPages, {
    dateOf: p => utcTimestampToLocalDate(sort === 'added' ? p.createdAt : p.updatedAt) ?? '',
    today: localToday(),
    weekStart: loadWeekStartDay(),
    byDate: sort !== 'name',
  }), [filteredPages, sort])
  // While filtering, every match is shown
  const isOpen = (key: string) => searching || openGroups.has(key)
  const allOpen = groups.every(g => isOpen(g.key))
  const setGroups = (next: Set<string>) => { setOpenGroups(next); saveOpenGroups(next) }
  const toggleGroup = (key: string) => {
    const next = new Set(openGroups)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setGroups(next)
  }
  const toggleAllGroups = () => {
    const next = new Set(openGroups)
    for (const g of groups) {
      if (allOpen) next.delete(g.key)
      else next.add(g.key)
    }
    setGroups(next)
  }

  // The open page's section opens, so the page is visible in the list
  const selectedGroup = groups.find(g => g.items.some(p => p.id === selectedId))?.key
  useEffect(() => {
    if (!selectedGroup) return
    setOpenGroups(prev => {
      if (prev.has(selectedGroup)) return prev
      const next = new Set(prev).add(selectedGroup)
      saveOpenGroups(next)
      return next
    })
  }, [selectedGroup])

  const chooseSort = (value: NoteSort) => {
    setSort(value)
    try { localStorage.setItem(SORT_KEY, value) } catch { /* not remembered */ }
  }

  const showEditor = isNew || selectedId !== null

  return (
    <div className="flex h-[calc(100vh-64px)] overflow-hidden">
      {/* Left sidebar */}
      <div className="w-80 shrink-0 border-r flex flex-col">
        <div className="px-3 py-3 border-b flex items-center gap-2 shrink-0">
          <ENTITY_ICONS.note className="h-4 w-4 text-muted-foreground shrink-0" />
          <span className="text-sm font-semibold flex-1">Notebook</span>
          <Button
            size="sm" variant="ghost" className="h-7 w-7 p-0"
            onClick={handleNewPage} title="New page"
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        <div className="px-2 py-2 border-b shrink-0 flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground pointer-events-none" />
            <Input
              value={listSearch}
              onChange={e => setListSearch(e.target.value)}
              placeholder="Filter…"
              className="h-7 pl-6 pr-6 text-xs"
            />
            {listSearch && (
              <button
                onClick={() => setListSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <button
            onClick={() => setStarredOnly(v => !v)}
            title={starredOnly ? 'Show all notes' : 'Show starred only'}
            className={`h-7 w-7 shrink-0 flex items-center justify-center rounded border transition-colors ${
              starredOnly ? 'text-amber-500 border-amber-400/60 bg-amber-500/10' : 'text-muted-foreground border-input hover:text-foreground hover:bg-accent'
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${starredOnly ? 'fill-amber-500' : ''}`} />
          </button>
          <Popover open={tagMenuOpen} onOpenChange={setTagMenuOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                title={tagFilter ? `Showing #${tagFilterLabel}` : 'Show notes with a tag'}
                className={`h-7 w-7 shrink-0 flex items-center justify-center rounded border transition-colors ${
                  tagFilter ? 'text-foreground border-foreground/40 bg-accent' : 'text-muted-foreground border-input hover:text-foreground hover:bg-accent'
                }`}
              >
                <Hash className="h-3.5 w-3.5" />
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-56 p-1 max-h-80 overflow-y-auto" align="end">
              {notebookTags.length === 0 ? (
                <p className="px-2 py-1.5 text-xs text-muted-foreground">No #tags in your notes yet.</p>
              ) : notebookTags.map(t => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => { setTagFilter(tagFilter === t.key ? null : t.key); setTagMenuOpen(false) }}
                  className="w-full flex items-center gap-2 px-2 py-1.5 text-sm rounded hover:bg-accent text-left"
                >
                  <Check className={`h-3.5 w-3.5 shrink-0 ${tagFilter === t.key ? '' : 'invisible'}`} />
                  <span className="truncate">#{tagLabel(t.name)}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{t.count}</span>
                </button>
              ))}
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                title={`Sort: ${NOTE_SORTS.find(s => s.value === sort)?.label}`}
                className="h-7 w-7 shrink-0 flex items-center justify-center rounded border border-input text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
              >
                <ArrowUpDown className="h-3.5 w-3.5" />
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-44 p-1" align="end">
              {NOTE_SORTS.map(s => (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => chooseSort(s.value)}
                  className="w-full flex items-center gap-2 px-2 py-1.5 text-sm rounded hover:bg-accent text-left"
                >
                  <Check className={`h-3.5 w-3.5 ${sort === s.value ? '' : 'invisible'}`} />
                  {s.label}
                </button>
              ))}
            </PopoverContent>
          </Popover>
          <button
            type="button"
            onClick={toggleAllGroups}
            disabled={searching}
            title={allOpen ? 'Collapse all sections' : 'Expand all sections'}
            className="h-7 w-7 shrink-0 flex items-center justify-center rounded border border-input text-muted-foreground hover:text-foreground hover:bg-accent transition-colors disabled:opacity-40"
          >
            {allOpen ? <ChevronsDownUp className="h-3.5 w-3.5" /> : <ChevronsUpDown className="h-3.5 w-3.5" />}
          </button>
        </div>
        {tagFilter && (
          <div className="px-3 py-1.5 border-b shrink-0 flex items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Tagged</span>
            <span className="inline-flex items-center gap-1 px-1.5 rounded bg-muted font-medium">
              #{tagFilterLabel}
              <button type="button" onClick={() => setTagFilter(null)} title="Show all notes" className="text-muted-foreground hover:text-foreground">
                <X className="h-3 w-3" />
              </button>
            </span>
          </div>
        )}
        <div className="flex-1 overflow-y-auto">
          {isNew && !currentPageId.current && (
            <div className="px-3 py-2 bg-accent/40 border-b">
              <div className="text-sm font-medium text-muted-foreground italic truncate">
                {title || 'New page…'}
              </div>
            </div>
          )}
          {groups.map(group => (
            <section key={group.key} aria-label={group.label}>
              <button
                type="button"
                onClick={() => toggleGroup(group.key)}
                aria-expanded={isOpen(group.key)}
                className="sticky top-0 z-10 w-full flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-muted-foreground bg-muted/80 backdrop-blur border-b border-border/50 hover:text-foreground"
              >
                <ChevronRight className={`h-3.5 w-3.5 transition-transform ${isOpen(group.key) ? 'rotate-90' : ''}`} />
                {group.key === 'pinned' && <Pin className="h-3 w-3" />}
                {group.label}
                <span className="ml-auto font-normal">{group.items.length}</span>
              </button>
              {isOpen(group.key) && group.items.map(page => (
            <div
              key={page.id}
              onClick={() => openPage(page.id)}
              className={`group px-3 py-2 cursor-pointer flex items-start gap-1 hover:bg-accent transition-colors border-b border-border/50 ${selectedId === page.id && !isNew ? 'bg-accent' : ''}`}
            >
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium truncate">{page.title || 'Untitled'}</div>
                <div className="text-xs text-muted-foreground">
                  {sort === 'added' ? `Added ${relativeTime(page.createdAt)}` : relativeTime(page.updatedAt)}
                </div>
              </div>
              <div className="flex items-start gap-1 shrink-0 mt-0.5">
                {page.starred && (
                  <Star className="h-3.5 w-3.5 text-amber-500 fill-amber-500 shrink-0" aria-label="Starred" />
                )}
                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 shrink-0">
                <button
                  type="button"
                  onClick={e => { e.stopPropagation(); togglePinned(page) }}
                  className="p-0.5 rounded text-muted-foreground hover:text-foreground transition-colors"
                  title={page.pinned ? 'Unpin from the top of the list' : 'Pin to the top of the list'}
                >
                  {page.pinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
                </button>
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      onClick={e => e.stopPropagation()}
                      className="p-0.5 rounded text-muted-foreground hover:text-foreground transition-colors"
                      title="Export note"
                    >
                      <FileDown className="h-3 w-3" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-44 p-1" align="end" onClick={e => e.stopPropagation()}>
                    {(['md', 'pdf'] as NoteExportFormat[]).map(fmt => (
                      <button
                        key={fmt}
                        type="button"
                        className="w-full text-left px-2 py-1 text-sm rounded hover:bg-accent transition-colors"
                        onClick={() => exportNote(page, fmt)}
                      >
                        {fmt === 'md' ? 'Markdown (.md)' : 'PDF (print)'}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="w-full text-left px-2 py-1 text-sm rounded hover:bg-accent transition-colors"
                      onClick={() => exportNoteZip(page).catch(err => toast.error(`Export failed: ${err instanceof Error ? err.message : String(err)}`))}
                    >
                      ZIP (note + images)
                    </button>
                  </PopoverContent>
                </Popover>
                <button
                  type="button"
                  onClick={(e) => handleDelete(page, e)}
                  className="p-0.5 rounded text-muted-foreground hover:text-destructive transition-colors"
                  title="Delete page"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
                </div>
              </div>
            </div>
              ))}
            </section>
          ))}
          {filteredPages.length === 0 && !isNew && (
            <div className="px-3 py-8 text-center text-xs text-muted-foreground">
              {listSearch || tagFilter ? 'No pages match.' : starredOnly ? 'No starred notes.' : 'No pages yet.'}
            </div>
          )}
        </div>
      </div>

      {/* Right panel */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {showEditor ? (
          <>
            <div className="shrink-0 px-8 pt-6 pb-2 flex items-center gap-3 border-b">
              <Input
                value={title}
                spellCheck
                onChange={e => { setTitle(e.target.value); scheduleSave(e.target.value, body) }}
                placeholder="Untitled"
                className="border-0 border-b border-border/50 rounded-none text-xl font-semibold px-0 h-auto pb-1 focus-visible:ring-0 shadow-none flex-1"
              />
              <span className={`text-xs shrink-0 ${
                saveStatus === 'saved' ? 'text-muted-foreground/60' :
                saveStatus === 'saving' ? 'text-amber-500' : 'text-orange-500'
              }`}>
                {saveStatus === 'saved' ? 'Saved' : saveStatus === 'saving' ? 'Saving…' : 'Unsaved changes'}
              </span>
            </div>
            <div className="flex-1 min-h-0 flex flex-col px-8 py-6">
              <MarkdownField
                id="notebook-body"
                value={body}
                onChange={v => { setBody(v); scheduleSave(title, v) }}
                placeholder="Start writing… type [[ to link to a project, contact, area, or another note."
                rows={16}
                fillHeight
                fixedToolbar
                expandable
                enableWikiLinks
                wikiEntities={wikiEntities}
                onMakeTask={makeTask}
                headerActions={currentPageId.current !== null ? (
                  <>
                    <button
                      type="button"
                      onClick={() => pin(`/notebook?page=${currentPageId.current}`)}
                      title="Show this note in the side pane"
                      className="transition-colors p-0.5 rounded text-muted-foreground hover:text-foreground"
                    >
                      <PanelRight size={14} />
                    </button>
                    {savedPage && (
                      <button
                        type="button"
                        onClick={() => togglePinned(savedPage)}
                        title={savedPage.pinned ? 'Unpin from the top of the Notebook list' : 'Pin to the top of the Notebook list'}
                        className={`transition-colors p-0.5 rounded ${savedPage.pinned ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                      >
                        <Pin size={14} className={savedPage.pinned ? 'fill-current' : ''} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={toggleStar}
                      title={starred ? 'Unstar this note' : 'Star this note'}
                      className={`transition-colors p-0.5 rounded ${starred ? 'text-amber-500' : 'text-muted-foreground hover:text-foreground'}`}
                    >
                      <Star size={14} className={starred ? 'fill-amber-500' : ''} />
                    </button>
                  </>
                ) : undefined}
              />
              {/* What links here — other notes, plus work log entries, tasks, journal and
                  contacts. Keyed on the saved title so it refreshes after a rename is saved,
                  not on every keystroke. */}
              {savedPage && (
                <div className="shrink-0">
                  <BacklinksPanel key={`${savedPage.id}-${savedPage.title}`} targetType="page" targetId={savedPage.id} entityName={savedPage.title || 'Untitled'} />
                  <RelatedNotes key={savedPage.id} page={savedPage} pages={pages} onOpen={openPage} onTag={setTagFilter} />
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground gap-3">
            <ENTITY_ICONS.note className="h-12 w-12 opacity-20" />
            <p className="text-sm">Select a page or create a new one.</p>
            <Button size="sm" onClick={handleNewPage}>
              <Plus className="h-4 w-4 mr-1" />New Page
            </Button>
          </div>
        )}
      </div>
      {makeTaskModal}
    </div>
  )
}
