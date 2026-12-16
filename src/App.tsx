import { useEffect, useState, useRef } from 'react'
import { BrowserRouter, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { toast } from 'sonner'
import { Toaster } from '@/components/ui/sonner'
import { DbProvider } from '@/hooks/useDb'
import { SCREEN_ICONS } from '@/lib/icons'
import { DataDropDialog } from '@/components/DataDropDialog'
import { consumeRecoveryNotice, FOLDER_CONFLICT_EVENT, FOLDER_SAVE_EVENT, getFolderSaveStatus, persistToUserFolder } from '@/db'
import { TaskModal } from '@/components/TaskModal'
import { ProjectModal } from '@/components/ProjectModal'
import { SearchProvider, useSearch } from '@/contexts/SearchContext'
import { PinnedViewProvider, usePinnedView } from '@/contexts/PinnedViewContext'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { X, Moon, Sun, PanelRight, ChevronDown } from 'lucide-react'

import { loadGuiSettings, buttonStyle } from '@/lib/guiSettings'
import { getAppName } from '@/lib/appName'
import { AppRoutes } from '@/components/AppRoutes'
import { PinnedPane } from '@/components/PinnedPane'
import { SPLIT_MIN_PCT, SPLIT_MAX_PCT } from '@/lib/constants'
import { CommandPalette } from '@/components/CommandPalette'
import { followSystemTheme, setThemeMode, THEME_EVENT } from '@/lib/theme'


const NAV_ITEMS = [
  { to: '/', label: 'Projects', icon: SCREEN_ICONS.projects },
  { to: '/journal', label: 'Journal', icon: SCREEN_ICONS.journal },
  { to: '/notebook', label: 'Notebook', icon: SCREEN_ICONS.notebook },
  { to: '/contacts', label: 'Contacts', icon: SCREEN_ICONS.contacts },
  { to: '/tags', label: 'Tags', icon: SCREEN_ICONS.tags },
  { to: '/calendar', label: 'Calendar', icon: SCREEN_ICONS.calendar },
  { to: '/search', label: 'Search', icon: SCREEN_ICONS.search },
  { to: '/settings', label: 'Settings', icon: SCREEN_ICONS.settings },
]

// The "More" menu sits after Calendar
const MORE_AFTER = NAV_ITEMS.findIndex(i => i.to === '/calendar') + 1

// Screens used less often, kept in the "More" menu so the bar fits
const MORE_ITEMS = [
  { to: '/reporting', label: 'Dashboard', icon: SCREEN_ICONS.dashboard },
  { to: '/reports', label: 'Reports', icon: SCREEN_ICONS.reports },
  { to: '/archive', label: 'Archive', icon: SCREEN_ICONS.archive },
]

function NavBar({ isDark, onToggleDark }: { isDark: boolean; onToggleDark: () => void }) {
  const { query, setQuery } = useSearch()
  const { pinnedUrl, pin, unpin } = usePinnedView()
  const location = useLocation()
  const navigate = useNavigate()
  // Force a re-render whenever button GUI settings change (Settings page dispatches this)
  const [, forceGuiUpdate] = useState(0)

  // Clear search when navigating to a different route
  useEffect(() => { setQuery('') }, [location.pathname, setQuery])

  // "/" focuses the search box from anywhere (unless typing in a field/editor)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const el = document.activeElement as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable || el.closest('.ProseMirror'))) return
      e.preventDefault()
      document.getElementById('navbar-search')?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const handler = () => forceGuiUpdate(n => n + 1)
    window.addEventListener('myworker:gui-settings-changed', handler)
    return () => window.removeEventListener('myworker:gui-settings-changed', handler)
  }, [])

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `px-3 py-2 rounded-md text-sm font-medium transition-colors ${
      isActive
        ? 'bg-primary text-primary-foreground'
        : 'text-muted-foreground hover:text-foreground hover:bg-accent'
    }`

  const { buttonColor, buttonOpacity } = loadGuiSettings()
  const btnStyle = buttonStyle(buttonColor, buttonOpacity)
  const navStyle = ({ isActive }: { isActive: boolean }) => isActive ? btnStyle : {}
  const [moreOpen, setMoreOpen] = useState(false)
  // On a "More" screen the button shows its name, so the bar still says where you are
  const activeMore = MORE_ITEMS.find(i => location.pathname === i.to || location.pathname.startsWith(i.to + '/'))
  const MoreIcon = activeMore?.icon
  const navLink = ({ to, label, icon: Icon }: typeof NAV_ITEMS[number]) => (
    <NavLink key={to} to={to} end={to === '/'} className={linkClass} style={navStyle}>
      <span className="flex items-center gap-1.5"><Icon className="h-3.5 w-3.5" />{label}</span>
    </NavLink>
  )

  return (
    <nav className="border-b bg-background px-6 py-3 flex items-center gap-2">
      <img src="/myworker.png" alt={getAppName()} title={getAppName()} className="w-7 h-7 rounded-md mr-4" />
      {NAV_ITEMS.slice(0, MORE_AFTER).map(navLink)}
      <Popover open={moreOpen} onOpenChange={setMoreOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={linkClass({ isActive: !!activeMore })}
            style={navStyle({ isActive: !!activeMore })}
            aria-label={activeMore ? `${activeMore.label} (more screens)` : 'More screens'}
          >
            <span className="flex items-center gap-1.5">
              {MoreIcon && <MoreIcon className="h-3.5 w-3.5" />}
              {activeMore?.label ?? 'More'}
              <ChevronDown className="h-3.5 w-3.5" />
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="p-1 w-44">
          {MORE_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={() => setMoreOpen(false)}
              className={({ isActive }) => `flex items-center gap-2 px-2 py-1.5 rounded text-sm ${isActive ? 'bg-accent font-medium' : 'hover:bg-accent'}`}
            >
              <Icon className="h-3.5 w-3.5" />{label}
            </NavLink>
          ))}
        </PopoverContent>
      </Popover>
      {NAV_ITEMS.slice(MORE_AFTER).map(navLink)}
      {/* Global search — top right */}
      <div className="ml-auto relative flex items-center">
        <Input
          id="navbar-search"
          placeholder="Search…  ( / )"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => {
            // On pages where the box already live-filters the view, leave Enter alone so
            // the user's filter isn't lost. On every other page it's otherwise inert, so
            // Enter jumps to the full-text Search page with the current query.
            const filterRoutes = new Set(['/', '/reporting', '/archive', '/weekly', '/monthly'])
            if (e.key === 'Enter' && query.trim() && !filterRoutes.has(location.pathname)) {
              navigate(`/search?q=${encodeURIComponent(query.trim())}`)
            }
          }}
          className="h-8 w-56 text-sm pr-7"
        />
        {query && (
          <button
            onClick={() => setQuery('')}
            className="absolute right-2 text-muted-foreground hover:text-foreground"
            aria-label="Clear search"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <button
        onClick={() => pinnedUrl ? unpin() : pin(location.pathname + location.search)}
        className={`ml-2 transition-colors ${pinnedUrl ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}
        title={pinnedUrl ? 'Close pinned pane' : 'Pin this view beside the main area (split screen)'}
        aria-label="Toggle pinned pane"
      >
        <PanelRight className="h-4 w-4" />
      </button>
      <button onClick={onToggleDark} className="ml-2 text-muted-foreground hover:text-foreground" aria-label="Toggle dark mode">
        {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>
    </nav>
  )
}

function AppInner() {
  const navigate = useNavigate()
  const { pinnedUrl } = usePinnedView()
  // Only split on a wide enough viewport — the app is desktop-first and a docked
  // pane on a narrow window would be unusable. The pin persists; the pane returns
  // when the window is widened again.
  const [wideEnough, setWideEnough] = useState(() => window.matchMedia('(min-width: 1024px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const onChange = () => setWideEnough(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  const showSplit = !!pinnedUrl && wideEnough

  // Docked-pane split is inlined here (rather than the SplitPane component) so the left
  // side — <AppRoutes/> — stays mounted at a stable position whether or not the pane is
  // open. Swapping between a bare <AppRoutes/> and one nested in a wrapper would remount
  // it and discard unsaved in-progress edits (e.g. a half-typed work-log entry) when the
  // pane is closed. The wrapper is `display:contents` when not split so pages render
  // exactly as before.
  const SPLIT_KEY = 'myworker:pinned-split-pct'
  const [leftPct, setLeftPct] = useState(() => {
    const saved = Number(localStorage.getItem(SPLIT_KEY))
    return Number.isFinite(saved) && saved >= SPLIT_MIN_PCT && saved <= SPLIT_MAX_PCT ? saved : 50
  })
  const mainRef = useRef<HTMLElement>(null)
  const dragging = useRef(false)
  const onDividerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    dragging.current = true
  }
  const onDividerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current || !mainRef.current) return
    const { left, width } = mainRef.current.getBoundingClientRect()
    const pct = Math.min(SPLIT_MAX_PCT, Math.max(SPLIT_MIN_PCT, ((e.clientX - left) / width) * 100))
    setLeftPct(pct)
    localStorage.setItem(SPLIT_KEY, String(Math.round(pct)))
  }
  const onDividerUp = () => { dragging.current = false }

  const [quickTaskOpen, setQuickTaskOpen] = useState(false)
  const [quickTaskAreaId, setQuickTaskAreaId] = useState<number | null>(null)
  const [quickProjectOpen, setQuickProjectOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains('dark'))
  const toggleDark = () => setThemeMode(isDark ? 'light' : 'dark')
  // Settings → General and the system setting change the theme too
  useEffect(() => {
    const sync = () => setIsDark(document.documentElement.classList.contains('dark'))
    window.addEventListener(THEME_EVENT, sync)
    const unfollow = followSystemTheme()
    return () => { window.removeEventListener(THEME_EVENT, sync); unfollow() }
  }, [])

  // If initDb ran corruption recovery, tell the user what happened.
  // Persistent toast (no auto-dismiss) so it can't be missed.
  useEffect(() => {
    const notice = consumeRecoveryNotice()
    if (!notice) return
    const show = notice.level === 'warning' ? toast.warning : toast.error
    show(notice.message, { duration: Infinity, closeButton: true })
  }, [])

  // Another device rewrote the folder data file while this tab was open. Saving to
  // the folder has stopped (changes are still kept in this browser); reloading
  // shows the chooser for which copy to keep.
  useEffect(() => {
    const handler = () => toast.warning(
      'Your data file was changed on another device, so this browser stopped saving to the folder ' +
      '(your changes are kept here). Reload to choose which copy to keep.',
      { duration: Infinity, closeButton: true, action: { label: 'Reload', onClick: () => window.location.reload() } },
    )
    window.addEventListener(FOLDER_CONFLICT_EVENT, handler)
    return () => window.removeEventListener(FOLDER_CONFLICT_EVENT, handler)
  }, [])

  // Saving to the storage folder failed (permission lapsed, file locked, folder
  // gone…). Data is still safe in this browser, but the folder copy is the backup
  // and what other devices read, so say so — and clear the warning once it works again.
  useEffect(() => {
    const TOAST_ID = 'folder-save-failed'
    const handler = () => {
      const { error } = getFolderSaveStatus()
      if (!error) { toast.dismiss(TOAST_ID); return }
      toast.error(
        `Couldn't save to your storage folder (${error}). Your changes are safe in this browser, ` +
        'but the folder copy is out of date. Check the folder in Settings → Data.',
        { id: TOAST_ID, duration: Infinity, closeButton: true, action: { label: 'Retry', onClick: () => { persistToUserFolder() } } },
      )
    }
    window.addEventListener(FOLDER_SAVE_EVENT, handler)
    return () => window.removeEventListener(FOLDER_SAVE_EVENT, handler)
  }, [])

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      // Cmd+K / Ctrl+K → open Command Palette
      if (e.key === 'k' && (e.metaKey || e.ctrlKey) && !e.shiftKey) {
        e.preventDefault()
        setPaletteOpen(p => !p)
        return
      }
      // Cmd+Shift+T / Ctrl+Shift+T → open Quick Add inbox task modal
      if (e.key === 'T' && e.shiftKey && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setQuickTaskAreaId(null)
        setQuickTaskOpen(true)
        return
      }
      // Esc → navigate home, but never while a dialog is open, and never straight out
      // of a field being typed in: the first Esc only leaves the field (so text isn't
      // lost by a stray keypress), a second Esc with nothing focused goes home.
      if (e.key === 'Escape') {
        if (document.querySelector('[role="dialog"]')) return
        const el = document.activeElement as HTMLElement | null
        if (el && (el.matches('input, textarea, select') || el.isContentEditable)) {
          el.blur()
          return
        }
        navigate('/')
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [navigate])

  return (
    <SearchProvider>
    <div className="min-h-screen bg-background flex flex-col">
      <NavBar isDark={isDark} onToggleDark={toggleDark} />

      <main
        ref={mainRef}
        className={showSplit ? 'overflow-hidden flex h-[calc(100vh-57px)]' : 'flex-1 overflow-hidden'}
      >
        {/* Left / main content — ALWAYS rendered at this position so it never remounts
            when the pane opens/closes. `contents` makes the wrapper layout-transparent
            when not split, so pages behave exactly as without the pane. */}
        <div
          className={showSplit ? 'flex flex-col overflow-hidden min-w-0 min-h-0' : 'contents'}
          style={showSplit ? { width: `${leftPct}%` } : undefined}
        >
          <AppRoutes />
        </div>
        {showSplit && (
          <>
            <div
              className="w-1 shrink-0 cursor-col-resize bg-border hover:bg-primary/40 transition-colors"
              onPointerDown={onDividerDown}
              onPointerMove={onDividerMove}
              onPointerUp={onDividerUp}
            />
            <div className="flex-1 flex flex-col overflow-hidden min-h-0">
              <PinnedPane />
            </div>
          </>
        )}
      </main>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNewTask={() => { setQuickTaskAreaId(null); setQuickTaskOpen(true) }}
        onNewProject={() => setQuickProjectOpen(true)}
      />
      <ProjectModal
        open={quickProjectOpen}
        onClose={() => setQuickProjectOpen(false)}
        onSaved={(id) => { setQuickProjectOpen(false); if (id > 0) navigate(`/projects/${id}`) }}
      />
      <TaskModal
        open={quickTaskOpen}
        projectId={null}
        initialProductAreaId={quickTaskAreaId}
        onClose={() => setQuickTaskOpen(false)}
        onSaved={() => {
          setQuickTaskOpen(false)
          window.dispatchEvent(new Event('myworker:task-saved'))
        }}
      />
      <DataDropDialog />
      <Toaster richColors position="bottom-right" />
    </div>
    </SearchProvider>
  )
}

export default function App() {
  return (
    <DbProvider>
      <BrowserRouter>
        <PinnedViewProvider>
          <AppInner />
        </PinnedViewProvider>
      </BrowserRouter>
    </DbProvider>
  )
}
