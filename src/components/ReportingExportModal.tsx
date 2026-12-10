import { useState, useMemo } from 'react'
import type { Project, DropdownOption, WorkLogEntry, Task, ProjectMetric, RagStatus } from '@/types'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Separator } from '@/components/ui/separator'
import { renderTemplate, applyReportFilter, RAG_ORDER } from '@/lib/reportTemplate'
import { localToday } from '@/lib/utils'
import { escapeCsv } from '@/lib/csv'
import { metricLine, summarizeMetrics } from '@/lib/metrics'
import { weekStart } from '@/lib/weeklyUpdate'
import briefTemplateRaw from '@/templates/report-brief.md?raw'
import detailedTemplateRaw from '@/templates/report-detailed.md?raw'

// ── Types ─────────────────────────────────────────────────────────────────────

interface Props {
  open: boolean
  onClose: () => void
  projects: Project[]
  productAreas: DropdownOption[]
  priorities: DropdownOption[]
  projectStatuses: DropdownOption[]
  allTasks: Task[]
  allWorkLog: WorkLogEntry[]
  allMetrics: ProjectMetric[]
  exportFormat: 'brief' | 'detailed'
  onExportFormatChange: (fmt: 'brief' | 'detailed') => void
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function template(format: 'brief' | 'detailed'): string {
  return format === 'brief' ? briefTemplateRaw : detailedTemplateRaw
}

async function copyToClipboard(content: string, setCopied: (v: boolean) => void) {
  try {
    await navigator.clipboard.writeText(content)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  } catch { /* silent fail — download still works */ }
}

function downloadMd(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/markdown' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function downloadCsv(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}


// ── Sub-components ────────────────────────────────────────────────────────────

function FilterChip({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onToggle}
      className={`px-2.5 py-1 text-xs rounded-full border transition-colors ${on
        ? 'bg-foreground text-background border-foreground'
        : 'bg-background text-muted-foreground line-through hover:text-foreground'}`}
    >
      {label}
    </button>
  )
}

function ChecklistSection({
  title,
  items,
  selected,
  onToggle,
  onSelectAll,
  onDeselectAll,
  onExport,
  exportLabel,
  onCopy,
}: {
  title: string
  items: { id: string; label: string }[]
  selected: Set<string>
  onToggle: (id: string) => void
  onSelectAll: () => void
  onDeselectAll: () => void
  onExport: () => void
  exportLabel: string
  onCopy?: () => void
}) {
  const allSelected = items.length > 0 && items.every(i => selected.has(i.id))

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{title}</h3>
        <button
          type="button"
          className="text-xs text-muted-foreground hover:text-foreground transition-colors"
          onClick={allSelected ? onDeselectAll : onSelectAll}
        >
          {allSelected ? 'Deselect all' : 'Select all'}
        </button>
      </div>

      <div className="max-h-44 overflow-y-auto rounded-md border divide-y divide-border">
        {items.length === 0 && (
          <p className="px-3 py-3 text-xs text-muted-foreground text-center">None available</p>
        )}
        {items.map(item => (
          <label
            key={item.id}
            className="flex items-center gap-2.5 px-3 py-2 cursor-pointer hover:bg-accent transition-colors"
          >
            <Checkbox
              checked={selected.has(item.id)}
              onCheckedChange={() => onToggle(item.id)}
            />
            <span className="text-sm">{item.label}</span>
          </label>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={!items.some(i => selected.has(i.id))}
          onClick={onExport}
        >
          {exportLabel}
        </Button>
        {onCopy && (
          <Button
            size="sm"
            variant="ghost"
            disabled={!items.some(i => selected.has(i.id))}
            onClick={onCopy}
          >
            Copy
          </Button>
        )}
      </div>
    </div>
  )
}

// ── Main Component ────────────────────────────────────────────────────────────

function buildCsv(
  projects: Props['projects'],
  productAreas: Props['productAreas'],
  priorities: Props['priorities'],
  projectStatuses: Props['projectStatuses'],
  allTasks: Props['allTasks'],
  allWorkLog: Props['allWorkLog'],
  allMetrics: Props['allMetrics'],
): string {
  const latestLog = new Map<number, (typeof allWorkLog)[0]>()
  for (const e of allWorkLog) {
    const ex = latestLog.get(e.projectId)
    if (!ex || e.createdAt > ex.createdAt) latestLog.set(e.projectId, e)
  }
  const openCount = new Map<number, number>()
  for (const t of allTasks) {
    if (t.projectId && t.status !== 'done')
      openCount.set(t.projectId, (openCount.get(t.projectId) ?? 0) + 1)
  }
  const today = localToday()
  const thisWeek = weekStart(today)
  const headers = ['Work Item','Outcome','Business Value','Metrics','RAG','Area','Priority','Status','Status Comment','Days Stale','Open Tasks','Latest Update Date','Latest Update Note']
  const rows = projects.map(p => {
    const log = latestLog.get(p.id)
    const logDate = log ? log.createdAt.slice(0, 10) : ''
    const daysSince = logDate
      ? String(Math.floor((new Date(today).getTime() - new Date(logDate).getTime()) / 86400000))
      : ''
    return [
      escapeCsv(p.workItem),
      escapeCsv(p.outcome),
      escapeCsv(p.businessValue),
      escapeCsv(summarizeMetrics(allMetrics.filter(m => m.projectId === p.id), thisWeek).map(metricLine).join('; ')),
      escapeCsv(p.ragStatus),
      escapeCsv(productAreas.find(a => a.id === p.productAreaId)?.label ?? ''),
      escapeCsv(priorities.find(pr => pr.id === p.priorityId)?.label ?? ''),
      escapeCsv(projectStatuses.find(s => s.id === p.statusId)?.label ?? ''),
      escapeCsv(p.latestStatus),
      daysSince,
      String(openCount.get(p.id) ?? 0),
      escapeCsv(logDate),
      escapeCsv(log?.note ?? ''),
    ].join(',')
  })
  return [headers.map(escapeCsv).join(','), ...rows].join('\r\n')
}

export function ReportingExportModal({
  open, onClose, projects: allProjects, productAreas, priorities, projectStatuses, allTasks, allWorkLog, allMetrics,
  exportFormat, onExportFormatChange,
}: Props) {
  const [selectedProjects, setSelectedProjects] = useState<Set<string>>(new Set())
  const [selectedAreas, setSelectedAreas] = useState<Set<string>>(new Set())
  const [clipboardCopied, setClipboardCopied] = useState(false)
  const [excludedRag, setExcludedRag] = useState<Set<RagStatus>>(new Set())
  const [excludedStatus, setExcludedStatus] = useState<Set<number | null>>(new Set())
  const [excludedPriority, setExcludedPriority] = useState<Set<number | null>>(new Set())

  // RAG, status and priority narrow every export below, by project, by area or all
  const projects = useMemo(
    () => applyReportFilter(allProjects, { excludedRag, excludedStatus, excludedPriority }),
    [allProjects, excludedRag, excludedStatus, excludedPriority],
  )
  // A chip for each value in use, plus "No …" when some projects have none
  const chipsFor = (options: DropdownOption[], valueOf: (p: Project) => number | null, none: string) => {
    const chips: { id: number | null; label: string }[] = options
      .filter(o => allProjects.some(p => valueOf(p) === o.id))
      .map(o => ({ id: o.id, label: o.label }))
    if (allProjects.some(p => valueOf(p) === null)) chips.push({ id: null, label: none })
    return chips
  }
  const statusChips = chipsFor(projectStatuses, p => p.statusId, 'No status')
  const priorityChips = chipsFor(priorities, p => p.priorityId, 'No priority')

  const renderOpts = { priorities, productAreas, projectStatuses, allTasks, allWorkLog, allMetrics }
  const tmpl = template(exportFormat)
  const date = localToday()

  const projectItems = useMemo(
    () => projects.map(p => ({ id: String(p.id), label: p.workItem })),
    [projects],
  )
  // Selected projects that the RAG / status filter currently hides aren't exported
  const shownSelected = projectItems.filter(i => selectedProjects.has(i.id)).length
  const areaItems = useMemo(
    () => productAreas.map(a => ({ id: String(a.id), label: a.label })),
    [productAreas],
  )

  // ── Build functions ────────────────────────────────────────────────────────

  const toggle = <T,>(set: Set<T>, id: T): Set<T> => {
    const next = new Set(set)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  }

  const buildByProject = (ids: Set<string>) => {
    const chosen = projects.filter(p => ids.has(String(p.id)))
    return renderTemplate(tmpl, chosen, renderOpts)
  }

  const buildByArea = (ids: Set<string>) => {
    const chosenAreaIds = new Set(productAreas.filter(a => ids.has(String(a.id))).map(a => a.id))
    const chosen = projects.filter(p => p.productAreaId !== null && chosenAreaIds.has(p.productAreaId))
    return renderTemplate(tmpl, chosen, renderOpts)
  }

  const buildAll = () => renderTemplate(tmpl, projects, renderOpts)

  // ── Export / copy handlers ─────────────────────────────────────────────────

  const exportByProject = () =>
    downloadMd(buildByProject(selectedProjects), `report-projects-${exportFormat}-${date}.md`)
  const exportByArea = () =>
    downloadMd(buildByArea(selectedAreas), `report-by-area-${exportFormat}-${date}.md`)
  const exportAll = () =>
    downloadMd(buildAll(), `report-all-${exportFormat}-${date}.md`)

  const copyByProject = () => copyToClipboard(buildByProject(selectedProjects), setClipboardCopied)
  const copyByArea    = () => copyToClipboard(buildByArea(selectedAreas), setClipboardCopied)
  const copyAll       = () => copyToClipboard(buildAll(), setClipboardCopied)

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) onClose() }}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Export Report</DialogTitle>
          <DialogDescription>
            Narrow by RAG, priority and status, then export by project, by area or everything.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          <div className="space-y-2 rounded-md border p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground w-12">RAG</span>
              {RAG_ORDER.map(r => (
                <FilterChip key={r} label={r} on={!excludedRag.has(r)}
                  onToggle={() => setExcludedRag(toggle(excludedRag, r))} />
              ))}
            </div>
            {priorityChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground w-12">Priority</span>
              {priorityChips.map(c => (
                <FilterChip key={c.id ?? 'none'} label={c.label} on={!excludedPriority.has(c.id)}
                  onToggle={() => setExcludedPriority(toggle(excludedPriority, c.id))} />
              ))}
            </div>
          )}
          {statusChips.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-muted-foreground w-12">Status</span>
                {statusChips.map(c => (
                  <FilterChip key={c.id ?? 'none'} label={c.label} on={!excludedStatus.has(c.id)}
                    onToggle={() => setExcludedStatus(toggle(excludedStatus, c.id))} />
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              {projects.length} of {allProjects.length} projects included. Applies to every export below.
            </p>
          </div>

          {/* Format toggle */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Format:</span>
            <div className="flex rounded-md border overflow-hidden">
              {(['brief', 'detailed'] as const).map(fmt => (
                <button key={fmt} type="button"
                  className={`px-3 py-1 text-xs capitalize ${exportFormat === fmt ? 'bg-foreground text-background' : 'bg-background text-muted-foreground hover:text-foreground'}`}
                  onClick={() => onExportFormatChange(fmt)}
                >
                  {fmt === 'brief' ? 'Brief (one-liner)' : 'Detailed'}
                </button>
              ))}
            </div>
          </div>

          {/* By Project */}
          <ChecklistSection
            title="By Project"
            items={projectItems}
            selected={selectedProjects}
            onToggle={id => setSelectedProjects(toggle(selectedProjects, id))}
            onSelectAll={() => setSelectedProjects(new Set(projectItems.map(i => i.id)))}
            onDeselectAll={() => setSelectedProjects(new Set())}
            onExport={exportByProject}
            exportLabel={`Export ${shownSelected} project${shownSelected !== 1 ? 's' : ''}…`}
            onCopy={copyByProject}
          />

          <Separator />

          {/* By Product Area */}
          <ChecklistSection
            title="By Product Area"
            items={areaItems}
            selected={selectedAreas}
            onToggle={id => setSelectedAreas(toggle(selectedAreas, id))}
            onSelectAll={() => setSelectedAreas(new Set(areaItems.map(i => i.id)))}
            onDeselectAll={() => setSelectedAreas(new Set())}
            onExport={exportByArea}
            exportLabel={`Export ${selectedAreas.size} area${selectedAreas.size !== 1 ? 's' : ''}…`}
            onCopy={copyByArea}
          />
        </div>

        <DialogFooter className="mt-2">
          <Button variant="ghost" onClick={copyAll}>{clipboardCopied ? '✓ Copied' : 'Copy All'}</Button>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            variant="outline"
            onClick={() => downloadCsv(
              buildCsv(projects, productAreas, priorities, projectStatuses, allTasks, allWorkLog, allMetrics),
              `report-all-${date}.csv`,
            )}
          >
            CSV
          </Button>
          <Button onClick={exportAll}>Export All</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
