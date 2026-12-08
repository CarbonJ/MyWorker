/**
 * ProjectHeader — top pane of ProjectDetail.
 *
 * Displays the project title, description, and metadata (RAG, priority,
 * status, stakeholders, JIRAs). Handles inline editing of Latest Status,
 * and inline popover editing of RAG, Priority, and Project Status.
 */

import { useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Project, DropdownOption, Task, ProjectMetric } from '@/types'
import { RagBadge } from '@/components/RagBadge'
import { WikiLinkContent } from '@/components/WikiLinkContent'
import { ProjectStats } from '@/components/project/ProjectStats'
import { ProjectMetrics } from '@/components/project/ProjectMetrics'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Check, ChevronDown, ChevronUp, PanelRight } from 'lucide-react'
import { usePinnedView } from '@/contexts/PinnedViewContext'
import { pillClass, dotClass, dotOnPillClass, RAG_OPTIONS } from '@/lib/colors'
import { DESC_EXPAND_CHAR_THRESHOLD, DESC_EXPAND_LINE_THRESHOLD } from '@/lib/constants'
import { localToday } from '@/lib/utils'
import { isWeeklyUpdateDue } from '@/lib/weeklyUpdate'
import { tagLabel } from '@/lib/tags'

const COLLAPSED_KEY = 'myworker:header-collapsed'

interface Props {
  project: Project
  priorities: DropdownOption[]
  productAreas: DropdownOption[]
  projectStatuses: DropdownOption[]
  tasks: Task[]
  metrics: ProjectMetric[]
  isArchived: boolean
  onSaveField: (patch: Partial<Omit<Project, 'id'>>) => void
  onMarkComplete: () => void
  onReopen: () => void
  onEdit: () => void
  onMetricsChanged: () => void
  onWeeklyUpdate: () => void
}

/**
 * One Project focus statement (Outcome / Business Value), edited in place.
 * Empty shows as an amber prompt: every project is expected to have both.
 */
function FocusField({ label, value, placeholder, onSave }: {
  label: string
  value: string
  placeholder: string
  onSave: (value: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')

  const commit = () => {
    setEditing(false)
    if (draft.trim() !== value) onSave(draft.trim())
  }

  return (
    <div
      className={`px-2.5 py-1 rounded-md cursor-text flex items-baseline gap-1 ${value ? 'bg-muted' : 'bg-amber-500/10 border border-dashed border-amber-400/60'}`}
      onClick={() => { if (!editing) { setDraft(value); setEditing(true) } }}
    >
      <span className="font-medium shrink-0">{label}: </span>
      {editing ? (
        <Input
          autoFocus
          spellCheck
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setEditing(false) }}
          placeholder={placeholder}
          className="h-6 px-1 py-0 text-sm border-0 shadow-none bg-transparent focus-visible:ring-0 inline-block w-full"
        />
      ) : value ? (
        <span className="text-muted-foreground">{value}</span>
      ) : (
        <span className="italic text-amber-700 dark:text-amber-400">{placeholder} — click to add</span>
      )}
    </div>
  )
}


export function ProjectHeader({
  project, priorities, productAreas, projectStatuses, tasks, metrics,
  isArchived, onSaveField, onMarkComplete, onReopen, onEdit, onMetricsChanged, onWeeklyUpdate,
}: Props) {
  const navigate = useNavigate()
  const { pin } = usePinnedView()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === 'true')
  const [descExpanded, setDescExpanded] = useState(false)
  const [editingStatus, setEditingStatus] = useState(false)
  const [statusDraft, setStatusDraft] = useState('')
  const statusInputRef = useRef<HTMLInputElement>(null)

  const toggleCollapsed = () => setCollapsed(c => {
    const next = !c
    localStorage.setItem(COLLAPSED_KEY, String(next))
    return next
  })

  const openStatusEdit = () => {
    setStatusDraft(project.latestStatus)
    setEditingStatus(true)
    setTimeout(() => statusInputRef.current?.focus(), 0)
  }

  const commitStatus = () => {
    setEditingStatus(false)
    if (statusDraft !== project.latestStatus) {
      onSaveField({ latestStatus: statusDraft })
    }
  }

  const today = localToday()
  const isProjectOverdue = !isArchived && !!project.dueDate && project.dueDate < today
  const weeklyDue = isWeeklyUpdateDue(project, today)

  // ── Collapsed bar ────────────────────────────────────────────────────────
  if (collapsed) {
    return (
      <div className="shrink-0 px-6 py-2 border-b bg-background flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="text-sm text-muted-foreground hover:text-foreground shrink-0">
          ← Back
        </button>
        <span className="text-sm font-semibold truncate">{project.workItem}</span>
        <RagBadge status={project.ragStatus} />
        {project.latestStatus && (
          <span className="text-sm text-muted-foreground truncate hidden md:block">{project.latestStatus}</span>
        )}
        <div className="ml-auto flex items-center gap-2 shrink-0">
          {isArchived ? (
            <Button size="sm" variant="success-outline" onClick={onReopen}>
              ↩ Reopen
            </Button>
          ) : (
            <Button size="sm" variant="success-ghost-outline" onClick={onMarkComplete}>
              ✓ Mark Complete
            </Button>
          )}
          <button onClick={toggleCollapsed} title="Expand header" className="text-muted-foreground hover:text-foreground p-1 rounded transition-colors">
            <ChevronDown className="h-4 w-4" />
          </button>
        </div>
      </div>
    )
  }

  // ── Full header ───────────────────────────────────────────────────────────
  return (
    <div className="shrink-0 px-4 py-2 border-b bg-background">
      <div className="flex items-center justify-between mb-1.5">
        <button onClick={() => navigate(-1)} className="text-sm text-muted-foreground hover:text-foreground">
          ← Back
        </button>
        <div className="flex items-center gap-1">
          <button onClick={() => pin(`/projects/${project.id}`)} title="Pin this project beside the main area" className="text-muted-foreground hover:text-foreground p-1 rounded transition-colors">
            <PanelRight className="h-4 w-4" />
          </button>
          <button onClick={toggleCollapsed} title="Collapse header" className="text-muted-foreground hover:text-foreground p-1 rounded transition-colors">
            <ChevronUp className="h-4 w-4" />
          </button>
        </div>
      </div>

      {isProjectOverdue && (
        <div className={`mb-2 px-3 py-1 rounded-md border text-sm flex items-center gap-2 ${pillClass('red')}`}>
          <span>🗓</span>
          <span className="font-semibold">Project overdue</span>
          <span className="text-red-600 dark:text-red-400">— due {new Date(project.dueDate! + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,4fr)_26rem] gap-3">

        {/* LEFT: Work Item + Description */}
        <div className="min-w-0 space-y-1.5 border rounded-lg p-2.5">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold truncate">{project.workItem}</h1>
            <Button variant="outline" size="sm" onClick={onEdit} className="shrink-0">
              Edit
            </Button>
            {!isArchived && (
              <Button
                variant="outline" size="sm" onClick={onWeeklyUpdate}
                className={`shrink-0 ${weeklyDue ? 'border-amber-400 text-amber-700 dark:text-amber-400' : ''}`}
                title={weeklyDue ? 'This week\'s update is due' : 'Draft a weekly update: problem, why it matters, what changed, what\'s next'}
              >
                Weekly update{weeklyDue && ' •'}
              </Button>
            )}
            {isArchived ? (
              <Button size="sm" variant="success-outline" onClick={onReopen} className="shrink-0">
                ↩ Reopen
              </Button>
            ) : (
              <Button size="sm" variant="success-ghost-outline" onClick={onMarkComplete} className="shrink-0">
                ✓ Mark Complete
              </Button>
            )}
          </div>
          {project.workDescription && (
            <div>
              <div className={descExpanded ? undefined : 'line-clamp-3'}>
                <WikiLinkContent className="text-sm text-muted-foreground">{project.workDescription}</WikiLinkContent>
              </div>
              {(project.workDescription.length > DESC_EXPAND_CHAR_THRESHOLD || project.workDescription.split('\n').length > DESC_EXPAND_LINE_THRESHOLD) && (
                <button
                  onClick={() => setDescExpanded(v => !v)}
                  className="text-xs text-muted-foreground hover:text-foreground mt-0.5"
                >
                  {descExpanded ? 'Show less ↑' : 'Show more ↓'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* MIDDLE: Metadata */}
        <div className="space-y-2 text-sm border rounded-lg p-2.5">
          {/* Latest Status — click to edit inline */}
          <div
            className="px-2.5 py-1.5 bg-muted rounded-md cursor-text"
            onClick={() => !editingStatus && openStatusEdit()}
          >
            <span className="font-medium">Status: </span>
            {editingStatus ? (
              <Input
                ref={statusInputRef}
                spellCheck
                value={statusDraft}
                onChange={e => setStatusDraft(e.target.value)}
                onBlur={commitStatus}
                onKeyDown={e => { if (e.key === 'Enter') commitStatus(); if (e.key === 'Escape') setEditingStatus(false) }}
                className="h-6 px-1 py-0 text-sm border-0 shadow-none bg-transparent focus-visible:ring-0 inline-block w-full"
              />
            ) : (
              <span className="text-muted-foreground">{project.latestStatus || <span className="italic text-muted-foreground/60">click to add…</span>}</span>
            )}
          </div>

          {/* Project focus — the two statements reports lead with */}
          <FocusField
            label="Outcome" value={project.outcome} placeholder="The result this project delivers"
            onSave={v => onSaveField({ outcome: v })}
          />
          <FocusField
            label="Business value" value={project.businessValue} placeholder="Why it matters to the business"
            onSave={v => onSaveField({ businessValue: v })}
          />

          {/* RAG + Priority + Area + Project Status — all inline-editable */}
          <div className="flex items-center gap-2 flex-wrap">

            {/* RAG — popover editor */}
            <Popover>
              <PopoverTrigger asChild>
                <button className="hover:opacity-75 transition-opacity cursor-pointer" title="Click to change RAG status">
                  <RagBadge status={project.ragStatus} />
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-36 p-1" align="start">
                {RAG_OPTIONS.map(opt => (
                  <button
                    key={opt.value}
                    onClick={() => onSaveField({ ragStatus: opt.value })}
                    className="flex items-center gap-2 w-full px-2 py-1.5 text-xs rounded hover:bg-accent transition-colors"
                  >
                    <Check className={`h-3 w-3 shrink-0 ${project.ragStatus === opt.value ? 'opacity-100' : 'opacity-0'}`} />
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${opt.dotColor}`} />
                    {opt.label}
                  </button>
                ))}
              </PopoverContent>
            </Popover>

            {/* Priority — popover editor */}
            <Popover>
              <PopoverTrigger asChild>
                <button className="hover:opacity-75 transition-opacity cursor-pointer" title="Click to change priority">
                  {project.priorityId ? (() => {
                    const opt = priorities.find(o => o.id === project.priorityId)
                    const color = opt?.color ?? ''
                    return (
                      <span className={`text-xs inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-medium border ${pillClass(color)}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${dotOnPillClass(color)}`} />
                        {opt?.label ?? '—'}
                      </span>
                    )
                  })() : <span className="text-xs text-muted-foreground border border-dashed rounded-full px-2 py-0.5">Priority</span>}
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-40 p-1" align="start">
                <button
                  onClick={() => onSaveField({ priorityId: null })}
                  className="flex items-center gap-2 w-full px-2 py-1.5 text-xs rounded hover:bg-accent transition-colors"
                >
                  <Check className={`h-3 w-3 shrink-0 ${project.priorityId === null ? 'opacity-100' : 'opacity-0'}`} />
                  <span className="text-muted-foreground">— None</span>
                </button>
                {priorities.map(opt => (
                  <button
                    key={opt.id}
                    onClick={() => onSaveField({ priorityId: opt.id })}
                    className="flex items-center gap-2 w-full px-2 py-1.5 text-xs rounded hover:bg-accent transition-colors"
                  >
                    <Check className={`h-3 w-3 shrink-0 ${project.priorityId === opt.id ? 'opacity-100' : 'opacity-0'}`} />
                    <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass(opt.color)}`} />
                    {opt.label}
                  </button>
                ))}
              </PopoverContent>
            </Popover>

            {/* Project Status — popover editor */}
            <Popover>
              <PopoverTrigger asChild>
                <button className="hover:opacity-75 transition-opacity cursor-pointer" title="Click to change status">
                  {project.statusId ? (() => {
                    const opt = projectStatuses.find(s => s.id === project.statusId)
                    if (!opt) return <span className="text-xs text-muted-foreground border border-dashed rounded-full px-2 py-0.5">Status</span>
                    return (
                      <span className={`text-xs px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${pillClass(opt.color)}`}>
                        {opt.color && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotOnPillClass(opt.color)}`} />}
                        {opt.label}
                      </span>
                    )
                  })() : <span className="text-xs text-muted-foreground border border-dashed rounded-full px-2 py-0.5">Status</span>}
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-44 p-1" align="start">
                <button
                  onClick={() => onSaveField({ statusId: null })}
                  className="flex items-center gap-2 w-full px-2 py-1.5 text-xs rounded hover:bg-accent transition-colors"
                >
                  <Check className={`h-3 w-3 shrink-0 ${project.statusId === null ? 'opacity-100' : 'opacity-0'}`} />
                  <span className="text-muted-foreground">— None</span>
                </button>
                {projectStatuses.map(opt => (
                  <button
                    key={opt.id}
                    onClick={() => onSaveField({ statusId: opt.id })}
                    className="flex items-center gap-2 w-full px-2 py-1.5 text-xs rounded hover:bg-accent transition-colors"
                  >
                    <Check className={`h-3 w-3 shrink-0 ${project.statusId === opt.id ? 'opacity-100' : 'opacity-0'}`} />
                    {opt.color && <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass(opt.color)}`} />}
                    {opt.label}
                  </button>
                ))}
              </PopoverContent>
            </Popover>

            {/* Area — display only (inherited from project) */}
            {project.productAreaId && (() => {
              const opt = productAreas.find(o => o.id === project.productAreaId)
              const color = opt?.color ?? ''
              return (
                <span className={`text-xs inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-medium border ${pillClass(color)}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${dotOnPillClass(color)}`} />
                  {opt?.label ?? '—'}
                </span>
              )
            })()}

            {project.stakeholders.length > 0 && (
              <div className="contents">
                <span className="font-medium text-foreground text-sm ml-2">Stakeholders:</span>
                {project.stakeholders.map((s, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => navigate(`/contacts?q=${encodeURIComponent(s.name)}`)}
                    className="bg-white border rounded-full px-2.5 py-0.5 text-xs text-slate-900 shadow-sm hover:bg-slate-50 hover:border-slate-400 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-700 dark:hover:border-slate-500 transition-colors cursor-pointer"
                    title={`View contact: ${s.name}`}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {project.tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {project.tags.map((tag, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => navigate(`/tags?tag=${encodeURIComponent(tag)}`)}
                  title={`See everything tagged ${tagLabel(tag)}`}
                  className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600 border border-gray-200 hover:border-gray-400 transition-colors cursor-pointer"
                >
                  {tagLabel(tag)}
                </button>
              ))}
            </div>
          )}

        </div>

        {/* RIGHT: Stats & Metrics */}
        <div className="self-start space-y-2 min-w-0">
          <ProjectStats tasks={tasks} project={project} />
          <ProjectMetrics projectId={project.id} metrics={metrics} onChanged={onMetricsChanged} />
        </div>

      </div>
    </div>
  )
}
