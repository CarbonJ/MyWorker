import { useState, useMemo, useRef, useLayoutEffect, useEffect } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Clock, Bookmark, X as XIcon, ClipboardCheck, BellOff } from 'lucide-react'
import { toast } from 'sonner'
import { useSearch } from '@/contexts/SearchContext'
import { getAllProjects, markProjectReviewed, restoreProjectReviewed, setProjectSnooze, updateProject } from '@/db/projects'
import { getDropdownOptions } from '@/db/dropdownOptions'
import { getAllTasks, updateTask } from '@/db/tasks'
import { getAllWorkLogEntries } from '@/db/workLog'
import { getAllMetrics } from '@/db/metrics'
import { getSavedViewsForPage, upsertSavedView, deleteSavedView } from '@/db/savedViews'
import type { Project, DropdownOption, RagStatus, Task, WorkLogEntry, ProjectMetric } from '@/types'
import { ReportingExportModal } from '@/components/ReportingExportModal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { MultiSelectFilter } from '@/components/ui/MultiSelectFilter'
import { RAG_ORDER, RAG_OPTIONS, pillClass, pillClassActive, dotClass, dotOnPillClass, PILL_DIMMED_CLASS } from '@/lib/colors'
import { loadGuiSettings, buttonStyle } from '@/lib/guiSettings'
import { useDataLoader } from '@/hooks/useDataLoader'
import { cn, fmtDate, isOverdue, localToday, utcNowTimestamp } from '@/lib/utils'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { AttentionList } from '@/components/dashboard/AttentionList'
import { AreaCoverage, type AreaKey } from '@/components/dashboard/AreaCoverage'
import { ReviewSession } from '@/components/dashboard/ReviewSession'
import { WaitingList } from '@/components/dashboard/WaitingList'
import { TaskModal } from '@/components/TaskModal'
import { isWaiting } from '@/lib/waiting'
import { tagKey, tagLabel, uniqueTags } from '@/lib/tags'
import { RagPicker, StatusCommentEdit } from '@/components/dashboard/InlineEdits'
import {
  buildReviewRows, byAttention, indexActivity, loadReviewCycleDays, loadQuietDays, quietDays, lastActivity, activityLabel,
  REVIEW_CYCLE_KEY, REVIEW_CYCLE_OPTIONS, QUIET_DAYS_KEY, QUIET_DAYS_OPTIONS, snoozeLabel, rowSnoozeLabel, bySnoozeEnd, type ProjectReviewRow,
} from '@/lib/projectReview'

type DashboardTab = 'attention' | 'all'
const TAB_KEY = 'myworker:dashboard-tab'
const CYCLE_LABEL: Record<number, string> = { 7: 'Weekly', 14: 'Every 2 weeks', 30: 'Monthly' }

type SortKey = 'staleness' | 'ragStatus' | 'workItem' | 'productArea' | 'priority' | 'latestStatus' | 'projectStatus' | 'openTasks'
type SortEntry = { key: SortKey; dir: 'asc' | 'desc' }

interface SavedView {
  name: string
  ragFilters: RagStatus[]
  areaFilters: string[]
  priorityFilters: string[]
  statusFilters: string[]
  tagFilters: string[]
  sorts: SortEntry[]
}


interface PageData {
  projects: Project[]
  priorities: DropdownOption[]
  productAreas: DropdownOption[]
  projectStatuses: DropdownOption[]
  allTasks: Task[]
  allWorkLog: WorkLogEntry[]
  allMetrics: ProjectMetric[]
}

function ExpandableText({ children, textKey }: { children: ReactNode; textKey: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [isClamped, setIsClamped] = useState(false)
  const [expanded, setExpanded] = useState(false)

  useLayoutEffect(() => {
    if (expanded) return
    const el = ref.current
    if (!el) return
    setIsClamped(el.scrollHeight > el.clientHeight)
  }, [textKey, expanded])

  return (
    <div>
      <div ref={ref} className={!expanded ? 'line-clamp-3' : undefined}>
        {children}
      </div>
      {(isClamped || expanded) && (
        <button
          className="text-[10px] text-muted-foreground/60 hover:text-foreground transition-colors leading-none mt-0.5 flex items-center gap-0.5"
          onClick={e => { e.stopPropagation(); setExpanded(v => !v) }}
        >
          {expanded ? '↑' : '… ↓'}
        </button>
      )}
    </div>
  )
}

/** Green until the project counts as quiet, amber until twice that, then red. */
function stalenessColor(days: number, quietAfter: number): string {
  if (days < quietAfter)     return 'text-green-600 dark:text-green-400'
  if (days < quietAfter * 2) return 'text-amber-600 dark:text-amber-500'
  return 'text-red-600 dark:text-red-400'
}

function StatCard({ label, value, valueClass = 'text-foreground', active, onClick }: {
  label: string; value: number; valueClass?: string; active?: boolean; onClick?: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-col items-center justify-center rounded-lg px-4 py-2 min-w-[72px] transition-colors select-none
        ${onClick ? 'cursor-pointer hover:ring-2 hover:ring-primary/40' : 'cursor-default'}
        ${active ? 'bg-primary/15 ring-2 ring-primary/50' : 'bg-accent/40'}`}
    >
      <span className={`text-xl font-bold tabular-nums ${valueClass}`}>{value}</span>
      <span className="text-[10px] text-muted-foreground uppercase tracking-wide mt-0.5 text-center">{label}</span>
    </button>
  )
}

export default function ReportingView() {
  const navigate = useNavigate()
  const { query } = useSearch()
  const [sorts, setSorts] = useState<SortEntry[]>(() => {
    try { return JSON.parse(localStorage.getItem('myworker:reporting-sorts') ?? 'null') ?? [{ key: 'ragStatus', dir: 'asc' }] }
    catch { return [{ key: 'ragStatus', dir: 'asc' }] }
  })

  // Filters (empty array = All)
  const [ragFilters,      setRagFilters]      = useState<RagStatus[]>([])
  const [areaFilters,     setAreaFilters]     = useState<string[]>([])
  const [priorityFilters, setPriorityFilters] = useState<string[]>([])
  const [statusFilters,   setStatusFilters]   = useState<string[]>([])
  const [tagFilters,      setTagFilters]      = useState<string[]>([])
  const [filterInsights,  setFilterInsights]  = useState(false)

  // Quick filter from stat cards (exclusive — only one at a time)
  type QuickFilter = 'red' | 'amber' | 'green' | 'stale' | 'overdue_tasks' | 'no_due_date'
  const [activeQuickFilter, setActiveQuickFilter] = useState<QuickFilter | null>(null)

  const toggleQuickFilter = (f: QuickFilter) =>
    setActiveQuickFilter(prev => prev === f ? null : f)

  // Saved views
  const [savedViews,   setSavedViews]   = useState<SavedView[]>([])
  const [saveViewName, setSaveViewName] = useState('')
  const [saveViewOpen, setSaveViewOpen] = useState(false)

  // Export modal
  const [exportOpen, setExportOpen] = useState(false)

  // Metrics panel
  const [metricsOpen, setMetricsOpen] = useState(
    () => localStorage.getItem('myworker:reportingMetricsOpen') !== 'false'
  )
  const [exportFormat, setExportFormat] = useState<'brief' | 'detailed'>('detailed')

  const toggleMetrics = () => {
    setMetricsOpen(v => {
      const next = !v
      localStorage.setItem('myworker:reportingMetricsOpen', String(next))
      return next
    })
  }

  const { buttonColor, buttonOpacity } = loadGuiSettings()
  const btnStyle = buttonStyle(buttonColor, buttonOpacity)

  // Needs attention (default) or the full table
  const [tab, setTab] = useState<DashboardTab>(() => {
    try { return localStorage.getItem(TAB_KEY) === 'all' ? 'all' : 'attention' } catch { return 'attention' }
  })
  const switchTab = (t: DashboardTab) => {
    setTab(t)
    try { localStorage.setItem(TAB_KEY, t) } catch { /* display only */ }
  }
  const [cycleDays, setCycleDays] = useState(loadReviewCycleDays)
  // Fixed while the page is open, so ages don't shift between renders
  const [now] = useState(Date.now)
  const changeCycle = (days: number) => {
    setCycleDays(days)
    try { localStorage.setItem(REVIEW_CYCLE_KEY, String(days)) } catch { /* display only */ }
  }
  // Days without activity before a project counts as quiet
  const [quietAfter, setQuietAfter] = useState(loadQuietDays)
  const changeQuietAfter = (days: number) => {
    setQuietAfter(days)
    try { localStorage.setItem(QUIET_DAYS_KEY, String(days)) } catch { /* display only */ }
  }
  // The open review: its queue is fixed at the start; the key starts each one fresh
  const [review, setReview] = useState<{ key: number; queue: number[]; scopeLabel: string } | null>(null)
  const [editingTask, setEditingTask] = useState<Task | null>(null)

  const { data, reload: load, patchData } = useDataLoader<PageData>(
    async () => {
      const [projects, priorities, productAreas, projectStatuses, allTasks, allWorkLog, allMetrics] = await Promise.all([
        getAllProjects(),
        getDropdownOptions('priority'),
        getDropdownOptions('product_area'),
        getDropdownOptions('project_status'),
        getAllTasks(),
        getAllWorkLogEntries(),
        getAllMetrics(),
      ])
      return { projects, priorities, productAreas, projectStatuses, allTasks, allWorkLog, allMetrics }
    },
    'Failed to load projects',
  )

  const projects        = data?.projects        ?? []
  const priorities      = data?.priorities      ?? []
  const productAreas    = data?.productAreas    ?? []
  const projectStatuses = data?.projectStatuses ?? []
  const allTasks        = data?.allTasks        ?? []
  const allWorkLog      = data?.allWorkLog      ?? []
  const allMetrics      = data?.allMetrics      ?? []

  const labelFor = (opts: DropdownOption[], id: number | null) =>
    opts.find(o => o.id === id)?.label ?? '—'

  const handleSort = (key: SortKey) => {
    setSorts(prev => {
      const next = (() => {
        const existing = prev.find(s => s.key === key)
        if (!existing) return [...prev, { key, dir: 'asc' as const }]
        if (existing.dir === 'asc') return prev.map(s => s.key === key ? { ...s, dir: 'desc' as const } : s)
        return prev.filter(s => s.key !== key)
      })()
      localStorage.setItem('myworker:reporting-sorts', JSON.stringify(next))
      return next
    })
  }

  // ── Derived lookups ──────────────────────────────────────────────────────────

  /** Latest work log entry per project (allWorkLog is already DESC by createdAt) */
  const latestLogByProject = useMemo(() => {
    const map = new Map<number, WorkLogEntry>()
    for (const entry of allWorkLog) {
      if (!map.has(entry.projectId)) map.set(entry.projectId, entry)
    }
    return map
  }, [allWorkLog])

  /** Open/in-progress task counts per project */
  const taskCountsByProject = useMemo(() => {
    const map = new Map<number, { open: number; inProgress: number }>()
    for (const t of allTasks) {
      if (t.projectId === null || t.status === 'done') continue
      const cur = map.get(t.projectId) ?? { open: 0, inProgress: 0 }
      if (t.status === 'open') cur.open++
      else if (t.status === 'in_progress') cur.inProgress++
      map.set(t.projectId, cur)
    }
    return map
  }, [allTasks])

  // ── Staleness map (independent of project filtering) ─────────────────────────

  // Work log, status updates and task changes all count as activity (lib/projectReview.ts)
  const activity = useMemo(() => indexActivity(allTasks, allWorkLog), [allTasks, allWorkLog])

  // Days since each project's last activity (since it was created, when there has been none)
  const stalenessMap = useMemo(
    () => new Map(projects.map(p => [p.id, quietDays(p, activity, now)])),
    [projects, activity, now],
  )

  /** IDs of active (non-archived) projects — used to exclude tasks from archived projects */
  const activeProjectIds = useMemo(() => new Set(projects.map(p => p.id)), [projects])

  /** Projects that have at least one overdue non-done task — used by quick filter */
  const overdueTaskProjectIds = useMemo(() => {
    const ids = new Set<number>()
    for (const t of allTasks) {
      if (t.status !== 'done' && isOverdue(t.dueDate) && t.projectId !== null && activeProjectIds.has(t.projectId))
        ids.add(t.projectId)
    }
    return ids
  }, [allTasks, activeProjectIds])

  // ── Review: why each project needs attention, and whether it's due for review ──

  // The project status marked On hold in Settings: projects with it count as snoozed
  const holdStatus = projectStatuses.find(s => s.isHold)
  const reviewRows = useMemo(
    () => buildReviewRows(projects, activity, cycleDays, localToday(), now, holdStatus?.id ?? null, quietAfter),
    [projects, activity, cycleDays, now, holdStatus, quietAfter],
  )
  const reviewRowById = useMemo(() => new Map(reviewRows.map(r => [r.project.id, r])), [reviewRows])
  // Snoozed projects don't count toward the cycle either way
  const reviewableCount = reviewRows.filter(r => !r.snoozed).length
  const reviewedCount = reviewRows.filter(r => !r.snoozed && !r.reviewDue).length

  // ── Filtered + sorted list ───────────────────────────────────────────────────

  const sorted = useMemo(() => {
    let list = [...projects]

    if (ragFilters.length > 0)      list = list.filter(p => ragFilters.includes(p.ragStatus))
    if (areaFilters.length > 0)     list = list.filter(p => areaFilters.includes(String(p.productAreaId ?? '')))
    if (priorityFilters.length > 0) list = list.filter(p => priorityFilters.includes(String(p.priorityId ?? '')))
    if (statusFilters.length > 0)   list = list.filter(p => statusFilters.includes(String(p.statusId ?? '')))
    if (tagFilters.length > 0) {
      const tasksByProject = new Map<number, Task[]>()
      for (const t of allTasks) {
        if (t.projectId === null) continue
        const arr = tasksByProject.get(t.projectId) ?? []
        arr.push(t)
        tasksByProject.set(t.projectId, arr)
      }
      list = list.filter(p => {
        const tasks = tasksByProject.get(p.id) ?? []
        return tagFilters.some(tf =>
          p.tags.some(t => tagKey(t) === tagKey(tf)) ||
          tasks.some(task => task.tags.some(t => tagKey(t) === tagKey(tf)))
        )
      })
    }

    if (activeQuickFilter !== null) {
      switch (activeQuickFilter) {
        case 'red':           list = list.filter(p => p.ragStatus === 'Red'); break
        case 'amber':         list = list.filter(p => p.ragStatus === 'Amber'); break
        case 'green':         list = list.filter(p => p.ragStatus === 'Green'); break
        case 'stale':         list = list.filter(p => (stalenessMap.get(p.id) ?? Infinity) >= quietAfter); break
        case 'overdue_tasks': list = list.filter(p => overdueTaskProjectIds.has(p.id)); break
        case 'no_due_date':   list = list.filter(p => !p.dueDate); break
      }
    }

    if (query.trim()) {
      const q = query.trim().toLowerCase()
      list = list.filter(p =>
        p.workItem.toLowerCase().includes(q) ||
        p.latestStatus.toLowerCase().includes(q)
      )
    }

    return list.sort((a, b) => {
      for (const { key, dir } of sorts) {
        let av: string | number = ''
        let bv: string | number = ''
        switch (key) {
          case 'staleness':     av = stalenessMap.get(a.id) ?? Infinity; bv = stalenessMap.get(b.id) ?? Infinity; break
          case 'ragStatus':     av = RAG_ORDER[a.ragStatus]; bv = RAG_ORDER[b.ragStatus]; break
          case 'workItem':      av = a.workItem.toLowerCase(); bv = b.workItem.toLowerCase(); break
          case 'productArea':   av = labelFor(productAreas, a.productAreaId).toLowerCase(); bv = labelFor(productAreas, b.productAreaId).toLowerCase(); break
          case 'priority':      av = labelFor(priorities, a.priorityId).toLowerCase(); bv = labelFor(priorities, b.priorityId).toLowerCase(); break
          case 'latestStatus':  av = a.latestStatus.toLowerCase(); bv = b.latestStatus.toLowerCase(); break
          case 'projectStatus': av = labelFor(projectStatuses, a.statusId).toLowerCase(); bv = labelFor(projectStatuses, b.statusId).toLowerCase(); break
          case 'openTasks': {
            const ac = taskCountsByProject.get(a.id); av = ac ? ac.open + ac.inProgress : 0
            const bc = taskCountsByProject.get(b.id); bv = bc ? bc.open + bc.inProgress : 0
            break
          }
        }
        if (av < bv) return dir === 'asc' ? -1 : 1
        if (av > bv) return dir === 'asc' ? 1 : -1
      }
      return 0
    })
  }, [projects, sorts, ragFilters, areaFilters, priorityFilters, statusFilters, tagFilters, activeQuickFilter, query, priorities, productAreas, projectStatuses, taskCountsByProject, stalenessMap, overdueTaskProjectIds, allTasks, quietAfter])

  // Needs attention follows the same filters and search as the table
  const filteredRows = useMemo(
    () => sorted.map(p => reviewRowById.get(p.id)).filter((r): r is ProjectReviewRow => !!r),
    [sorted, reviewRowById],
  )
  const attentionRows = useMemo(() => filteredRows.filter(r => !r.snoozed && r.reasons.length > 0).sort(byAttention), [filteredRows])
  const snoozedRows = useMemo(
    () => filteredRows.filter(r => r.snoozed).sort(bySnoozeEnd),
    [filteredRows],
  )
  const dueInView = filteredRows.filter(r => r.reviewDue).length

  const startReview = (rows: ProjectReviewRow[], scopeLabel: string) =>
    setReview({ key: Date.now(), queue: rows.filter(r => r.reviewDue).sort(byAttention).map(r => r.project.id), scopeLabel })

  const reviewArea = (key: AreaKey) => startReview(
    reviewRows.filter(r => String(r.project.productAreaId ?? '') === key),
    productAreas.find(a => String(a.id) === key)?.label ?? 'No area',
  )

  /** Status comment / RAG edited in place: show it at once, then save. */
  const updateInline = (p: Project, patch: { latestStatus?: string; ragStatus?: RagStatus; statusId?: number | null }) => {
    // A status update also stamps the project reviewed and updated (as updateProject does in the database)
    const changed = (Object.keys(patch) as (keyof typeof patch)[]).some(k => patch[k] !== undefined && patch[k] !== p[k])
    const stamp = changed ? { statusUpdatedAt: utcNowTimestamp(), reviewedAt: utcNowTimestamp() } : {}
    patchData(d => ({ ...d, projects: d.projects.map(x => x.id === p.id ? { ...x, ...patch, ...stamp } : x) }))
    updateProject({ id: p.id, ...patch })
      .then(() => {
        // A new status (waking an on-hold project) is worth confirming, with Undo
        if (patch.statusId === undefined) return
        const label = projectStatuses.find(s => s.id === patch.statusId)?.label ?? 'none'
        toast.success(`${p.workItem}: status now "${label}"`, {
          action: { label: 'Undo', onClick: () => updateInline({ ...p, ...patch }, { statusId: p.statusId }) },
        })
      })
      .catch(err => {
        toast.error(`Could not save: ${err instanceof Error ? err.message : String(err)}`)
        load()
      })
  }

  const markReviewed = (p: Project) => {
    const previous = p.reviewedAt
    markProjectReviewed(p.id)
      .then(() => {
        load()
        toast.success(`Reviewed: ${p.workItem}`, {
          action: { label: 'Undo', onClick: () => { restoreProjectReviewed(p.id, previous).then(load).catch(console.error) } },
        })
      })
      .catch(err => toast.error(`Could not mark it reviewed: ${err instanceof Error ? err.message : String(err)}`))
  }

  const filtersActive = ragFilters.length > 0 || areaFilters.length > 0 || priorityFilters.length > 0 || statusFilters.length > 0 || tagFilters.length > 0 || activeQuickFilter !== null

  // Waiting on others: tasks of the projects shown, plus project-less ones when nothing is filtered
  const waitingTasks = useMemo(() => {
    const shown = new Set(sorted.map(p => p.id))
    const unfiltered = !filtersActive && !query.trim()
    return allTasks.filter(t => isWaiting(t) && (t.projectId !== null ? shown.has(t.projectId) : unfiltered))
  }, [allTasks, sorted, filtersActive, query])

  const whereLabel = (t: Task) => t.projectId !== null
    ? projects.find(p => p.id === t.projectId)?.workItem ?? ''
    : productAreas.find(a => a.id === t.productAreaId)?.label ?? 'Inbox'

  const updateWaiting = (t: Task, patch: { waitingOn?: string; followUpDate?: string | null }, done: string) => {
    const before = { waitingOn: t.waitingOn, followUpDate: t.followUpDate }
    updateTask({ id: t.id, ...patch })
      .then(() => {
        window.dispatchEvent(new Event('myworker:task-saved'))
        load()
        toast.success(`${done}: ${t.title}`, {
          action: { label: 'Undo', onClick: () => { updateTask({ id: t.id, ...before }).then(load).catch(console.error) } },
        })
      })
      .catch(err => toast.error(`Could not update the task: ${err instanceof Error ? err.message : String(err)}`))
  }

  /** Snooze until a date (or on hold), or wake with null; Undo puts back what it was. */
  const snooze = (p: Project, until: string | null) => {
    const previous = p.snoozedUntil
    const apply = (value: string | null) =>
      patchData(d => ({ ...d, projects: d.projects.map(x => x.id === p.id ? { ...x, snoozedUntil: value } : x) }))
    apply(until)
    setProjectSnooze(p.id, until)
      .then(() => toast.success(until ? `${snoozeLabel(until)}: ${p.workItem}` : `Woken: ${p.workItem}`, {
        action: { label: 'Undo', onClick: () => { apply(previous); setProjectSnooze(p.id, previous).catch(() => load()) } },
      }))
      .catch(err => {
        toast.error(`Could not snooze: ${err instanceof Error ? err.message : String(err)}`)
        load()
      })
  }

  // ── Metrics (single pass) ────────────────────────────────────────────────────

  const metrics = useMemo(() => {
    // Recomputed whenever the projects or filters change; a day boundary passing
    // with nothing else changing only shifts the day counts until the next reload.
    // eslint-disable-next-line react-hooks/purity
    const today = Date.now()

    // When filterInsights is on, scope all metrics to the filtered project set
    const ps = filterInsights ? sorted : projects
    const projectIds = filterInsights ? new Set(ps.map(p => p.id)) : null
    const scopedTasks   = projectIds ? allTasks.filter(t => t.projectId !== null && projectIds.has(t.projectId!)) : allTasks
    const scopedWorkLog = projectIds ? allWorkLog.filter(e => projectIds.has(e.projectId)) : allWorkLog

    // RAG counts
    const ragCounts = { Red: 0, Amber: 0, Green: 0 }
    for (const p of ps) ragCounts[p.ragStatus]++

    // Quiet: no activity for the chosen number of days
    const staleCount = ps.filter(p => (stalenessMap.get(p.id) ?? 0) >= quietAfter).length

    // Overdue tasks
    const overdueTaskCount = scopedTasks.filter(t => t.status !== 'done' && t.projectId !== null && activeProjectIds.has(t.projectId) && isOverdue(t.dueDate)).length

    // Area bars
    const areaCounts = new Map<number, number>()
    for (const p of ps) {
      if (p.productAreaId !== null)
        areaCounts.set(p.productAreaId, (areaCounts.get(p.productAreaId) ?? 0) + 1)
    }
    const noAreaCount = ps.filter(p => p.productAreaId === null).length
    const maxAreaCount = Math.max(...[...areaCounts.values(), noAreaCount].filter(Boolean), 1)
    const areaBarData = [
      ...productAreas
        .map(a => ({ label: a.label, count: areaCounts.get(a.id) ?? 0, pct: (areaCounts.get(a.id) ?? 0) / maxAreaCount * 100 }))
        .filter(d => d.count > 0),
      ...(noAreaCount > 0 ? [{ label: 'No Area', count: noAreaCount, pct: noAreaCount / maxAreaCount * 100 }] : []),
    ]

    // 1. Red × Overdue compound risk
    const overdueTaskProjectIds = new Set<number>()
    for (const t of scopedTasks) {
      if (t.status !== 'done' && isOverdue(t.dueDate) && t.projectId !== null)
        overdueTaskProjectIds.add(t.projectId)
    }
    const redOverdueProjects = ps.filter(p => p.ragStatus === 'Red' && overdueTaskProjectIds.has(p.id))

    // 3. Priority distribution bar
    const priorityCounts = new Map<number, number>()
    for (const p of ps) {
      if (p.priorityId !== null)
        priorityCounts.set(p.priorityId, (priorityCounts.get(p.priorityId) ?? 0) + 1)
    }
    const noPriorityCount = ps.filter(p => p.priorityId === null).length
    const maxPriorityCount = Math.max(...[...priorityCounts.values(), noPriorityCount].filter(Boolean), 1)
    const priorityBarData = [
      ...priorities
        .map(pr => ({ label: pr.label, count: priorityCounts.get(pr.id) ?? 0, pct: (priorityCounts.get(pr.id) ?? 0) / maxPriorityCount * 100 }))
        .filter(d => d.count > 0),
      ...(noPriorityCount > 0 ? [{ label: 'No Priority', count: noPriorityCount, pct: noPriorityCount / maxPriorityCount * 100 }] : []),
    ]

    // 4. Most active projects (last 14d)
    const fourteenDaysAgo = today - 14 * 86_400_000
    const activityCounts = new Map<number, number>()
    for (const entry of scopedWorkLog) {
      if (new Date(entry.createdAt).getTime() > fourteenDaysAgo)
        activityCounts.set(entry.projectId, (activityCounts.get(entry.projectId) ?? 0) + 1)
    }
    const mostActiveProjects = [...activityCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, count]) => ({ project: ps.find(p => p.id === id)!, count }))
      .filter(x => x.project)

    // 5. RAG health by area
    const ragByAreaMap = new Map<number, { Red: number; Amber: number; Green: number }>()
    for (const p of ps) {
      if (p.productAreaId === null) continue
      const cur = ragByAreaMap.get(p.productAreaId) ?? { Red: 0, Amber: 0, Green: 0 }
      cur[p.ragStatus]++
      ragByAreaMap.set(p.productAreaId, cur)
    }
    const ragByAreaData = productAreas
      .filter(a => ragByAreaMap.has(a.id))
      .map(a => {
        const counts = ragByAreaMap.get(a.id)!
        const total = counts.Red + counts.Amber + counts.Green
        return { label: a.label, ...counts, total }
      })

    // 8. Projects with no open tasks
    const projectsWithOpenTasks = new Set<number>()
    for (const t of scopedTasks) {
      if (t.projectId !== null && t.status !== 'done') projectsWithOpenTasks.add(t.projectId)
    }
    const noOpenTasksProjects = ps.filter(p => !projectsWithOpenTasks.has(p.id))

    // 9. Activity pulse (this week vs last week)
    const sevenDaysAgo = today - 7 * 86_400_000
    let activityThisWeek = 0
    let activityLastWeek = 0
    for (const entry of scopedWorkLog) {
      const t = new Date(entry.createdAt).getTime()
      if (t > sevenDaysAgo) activityThisWeek++
      else if (t > fourteenDaysAgo) activityLastWeek++
    }

    // 10. Projects with no due date
    const noDueDateCount = ps.filter(p => !p.dueDate).length

    return {
      ragCounts, staleCount, overdueTaskCount, areaBarData,
      redOverdueProjects, priorityBarData, mostActiveProjects,
      ragByAreaData, noOpenTasksProjects,
      activityPulse: { thisWeek: activityThisWeek, lastWeek: activityLastWeek },
      noDueDateCount,
    }
  }, [projects, sorted, filterInsights, allWorkLog, allTasks, productAreas, priorities, stalenessMap, activeProjectIds, quietAfter])

  // Load saved views from DB (migrate one-time from localStorage if present)
  useEffect(() => {
    const load = async () => {
      const lsRaw = localStorage.getItem('myworker:reporting-saved-views')
      if (lsRaw) {
        try {
          const lsViews: SavedView[] = JSON.parse(lsRaw) ?? []
          for (const v of lsViews) await upsertSavedView('reporting', v.name, JSON.stringify(v))
          // Only drop the old copy once every view has moved
          localStorage.removeItem('myworker:reporting-saved-views')
        } catch (err) {
          console.error('[MyWorker] Couldn\'t move saved views; will retry next time', err)
        }
      }
      const rows = await getSavedViewsForPage('reporting')
      setSavedViews(rows.map(r => JSON.parse(r.data) as SavedView))
    }
    load().catch(console.error)
  }, [])

  const saveCurrentView = async () => {
    const name = saveViewName.trim()
    if (!name) return
    const view: SavedView = { name, ragFilters, areaFilters, priorityFilters, statusFilters, tagFilters, sorts }
    await upsertSavedView('reporting', name, JSON.stringify(view))
    setSavedViews(prev => [...prev.filter(v => v.name !== name), view])
    setSaveViewName('')
    setSaveViewOpen(false)
    toast.success(`View "${name}" saved`)
  }

  const applyView = (view: SavedView) => {
    setRagFilters(view.ragFilters)
    setAreaFilters(view.areaFilters)
    setPriorityFilters(view.priorityFilters ?? [])
    setStatusFilters(view.statusFilters)
    setTagFilters(view.tagFilters)
    setSorts(() => {
      localStorage.setItem('myworker:reporting-sorts', JSON.stringify(view.sorts))
      return view.sorts
    })
  }

  const deleteView = async (name: string) => {
    await deleteSavedView('reporting', name)
    setSavedViews(prev => prev.filter(v => v.name !== name))
  }

  const sortIndicator = (col: SortKey) => {
    const idx = sorts.findIndex(s => s.key === col)
    if (idx === -1) return <span className="ml-1 opacity-30">↕</span>
    const { dir } = sorts[idx]
    return (
      <span className={`ml-1 ${dir === 'asc' ? 'text-blue-700 dark:text-blue-400' : 'text-green-700 dark:text-green-500'}`}>
        {sorts.length > 1 ? <sup className="text-[9px] mr-px">{idx + 1}</sup> : null}{dir === 'asc' ? '↑' : '↓'}
      </span>
    )
  }

  const thClass = 'relative px-3 py-1.5 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider cursor-pointer select-none hover:text-foreground whitespace-nowrap'

  // ── Column resizing ────────────────────────────────────────────────────────
  const COL_KEYS = ['staleness', 'ragStatus', 'workItem', 'productArea', 'priority', 'projectStatus', 'openTasks', 'latestStatus', 'latestUpdate'] as const
  type ColKey = typeof COL_KEYS[number]

  /** Minimum resize width per column — prevents content wrapping */
  const COL_MIN_WIDTHS: Record<ColKey, number> = {
    staleness: 50, ragStatus: 70, workItem: 100, productArea: 110,
    priority: 95, projectStatus: 80, openTasks: 100, latestStatus: 100, latestUpdate: 100,
  }

  /** Compute default widths that fill the available viewport width */
  const computeDefaultWidths = (): Record<ColKey, number> => {
    const fixedWidths = { staleness: 60, ragStatus: 86, productArea: 130, priority: 110, projectStatus: 110, openTasks: 110 }
    const fixedTotal = Object.values(fixedWidths).reduce((s, v) => s + v, 0)
    const available = Math.max(800, (window.innerWidth || 1200) - 48)
    const contentSpace = Math.max(500, available - fixedTotal)
    const workItem    = Math.round(contentSpace * 0.22)
    const latestStatus = Math.round(contentSpace * 0.35)
    const latestUpdate = contentSpace - workItem - latestStatus
    return { ...fixedWidths, workItem, latestStatus, latestUpdate }
  }

  const [colWidths, setColWidths] = useState<Record<ColKey, number>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('myworker:reporting-col-widths') ?? 'null')
      return saved ? { ...computeDefaultWidths(), ...saved } : computeDefaultWidths()
    } catch { return computeDefaultWidths() }
  })
  const colResizeDrag = useRef<{ col: ColKey; startX: number; startWidth: number } | null>(null)

  const startColResize = (e: React.MouseEvent, col: ColKey) => {
    e.preventDefault()
    e.stopPropagation()
    colResizeDrag.current = { col, startX: e.clientX, startWidth: colWidths[col] }
    const onMove = (ev: MouseEvent) => {
      if (!colResizeDrag.current) return
      const delta = ev.clientX - colResizeDrag.current.startX
      const newWidth = Math.max(COL_MIN_WIDTHS[colResizeDrag.current!.col], colResizeDrag.current.startWidth + delta)
      setColWidths(prev => {
        const next = { ...prev, [colResizeDrag.current!.col]: newWidth }
        localStorage.setItem('myworker:reporting-col-widths', JSON.stringify(next))
        return next
      })
    }
    const onUp = () => {
      colResizeDrag.current = null
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  // RAG bar widths (derived from metrics so they reflect filterInsights scoping)
  const total = (metrics.ragCounts.Red + metrics.ragCounts.Amber + metrics.ragCounts.Green) || 1
  const ragRedPct   = metrics.ragCounts.Red   / total * 100
  const ragAmberPct = metrics.ragCounts.Amber / total * 100
  const ragGreenPct = metrics.ragCounts.Green / total * 100

  return (
    <div className="flex flex-col h-[calc(100vh-57px)]">

      {/* ── Header ──────────────────────────────────────────────────────── */}
      <div className="flex items-center gap-3 px-6 py-3 border-b shrink-0 flex-wrap">
        <div className="mr-2">
          <h1 className="text-lg font-semibold leading-tight">Dashboard</h1>
          <p className="text-xs text-muted-foreground">
            {sorted.length} of {projects.length} projects · {reviewedCount}/{reviewableCount} reviewed
          </p>
        </div>

        {/* Needs attention / All projects */}
        <div className="inline-flex rounded-md border p-0.5 bg-muted/40">
          {([['attention', `Needs attention (${attentionRows.length})`], ['all', `All projects (${sorted.length})`]] as const).map(([t, label]) => (
            <button key={t} type="button" onClick={() => switchTab(t)}
              className={cn('h-7 px-2.5 rounded text-xs font-medium transition-colors',
                tab === t ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground')}>
              {label}
            </button>
          ))}
        </div>

        {/* Review: start one over what's shown, and the cycle it counts against */}
        <div className="flex items-center gap-1.5">
          <Button size="sm" className="h-8 text-xs" style={btnStyle} disabled={dueInView === 0}
            onClick={() => startReview(filteredRows, filtersActive || query.trim() ? 'Filtered projects' : 'All areas')}
            title={dueInView === 0 ? 'Everything shown is reviewed for this cycle' : 'Step through each project due for review'}>
            <ClipboardCheck className="h-3.5 w-3.5" />
            {dueInView === 0 ? 'All reviewed' : `Start review (${dueInView})`}
          </Button>
          <Select value={String(cycleDays)} onValueChange={v => changeCycle(Number(v))}>
            <SelectTrigger size="sm" className="h-8 text-xs w-[124px]" title="How often each project should be reviewed">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              {REVIEW_CYCLE_OPTIONS.map(d => <SelectItem key={d} value={String(d)}>{CYCLE_LABEL[d]}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={String(quietAfter)} onValueChange={v => changeQuietAfter(Number(v))}>
            <SelectTrigger size="sm" className="h-8 text-xs w-[124px]" title="Days without activity (work log, status update, task added or completed) before a project is flagged as quiet">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              {QUIET_DAYS_OPTIONS.map(d => <SelectItem key={d} value={String(d)}>Quiet after {d}d</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        {/* RAG filter */}
        <MultiSelectFilter
          options={RAG_OPTIONS.map(o => ({
            value: o.value,
            label: o.label,
            prefix: <span className={`w-2 h-2 rounded-full shrink-0 ${o.dotColor}`} />,
          }))}
          value={ragFilters}
          onChange={v => setRagFilters(v as RagStatus[])}
          placeholder="All RAG"
          width="w-32"
        />

        {/* Status filter */}
        <MultiSelectFilter
          options={projectStatuses.map(s => ({
            value: String(s.id),
            label: s.label,
            prefix: s.color ? <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass(s.color)}`} /> : undefined,
          }))}
          value={statusFilters}
          onChange={setStatusFilters}
          placeholder="All Statuses"
          width="w-40"
        />

        {/* Area filter — mirrors the pill row but adds a "No Area" option (value '' matches
            projects with a null product area, per the areaFilters predicate) so area-less
            projects can be isolated. "No Area" only appears when such a project exists. */}
        <MultiSelectFilter
          options={[
            ...productAreas.map(a => ({
              value: String(a.id),
              label: a.label,
              prefix: a.color ? <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass(a.color)}`} /> : undefined,
            })),
            ...(projects.some(p => p.productAreaId === null) ? [{ value: '', label: 'No Area' }] : []),
          ]}
          value={areaFilters}
          onChange={setAreaFilters}
          placeholder="All Areas"
          width="w-40"
        />

        {/* Tags filter — includes tags from both projects and tasks */}
        {(() => {
          const allTags = uniqueTags([...projects.flatMap(p => p.tags), ...allTasks.flatMap(t => t.tags)])
          return (
            <MultiSelectFilter
              options={allTags.map(t => ({ value: t, label: tagLabel(t) }))}
              value={tagFilters}
              onChange={setTagFilters}
              placeholder="All Tags"
              width="w-32"
              searchable
            />
          )
        })()}

        {/* Reset filters */}
        {filtersActive && (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => { setRagFilters([]); setAreaFilters([]); setPriorityFilters([]); setStatusFilters([]); setTagFilters([]); setActiveQuickFilter(null) }}
          >
            ✕ Reset filters
          </Button>
        )}

        {/* Save view */}
        <Popover open={saveViewOpen} onOpenChange={setSaveViewOpen}>
          <PopoverTrigger asChild>
            <button
              className="h-8 px-2 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground border rounded-md hover:bg-accent transition-colors"
              title="Save current filters and sort as a named view"
            >
              <Bookmark className="h-3.5 w-3.5" />
              Save view
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-56 p-3" align="start">
            <p className="text-xs font-medium mb-2">Name this view</p>
            <div className="flex gap-1.5">
              <Input
                value={saveViewName}
                onChange={e => setSaveViewName(e.target.value)}
                placeholder="e.g. Red + Platform"
                className="h-7 text-xs flex-1"
                onKeyDown={e => { if (e.key === 'Enter') saveCurrentView(); if (e.key === 'Escape') setSaveViewOpen(false) }}
                autoFocus
              />
              <Button size="sm" className="h-7 px-2 text-xs" onClick={saveCurrentView} disabled={!saveViewName.trim()}>
                Save
              </Button>
            </div>
          </PopoverContent>
        </Popover>

        <div className="ml-auto flex items-center gap-2">
          <button onClick={toggleMetrics} className="text-xs text-muted-foreground hover:text-foreground transition-colors">
            {metricsOpen ? '⌃ Hide insights' : '⌄ Show insights'}
          </button>
          <label className="flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 accent-primary cursor-pointer"
              checked={filterInsights}
              onChange={e => setFilterInsights(e.target.checked)}
            />
            <span className="text-xs text-muted-foreground">Filter insights</span>
          </label>
          <Button variant="outline" size="sm" className="h-8 text-xs" style={btnStyle} onClick={() => setExportOpen(true)}>
            Export…
          </Button>
          <button
            onClick={load}
            className="text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            ↻ Refresh
          </button>
        </div>
      </div>

      {/* ── Area + Priority pill filters ────────────────────────────────── */}
      {(productAreas.length > 0 || priorities.length > 0) && (
        <div className="flex items-center gap-4 px-6 py-2 border-b bg-background shrink-0 overflow-x-auto">

          {/* Area pills */}
          {productAreas.length > 0 && (
            <div className="flex items-center gap-1.5 flex-nowrap shrink-0">
              <span className="text-xs text-muted-foreground font-medium shrink-0">Area:</span>
              {[{ id: 'all', label: 'All Areas', color: '' }, ...productAreas.map(a => ({ id: String(a.id), label: a.label, color: a.color }))].map(opt => {
                const isAll = opt.id === 'all'
                const isActive = isAll ? areaFilters.length === 0 : areaFilters.includes(opt.id)
                const anyActive = areaFilters.length > 0
                const cls = isActive
                  ? (opt.color ? pillClassActive(opt.color) : 'bg-primary text-primary-foreground border-primary')
                  : anyActive && !isAll
                    ? PILL_DIMMED_CLASS
                    : (opt.color ? pillClass(opt.color) : 'border-input bg-background hover:bg-accent hover:text-accent-foreground')
                return (
                  <button
                    key={opt.id}
                    onClick={() => isAll ? setAreaFilters([]) : setAreaFilters(prev => prev.length === 1 && prev[0] === opt.id ? [] : [opt.id])}
                    className={`h-6 px-2.5 text-xs rounded-full border transition-colors whitespace-nowrap shrink-0 ${cls}`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          )}

          {/* Priority pills */}
          {priorities.length > 0 && (
            <div className="flex items-center gap-1.5 flex-nowrap shrink-0">
              <span className="text-xs text-muted-foreground font-medium shrink-0">Priority:</span>
              {[{ id: 'all', label: 'All', color: '' }, ...priorities.map(p => ({ id: String(p.id), label: p.label, color: p.color }))].map(opt => {
                const isAll = opt.id === 'all'
                const isActive = isAll ? priorityFilters.length === 0 : priorityFilters.includes(opt.id)
                const anyActive = priorityFilters.length > 0
                const cls = isActive
                  ? (opt.color ? pillClassActive(opt.color) : 'bg-primary text-primary-foreground border-primary')
                  : anyActive && !isAll
                    ? PILL_DIMMED_CLASS
                    : (opt.color ? pillClass(opt.color) : 'border-input bg-background hover:bg-accent hover:text-accent-foreground')
                return (
                  <button
                    key={opt.id}
                    onClick={() => isAll ? setPriorityFilters([]) : setPriorityFilters(prev => prev.length === 1 && prev[0] === opt.id ? [] : [opt.id])}
                    className={`h-6 px-2.5 text-xs rounded-full border transition-colors whitespace-nowrap shrink-0 ${cls}`}
                  >
                    {!isAll && opt.color && <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1.5 ${dotClass(opt.color)}`} />}
                    {opt.label}
                  </button>
                )
              })}
            </div>
          )}

        </div>
      )}

      {/* ── Saved views row ─────────────────────────────────────────────── */}
      {savedViews.length > 0 && (
        <div className="flex items-center gap-1.5 px-6 py-1.5 border-b bg-background shrink-0 flex-wrap">
          <span className="text-xs text-muted-foreground mr-0.5">Views:</span>
          {savedViews.map(view => (
            <div key={view.name} className="flex items-center gap-0 border rounded-full overflow-hidden h-6">
              <button
                onClick={() => applyView(view)}
                className="px-2.5 text-xs hover:bg-accent transition-colors h-full"
                title={`Apply view: ${view.name}`}
              >
                {view.name}
              </button>
              <button
                onClick={() => deleteView(view.name)}
                className="pr-1.5 pl-0.5 text-muted-foreground hover:text-destructive transition-colors h-full flex items-center"
                title={`Delete view "${view.name}"`}
              >
                <XIcon className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* ── Metrics Panel ────────────────────────────────────────────────── */}
      {metricsOpen && (
        <div className="shrink-0 max-h-[44vh] overflow-auto border-b-2 border-b-border/60 px-6 py-4 space-y-4 bg-accent/10">

          {/* Row 1 — Stat cards + distribution charts */}
          <div className="flex gap-6 flex-wrap items-start">
            {/* Stat cards */}
            <div className="flex gap-3 flex-wrap">
              <StatCard label="Projects" value={projects.length} />
              <StatCard label="Red"          value={metrics.ragCounts.Red}    valueClass="text-red-600 dark:text-red-400"   active={activeQuickFilter === 'red'}           onClick={() => toggleQuickFilter('red')} />
              <StatCard label="Amber"        value={metrics.ragCounts.Amber}  valueClass="text-amber-600 dark:text-amber-400" active={activeQuickFilter === 'amber'}         onClick={() => toggleQuickFilter('amber')} />
              <StatCard label="Green"        value={metrics.ragCounts.Green}  valueClass="text-green-600 dark:text-green-400" active={activeQuickFilter === 'green'}         onClick={() => toggleQuickFilter('green')} />
               <StatCard label={`Quiet ${quietAfter}d+`}   value={metrics.staleCount}       valueClass={metrics.staleCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'} active={activeQuickFilter === 'stale'}         onClick={() => toggleQuickFilter('stale')} />
              <StatCard label="Overdue tasks" value={metrics.overdueTaskCount} valueClass={metrics.overdueTaskCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'} active={activeQuickFilter === 'overdue_tasks'} onClick={() => toggleQuickFilter('overdue_tasks')} />
              <StatCard label="No due date"  value={metrics.noDueDateCount}   valueClass="text-muted-foreground" active={activeQuickFilter === 'no_due_date'}    onClick={() => toggleQuickFilter('no_due_date')} />
            </div>

            {/* Divider */}
            <div className="self-stretch w-px bg-border" />

            {/* Distribution charts */}
            <div className="flex gap-8 flex-wrap items-start">
              {/* RAG bar */}
              {projects.length > 0 && (
                <div className="space-y-1 min-w-[160px]">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-semibold">RAG distribution</p>
                  <div className="flex h-3 rounded overflow-hidden w-48">
                    {ragRedPct   > 0 && <div className={dotClass('red')}   style={{ width: `${ragRedPct}%` }} />}
                    {ragAmberPct > 0 && <div className={dotClass('amber')} style={{ width: `${ragAmberPct}%` }} />}
                    {ragGreenPct > 0 && <div className={dotClass('green')} style={{ width: `${ragGreenPct}%` }} />}
                  </div>
                  <div className="flex gap-3 text-[10px] text-muted-foreground">
                    {metrics.ragCounts.Red   > 0 && <span className="text-red-600 dark:text-red-400">{metrics.ragCounts.Red} Red</span>}
                    {metrics.ragCounts.Amber > 0 && <span className="text-amber-600 dark:text-amber-400">{metrics.ragCounts.Amber} Amber</span>}
                    {metrics.ragCounts.Green > 0 && <span className="text-green-600 dark:text-green-400">{metrics.ragCounts.Green} Green</span>}
                  </div>
                </div>
              )}

              {/* Area bars */}
              {metrics.areaBarData.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-semibold">By area</p>
                  <div className="space-y-1">
                    {metrics.areaBarData.map(d => (
                      <div key={d.label} className="flex items-center gap-2">
                        <span className="text-[10px] text-muted-foreground w-24 truncate">{d.label}</span>
                        <div className="h-2 rounded bg-blue-500/70" style={{ width: `${Math.max(d.pct, 4)}%`, minWidth: '4px', maxWidth: '120px' }} />
                        <span className="text-[10px] text-muted-foreground tabular-nums">{d.count}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Priority distribution bars */}
              {metrics.priorityBarData.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-semibold">By priority</p>
                  <div className="space-y-1">
                    {metrics.priorityBarData.map(d => (
                      <div key={d.label} className="flex items-center gap-2">
                        <span className="text-[10px] text-muted-foreground w-24 truncate">{d.label}</span>
                        <div className="h-2 rounded bg-violet-500/70" style={{ width: `${Math.max(d.pct, 4)}%`, minWidth: '4px', maxWidth: '120px' }} />
                        <span className="text-[10px] text-muted-foreground tabular-nums">{d.count}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* RAG health by area */}
              {metrics.ragByAreaData.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-semibold">RAG by area</p>
                  <div className="space-y-1">
                    {metrics.ragByAreaData.map(d => (
                      <div key={d.label} className="flex items-center gap-2">
                        <span className="text-[10px] text-muted-foreground w-24 truncate">{d.label}</span>
                        <div className="flex h-2 rounded overflow-hidden w-20">
                          {d.Red   > 0 && <div className={dotClass('red')}   style={{ width: `${d.Red   / d.total * 100}%` }} />}
                          {d.Amber > 0 && <div className={dotClass('amber')} style={{ width: `${d.Amber / d.total * 100}%` }} />}
                          {d.Green > 0 && <div className={dotClass('green')} style={{ width: `${d.Green / d.total * 100}%` }} />}
                        </div>
                        <span className="text-[10px] text-muted-foreground tabular-nums">{d.total}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Row 3 — Risk signals */}
          <div className="flex gap-0 flex-wrap items-start divide-x divide-border">

            {/* Red × Overdue compound risk */}
            {metrics.redOverdueProjects.length > 0 && (
              <div
                className="space-y-1 cursor-pointer group pr-6"
                onClick={() => setRagFilters(['Red'])}
                title="Click to filter table to Red projects"
              >
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-semibold">Red + overdue tasks</p>
                <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-1.5 group-hover:bg-red-500/20 transition-colors">
                  <span className="text-red-600 dark:text-red-400 font-bold text-base tabular-nums">{metrics.redOverdueProjects.length}</span>
                  <span className="text-[11px] text-red-700 dark:text-red-400">
                    Red project{metrics.redOverdueProjects.length !== 1 ? 's' : ''} with overdue tasks
                  </span>
                </div>
                <div className="flex gap-1 flex-wrap mt-0.5">
                  {metrics.redOverdueProjects.map(p => (
                    <button
                      key={p.id}
                      onClick={e => { e.stopPropagation(); navigate(`/projects/${p.id}`) }}
                      className="text-[10px] text-red-700 dark:text-red-400 bg-red-500/10 border border-red-500/20 rounded-full px-2 py-0.5 hover:bg-red-500/20 transition-colors"
                    >
                      {p.workItem}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Most active projects */}
            {metrics.mostActiveProjects.length > 0 && (
              <div className="space-y-1 px-6">
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-semibold">Most active (14d)</p>
                <div className="space-y-1">
                  {metrics.mostActiveProjects.map(({ project: p, count }) => (
                    <div key={p.id} className="flex items-center gap-2">
                      <button
                        onClick={() => navigate(`/projects/${p.id}`)}
                        className="text-[10px] text-muted-foreground hover:text-foreground transition-colors w-32 truncate text-left"
                        title={p.workItem}
                      >
                        {p.workItem}
                      </button>
                      <div className="h-2 rounded bg-emerald-500/70" style={{ width: `${count / (metrics.mostActiveProjects[0]?.count || 1) * 80}px`, minWidth: '4px' }} />
                      <span className="text-[10px] text-muted-foreground tabular-nums">{count}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Activity pulse */}
            <div className="space-y-1 px-6">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-semibold">Activity pulse</p>
              <div className="flex items-baseline gap-1.5">
                <span className="text-base font-bold tabular-nums">{metrics.activityPulse.thisWeek}</span>
                <span className="text-[10px] text-muted-foreground">log entries this week</span>
              </div>
              <div className="flex items-center gap-1">
                <span className="text-[10px] text-muted-foreground tabular-nums">{metrics.activityPulse.lastWeek} last week</span>
                {metrics.activityPulse.thisWeek > metrics.activityPulse.lastWeek && (
                  <span className="text-[10px] text-green-600 dark:text-green-400">↑</span>
                )}
                {metrics.activityPulse.thisWeek < metrics.activityPulse.lastWeek && (
                  <span className="text-[10px] text-amber-600 dark:text-amber-400">↓</span>
                )}
                {metrics.activityPulse.thisWeek === metrics.activityPulse.lastWeek && metrics.activityPulse.thisWeek > 0 && (
                  <span className="text-[10px] text-muted-foreground">→</span>
                )}
              </div>
            </div>

            {/* Projects with no open tasks */}
            {metrics.noOpenTasksProjects.length > 0 && (
              <div className="space-y-1 pl-6">
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-semibold">No open tasks</p>
                <p className="text-base font-bold tabular-nums">{metrics.noOpenTasksProjects.length}</p>
                <p className="text-[10px] text-muted-foreground">project{metrics.noOpenTasksProjects.length !== 1 ? 's' : ''} with no tracked work</p>
                <div className="flex gap-1 flex-wrap max-w-[200px]">
                  {metrics.noOpenTasksProjects.slice(0, 4).map(p => (
                    <button
                      key={p.id}
                      onClick={() => navigate(`/projects/${p.id}`)}
                      className="text-[10px] text-muted-foreground bg-accent/60 border rounded-full px-2 py-0.5 hover:bg-accent transition-colors truncate max-w-[96px]"
                      title={p.workItem}
                    >
                      {p.workItem}
                    </button>
                  ))}
                  {metrics.noOpenTasksProjects.length > 4 && (
                    <span className="text-[10px] text-muted-foreground/60 py-0.5">+{metrics.noOpenTasksProjects.length - 4}</span>
                  )}
                </div>
              </div>
            )}

          </div>

        </div>
      )}

      {/* ── Needs attention ─────────────────────────────────────────────── */}
      {tab === 'attention' && (
        <div className="flex-1 min-h-0 overflow-auto px-6 py-4 space-y-4">
          <AreaCoverage
            rows={reviewRows}
            productAreas={productAreas}
            selected={areaFilters}
            onSelect={key => setAreaFilters(prev => prev.length === 1 && prev[0] === key ? [] : [key])}
            onReview={reviewArea}
          />
          <AttentionList
            rows={attentionRows}
            snoozedRows={snoozedRows}
            holdStatusLabel={holdStatus?.label ?? ''}
            projectStatuses={projectStatuses}
            clearCount={filteredRows.length - attentionRows.length - snoozedRows.length}
            productAreas={productAreas}
            now={now}
            onOpen={id => navigate(`/projects/${id}`)}
            onUpdate={updateInline}
            onMarkReviewed={markReviewed}
            onSnooze={snooze}
          />
          <WaitingList tasks={waitingTasks} whereLabel={whereLabel} onOpen={setEditingTask} onUpdate={updateWaiting} />
        </div>
      )}

      {/* ── Table ───────────────────────────────────────────────────────── */}
      {tab === 'all' && <div className="flex-1 min-h-0 overflow-auto">
        <table className="text-sm table-fixed" style={{ width: COL_KEYS.reduce((sum, k) => sum + colWidths[k], 0) }}>
          <colgroup>
            {COL_KEYS.map(k => <col key={k} style={{ width: colWidths[k] }} />)}
          </colgroup>
          <thead className="sticky top-0 bg-background border-b z-10">
            <tr>
              <th className={thClass} onClick={() => handleSort('staleness')} title="Days since last activity (work log, status update, task added or completed)">
                <Clock className="inline w-3.5 h-3.5 mb-0.5" />{sortIndicator('staleness')}
                <div className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-primary/40 z-10" onMouseDown={e => startColResize(e, 'staleness')} />
              </th>
              <th className={thClass} onClick={() => handleSort('ragStatus')}>RAG{sortIndicator('ragStatus')}
                <div className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-primary/40 z-10" onMouseDown={e => startColResize(e, 'ragStatus')} />
              </th>
              <th className={thClass} onClick={() => handleSort('workItem')}>Work Item{sortIndicator('workItem')}
                <div className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-primary/40 z-10" onMouseDown={e => startColResize(e, 'workItem')} />
              </th>
              <th className={thClass} onClick={() => handleSort('productArea')}>Product Area{sortIndicator('productArea')}
                <div className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-primary/40 z-10" onMouseDown={e => startColResize(e, 'productArea')} />
              </th>
              <th className={thClass} onClick={() => handleSort('priority')}>Priority{sortIndicator('priority')}
                <div className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-primary/40 z-10" onMouseDown={e => startColResize(e, 'priority')} />
              </th>
              <th className={thClass} onClick={() => handleSort('projectStatus')}>Status{sortIndicator('projectStatus')}
                <div className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-primary/40 z-10" onMouseDown={e => startColResize(e, 'projectStatus')} />
              </th>
              <th className={thClass} onClick={() => handleSort('openTasks')}>Tasks{sortIndicator('openTasks')}
                <div className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-primary/40 z-10" onMouseDown={e => startColResize(e, 'openTasks')} />
              </th>
              <th className={thClass} onClick={() => handleSort('latestStatus')}>Latest Status{sortIndicator('latestStatus')}
                <div className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-primary/40 z-10" onMouseDown={e => startColResize(e, 'latestStatus')} />
              </th>
              <th className={thClass}>Latest Update
                <div className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-primary/40 z-10" onMouseDown={e => startColResize(e, 'latestUpdate')} />
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {sorted.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-12 text-center text-muted-foreground">
                  No projects found.
                </td>
              </tr>
            )}
            {sorted.map(p => {
              const priorityOpt = priorities.find(o => o.id === p.priorityId)
              const statusOpt   = projectStatuses.find(o => o.id === p.statusId)
              const counts      = taskCountsByProject.get(p.id)
              const latestLog   = latestLogByProject.get(p.id)

              const staleDays = stalenessMap.get(p.id)
              const lastAct = lastActivity(p, activity)

              return (
                <tr key={p.id} className="hover:bg-accent/50 cursor-pointer" onClick={() => navigate(`/projects/${p.id}`)}>
                  {/* Staleness */}
                  <td className="w-px px-3 py-1 whitespace-nowrap text-center">
                    {lastAct && staleDays !== undefined ? (
                      <span className={`text-xs font-medium tabular-nums ${stalenessColor(staleDays, quietAfter)}`}
                            title={`Last activity: ${activityLabel(lastAct.source)}, ${staleDays}d ago`}>
                        {staleDays}d
                      </span>
                    ) : (
                      <span title="No activity yet"><Clock className="inline w-3.5 h-3.5 text-red-500" /></span>
                    )}
                  </td>

                  {/* RAG */}
                  <td className="px-3 py-1"><RagPicker value={p.ragStatus} onChange={rag => updateInline(p, { ragStatus: rag })} /></td>

                  {/* Work Item */}
                  <td className="pl-5 pr-3 py-1 font-medium">
                    <span className="text-primary underline-offset-2 hover:underline">{p.workItem}</span>
                    {reviewRowById.get(p.id)?.snoozed && (
                      <span title={rowSnoozeLabel(reviewRowById.get(p.id)!, holdStatus?.label ?? '')}><BellOff className="inline h-3 w-3 ml-1.5 text-muted-foreground align-baseline" /></span>
                    )}
                    {/* Project focus: what it delivers and why it matters */}
                    <div className="text-xs font-normal truncate" title={[p.outcome, p.businessValue].filter(Boolean).join(' — ')}>
                      {p.outcome || p.businessValue
                        ? <span className="text-muted-foreground">{p.outcome || '—'}{p.businessValue && <> · <span className="italic">{p.businessValue}</span></>}</span>
                        : <span className="text-amber-700 dark:text-amber-400 italic">No outcome or business value</span>}
                    </div>
                  </td>

                  {/* Product Area */}
                  <td className="px-3 py-1 text-muted-foreground whitespace-nowrap">
                    {labelFor(productAreas, p.productAreaId)}
                  </td>

                  {/* Priority */}
                  <td className="px-3 py-1">
                    {priorityOpt ? (
                      <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium border ${pillClass(priorityOpt.color)}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${dotOnPillClass(priorityOpt.color)}`} />
                        {priorityOpt.label}
                      </span>
                    ) : <span className="text-muted-foreground">—</span>}
                  </td>

                  {/* Project Status */}
                  <td className="w-px px-3 py-1 whitespace-nowrap">
                    {statusOpt ? (
                      <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border ${pillClass(statusOpt.color)}`}>
                        {statusOpt.color && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotOnPillClass(statusOpt.color)}`} />}
                        {statusOpt.label}
                      </span>
                    ) : <span className="text-muted-foreground">—</span>}
                  </td>

                  {/* Open Tasks */}
                  <td className="px-3 py-1 whitespace-nowrap overflow-hidden">
                    {counts && (counts.open > 0 || counts.inProgress > 0) ? (
                      <span className="text-xs text-muted-foreground">
                        {counts.open > 0 && <span className="text-slate-700 dark:text-slate-300 font-medium">{counts.open} open</span>}
                        {counts.open > 0 && counts.inProgress > 0 && <span> · </span>}
                        {counts.inProgress > 0 && <span className="text-blue-600 dark:text-blue-400 font-medium">{counts.inProgress} active</span>}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </td>

                  {/* Latest Status */}
                  <td className="px-3 py-1 overflow-hidden">
                    <StatusCommentEdit
                      value={p.latestStatus}
                      onSave={text => updateInline(p, { latestStatus: text })}
                      display={p.latestStatus
                        ? <ExpandableText textKey={p.latestStatus}>
                            <span className="text-xs text-muted-foreground">{p.latestStatus}</span>
                          </ExpandableText>
                        : <span className="text-xs text-muted-foreground">—</span>}
                    />
                  </td>

                  {/* Latest Work Log */}
                  <td className="px-3 py-1 overflow-hidden">
                    {latestLog ? (
                      <ExpandableText textKey={latestLog.note}>
                        <span className="text-xs text-muted-foreground">
                          <span className="font-medium mr-1.5 shrink-0">
                            {fmtDate(latestLog.createdAt.slice(0, 10))}
                          </span>
                          <span>{latestLog.note}</span>
                        </span>
                      </ExpandableText>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>}

      {review && (
        <ReviewSession
          key={review.key}
          queue={review.queue}
          scopeLabel={review.scopeLabel}
          onClose={() => { setReview(null); load() }}
          quietAfter={quietAfter}
          onChanged={load}
          onOpenProject={id => navigate(`/projects/${id}`)}
          productAreas={productAreas}
          priorities={priorities}
          projectStatuses={projectStatuses}
        />
      )}

      <TaskModal
        task={editingTask}
        open={!!editingTask}
        onClose={() => setEditingTask(null)}
        onSaved={() => { setEditingTask(null); load() }}
        projects={projects}
      />

      {/* ── Export Modal ─────────────────────────────────────────────────── */}
      <ReportingExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        projects={sorted}
        productAreas={productAreas}
        priorities={priorities}
        projectStatuses={projectStatuses}
        allTasks={allTasks}
        allWorkLog={allWorkLog}
        allMetrics={allMetrics}
        exportFormat={exportFormat}
        onExportFormatChange={setExportFormat}
      />
    </div>
  )
}
