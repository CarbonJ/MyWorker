/**
 * ReviewSession — Dashboard → Weekly Review. Steps through a fixed queue of
 * projects one card at a time: see the status, recent log and open tasks, fix
 * what's needed in place, then "Reviewed & next" stamps projects.reviewed_at.
 *
 * Each card reads its project fresh, so edits made here (or in a task opened
 * from here) show at once. onChanged tells the Dashboard to reload.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, Circle, CircleDot, ExternalLink, Plus } from 'lucide-react'
import { toast } from 'sonner'
import type { DropdownOption, Project, RagStatus, Task, WorkLogEntry } from '@/types'
import { getProjectById, markProjectReviewed, setProjectSnooze, updateProject } from '@/db/projects'
import { getWorkLogByProject, addWorkLogEntry } from '@/db/workLog'
import { getLinkedNoteTimes } from '@/db/links'
import { getTasksByProject, createTask } from '@/db/tasks'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskModal } from '@/components/TaskModal'
import { DatePickerButton } from '@/components/DatePickerButton'
import { RagPicker, SnoozeMenu } from './InlineEdits'
import { attentionReasons, daysSince, indexActivity, reasonDetail, reasonLabel, reasonTone, snoozeLabel } from '@/lib/projectReview'
import { pillClass, dotOnPillClass } from '@/lib/colors'
import { cn, dueDateTextClass, fmtDate, localToday } from '@/lib/utils'
import { WaitingChip } from '@/components/WaitingChip'
import { WikiLinkContent } from '@/components/WikiLinkContent'

interface Card {
  project: Project
  logs: WorkLogEntry[]
  tasks: Task[]
  linkedNotes: { projectId: number; at: string }[]
}

export function ReviewSession({ queue, scopeLabel, onClose, onChanged, onOpenProject, productAreas, priorities, projectStatuses, quietAfter }: {
  /** Project ids to review, in order (fixed when the review starts; the Dashboard keys a new session per start) */
  queue: number[]
  /** "All areas" or the area being reviewed */
  scopeLabel: string
  onClose: () => void
  onChanged: () => void
  onOpenProject: (id: number) => void
  productAreas: DropdownOption[]
  priorities: DropdownOption[]
  projectStatuses: DropdownOption[]
  /** Days without activity before a project counts as quiet */
  quietAfter: number
}) {
  const [index, setIndex] = useState(0)
  const [reviewed, setReviewed] = useState<Set<number>>(() => new Set())
  // The open card saves its unsaved status comment through this before the dialog closes
  const flushCard = useRef<() => Promise<void>>(async () => {})

  const projectId = queue[index] as number | undefined
  const done = projectId === undefined
  const progress = queue.length ? Math.round(Math.min(index, queue.length) / queue.length * 100) : 100

  const close = () => {
    flushCard.current().catch(failed('Could not save the status'))
    onClose()
  }

  return (
    <Dialog open onOpenChange={v => { if (!v) close() }}>
      <DialogContent className="sm:max-w-5xl h-[88vh] flex flex-col gap-0 p-0" onInteractOutside={e => e.preventDefault()}>
        {/* Header: scope and progress */}
        <DialogHeader className="px-6 pt-5 pb-3 border-b shrink-0 space-y-2">
          <div className="flex items-baseline gap-3 pr-8">
            <DialogTitle>Weekly Review</DialogTitle>
            <span className="text-sm text-muted-foreground">{scopeLabel}</span>
            <span className="ml-auto text-sm tabular-nums text-muted-foreground">
              {done ? `${queue.length} of ${queue.length}` : `${index + 1} of ${queue.length}`} · {reviewed.size} reviewed
            </span>
          </div>
          <DialogDescription className="sr-only">Review each project in turn and mark it reviewed.</DialogDescription>
          <div className="h-1.5 rounded-full bg-muted overflow-hidden">
            <div className="h-full bg-primary transition-all" style={{ width: `${progress}%` }} />
          </div>
        </DialogHeader>

        {done ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center px-6">
            <CheckCircle2 className="h-10 w-10 text-green-600 dark:text-green-400" />
            <p className="text-lg font-semibold">{queue.length === 0 ? 'Nothing is due for review' : 'Review finished'}</p>
            {queue.length > 0 && (
              <p className="text-sm text-muted-foreground">
                {reviewed.size} of {queue.length} project{queue.length === 1 ? '' : 's'} marked reviewed
                {queue.length - reviewed.size > 0 && ` · ${queue.length - reviewed.size} skipped (still due)`}
              </p>
            )}
            <div className="flex gap-2 mt-2">
              {queue.length > 0 && <Button variant="outline" onClick={() => setIndex(0)}>Back to the start</Button>}
              <Button onClick={onClose}>Close</Button>
            </div>
          </div>
        ) : (
          <ReviewCard
            key={projectId}
            projectId={projectId}
            isFirst={index === 0}
            flushRef={flushCard}
            onMove={step => setIndex(i => Math.max(0, i + step))}
            onReviewed={() => { setReviewed(prev => new Set(prev).add(projectId)); setIndex(i => i + 1) }}
            onChanged={onChanged}
            onOpenProject={id => { close(); onOpenProject(id) }}
            productAreas={productAreas}
            priorities={priorities}
            projectStatuses={projectStatuses}
            quietAfter={quietAfter}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

const failed = (what: string) => (err: unknown) => toast.error(`${what}: ${err instanceof Error ? err.message : String(err)}`)

/** One project in the review. Keyed by project, so every card starts fresh. */
function ReviewCard({ projectId, isFirst, flushRef, onMove, onReviewed, onChanged, onOpenProject, productAreas, priorities, projectStatuses, quietAfter }: {
  projectId: number
  isFirst: boolean
  flushRef: React.MutableRefObject<() => Promise<void>>
  onMove: (step: 1 | -1) => void
  onReviewed: () => void
  onChanged: () => void
  onOpenProject: (id: number) => void
  productAreas: DropdownOption[]
  priorities: DropdownOption[]
  projectStatuses: DropdownOption[]
  quietAfter: number
}) {
  const [card, setCard] = useState<Card | null>(null)
  const [statusDraft, setStatusDraft] = useState<string | null>(null)
  const [logDraft, setLogDraft] = useState('')
  const [taskDraft, setTaskDraft] = useState('')
  const [taskDue, setTaskDue] = useState('')
  const [editingTask, setEditingTask] = useState<Task | null>(null)
  const [busy, setBusy] = useState(false)
  const [now] = useState(Date.now)

  const fetchCard = useCallback(async (): Promise<Card | null> => {
    const [project, logs, tasks, linkedNotes] = await Promise.all([getProjectById(projectId), getWorkLogByProject(projectId), getTasksByProject(projectId), getLinkedNoteTimes(projectId)])
    return project ? { project, logs, tasks, linkedNotes } : null
  }, [projectId])
  /** Re-read after a change made from this card. */
  const loadCard = async () => setCard(await fetchCard())

  useEffect(() => {
    let live = true
    fetchCard().then(c => { if (live) setCard(c) }).catch(failed('Could not load the project'))
    return () => { live = false }
  }, [fetchCard])

  /** Saves the status comment if it was changed. */
  const saveStatus = async () => {
    if (!card || statusDraft === null || statusDraft.trim() === card.project.latestStatus.trim()) return
    const text = statusDraft.trim()
    await updateProject({ id: card.project.id, latestStatus: text })
    setCard(c => c && { ...c, project: { ...c.project, latestStatus: text } })
    onChanged()
  }
  useEffect(() => { flushRef.current = saveStatus })

  const setRag = (rag: RagStatus) => {
    if (!card) return
    updateProject({ id: card.project.id, ragStatus: rag })
      .then(() => { setCard(c => c && { ...c, project: { ...c.project, ragStatus: rag } }); onChanged() })
      .catch(failed('Could not change RAG'))
  }

  const addLog = async () => {
    if (!card || !logDraft.trim()) return
    try {
      await addWorkLogEntry(card.project.id, logDraft.trim())
      setLogDraft('')
      await loadCard()
      onChanged()
    } catch (err) { failed('Could not add the log entry')(err) }
  }

  const addTask = async () => {
    if (!card || !taskDraft.trim()) return
    try {
      await createTask({ projectId: card.project.id, title: taskDraft.trim(), dueDate: taskDue || null })
      window.dispatchEvent(new Event('myworker:task-saved'))
      setTaskDraft('')
      setTaskDue('')
      await loadCard()
      onChanged()
    } catch (err) { failed('Could not add the task')(err) }
  }

  const move = async (step: 1 | -1) => {
    try { await saveStatus() } catch (err) { failed('Could not save the status')(err); return }
    onMove(step)
  }

  const markReviewed = async () => {
    if (!card || busy) return
    setBusy(true)
    try {
      await saveStatus()
      await markProjectReviewed(card.project.id)
      onChanged()
      onReviewed()
    } catch (err) {
      failed('Could not mark it reviewed')(err)
      setBusy(false)
    }
  }

  /** Snooze and move on; it isn't counted as reviewed. */
  const snooze = async (until: string) => {
    if (!card || busy) return
    try {
      await saveStatus()
      await setProjectSnooze(card.project.id, until)
      toast.success(`${snoozeLabel(until)}: ${card.project.workItem}`)
      onChanged()
      onMove(1)
    } catch (err) { failed('Could not snooze')(err) }
  }

  const p = card?.project
  const openTasks = (card?.tasks ?? []).filter(t => t.status !== 'done')
  const reasons = card ? attentionReasons(card.project, indexActivity(card.tasks, card.logs, card.linkedNotes), localToday(), now, quietAfter) : []
  const area = productAreas.find(a => a.id === p?.productAreaId)
  const priority = priorities.find(o => o.id === p?.priorityId)
  const status = projectStatuses.find(o => o.id === p?.statusId)

  return (
    <>
      <div className="flex-1 min-h-0 flex flex-col"
        onKeyDown={e => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); markReviewed() }
        }}>
        {!card || !p ? (
          <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground">Loading…</div>
        ) : (
          <div className="flex-1 min-h-0 grid grid-cols-[3fr_2fr] divide-x">
            {/* Left: the project, its status and log */}
            <div className="min-h-0 overflow-y-auto px-6 py-4 space-y-4">
              <div className="space-y-2">
                <div className="flex items-start gap-2">
                  <h2 className="text-xl font-semibold leading-tight flex-1">{p.workItem}</h2>
                  <Button variant="ghost" size="sm" className="h-7 text-xs shrink-0" onClick={() => onOpenProject(p.id)}>
                    Open <ExternalLink className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <RagPicker value={p.ragStatus} onChange={setRag} />
                  {status && (
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${pillClass(status.color)}`}>
                      {status.color && <span className={`w-1.5 h-1.5 rounded-full ${dotOnPillClass(status.color)}`} />}{status.label}
                    </span>
                  )}
                  {priority && (
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${pillClass(priority.color)}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${dotOnPillClass(priority.color)}`} />{priority.label}
                    </span>
                  )}
                  <span className="text-muted-foreground">{area?.label ?? 'No area'}</span>
                  {p.dueDate && <span className={dueDateTextClass(p.dueDate)}>Due {fmtDate(p.dueDate)}</span>}
                  {p.reviewedAt && <span className="text-muted-foreground">· Last reviewed {daysSince(p.reviewedAt, now)}d ago</span>}
                </div>
                {reasons.length > 0 && (
                  <div className="flex gap-1.5 flex-wrap">
                    {reasons.map(r => <ReasonChip key={r.kind} label={reasonLabel(r)} tone={reasonTone(r)} detail={reasonDetail(r, quietAfter)} />)}
                  </div>
                )}
              </div>

              {/* Project focus — filled in here when missing, so the review fixes it */}
              <div className="grid grid-cols-2 gap-3">
                {([['outcome', 'Outcome', 'The result this project delivers'], ['businessValue', 'Business value', 'Why it matters to the business']] as const).map(([key, label, placeholder]) => (
                  <div key={key} className="space-y-1">
                    <label htmlFor={`review-${key}`} className="text-xs font-medium text-muted-foreground">{label}</label>
                    <Input
                      key={`${p.id}-${key}`}
                      id={`review-${key}`}
                      defaultValue={p[key]}
                      placeholder={placeholder}
                      className={`h-8 text-sm ${p[key] ? '' : 'border-amber-400/70 bg-amber-500/5'}`}
                      onBlur={e => {
                        const text = e.target.value.trim()
                        if (text === p[key]) return
                        updateProject({ id: p.id, [key]: text })
                          .then(() => setCard(c => c && { ...c, project: { ...c.project, [key]: text } }))
                          .catch(failed(`Could not save the ${label.toLowerCase()}`))
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="space-y-1">
                <label htmlFor="review-status" className="text-xs font-medium text-muted-foreground">Status comment</label>
                <textarea id="review-status" rows={3} value={statusDraft ?? p.latestStatus}
                  onChange={e => setStatusDraft(e.target.value)}
                  onBlur={() => saveStatus().catch(failed('Could not save the status'))}
                  placeholder="Where things stand"
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-y outline-none focus-visible:ring-2 focus-visible:ring-ring/50" />
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">Work log</p>
                <div className="flex gap-2">
                  <Input value={logDraft} onChange={e => setLogDraft(e.target.value)} placeholder="Add a log entry…" className="h-8 text-sm"
                    onKeyDown={e => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); addLog() } }} />
                  <Button size="sm" variant="outline" className="h-8" disabled={!logDraft.trim()} onClick={addLog}>Add</Button>
                </div>
                {card.logs.length === 0
                  ? <p className="text-xs text-muted-foreground italic">No entries yet.</p>
                  : (
                    <ul className="space-y-3">
                      {card.logs.slice(0, 4).map(e => (
                        <li key={e.id} className="text-sm">
                          <p className="text-xs font-medium text-muted-foreground">{fmtDate(e.createdAt.slice(0, 10))}</p>
                          <WikiLinkContent>{e.note}</WikiLinkContent>
                        </li>
                      ))}
                    </ul>
                  )}
              </div>
            </div>

            {/* Right: open tasks */}
            <div className="min-h-0 overflow-y-auto px-5 py-4 space-y-3">
              <p className="text-xs font-medium text-muted-foreground">Open tasks ({openTasks.length})</p>
              {openTasks.length === 0
                ? <p className="text-xs text-amber-700 dark:text-amber-400">No next task. Add one below so this project doesn't stall.</p>
                : (
                  <ul className="space-y-1">
                    {openTasks.map(t => (
                      <li key={t.id}>
                        <button type="button" onClick={() => setEditingTask(t)}
                          className="w-full flex items-start gap-2 rounded px-1.5 py-1 text-left text-sm hover:bg-accent/60">
                          {t.status === 'in_progress'
                            ? <CircleDot className="h-3.5 w-3.5 mt-0.5 shrink-0 text-blue-600 dark:text-blue-400" />
                            : <Circle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-muted-foreground" />}
                          <span className="flex-1 min-w-0">
                            {t.title}
                            <WaitingChip task={t} className="ml-1.5 align-middle" />
                          </span>
                          {t.dueDate && <span className={cn('text-xs shrink-0', dueDateTextClass(t.dueDate))}>{fmtDate(t.dueDate)}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              <div className="space-y-1.5 pt-1">
                <Input value={taskDraft} onChange={e => setTaskDraft(e.target.value)} placeholder="Add a next task…" className="h-8 text-sm"
                  onKeyDown={e => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); addTask() } }} />
                <div className="flex gap-2">
                  {/* The app's picker, not a native date field: Edge shows today in an empty one, which looks set but isn't */}
                  <DatePickerButton value={taskDue} onChange={setTaskDue} placeholder="No due date" className="h-8 flex-1 text-xs px-2.5" />
                  <Button size="sm" variant="outline" className="h-8" disabled={!taskDraft.trim()} onClick={addTask}>
                    <Plus className="h-3.5 w-3.5" /> Add task
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Footer: move through the queue */}
        <div className="flex items-center gap-2 px-6 py-3 border-t shrink-0">
          <Button variant="ghost" size="sm" disabled={isFirst} onClick={() => move(-1)}>
            <ArrowLeft className="h-4 w-4" /> Back
          </Button>
          <span className="text-xs text-muted-foreground ml-2">⌘ Enter marks reviewed</span>
          <div className="ml-auto flex gap-2">
            <SnoozeMenu onSnooze={snooze} side="top" className="h-8 px-3" />
            <Button variant="outline" size="sm" onClick={() => move(1)}>Skip</Button>
            <Button size="sm" disabled={!card || busy} onClick={markReviewed}>
              <CheckCircle2 className="h-4 w-4" /> Reviewed &amp; next <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Outside the card, so its own ⌘ Enter doesn't also mark the project reviewed */}
      <TaskModal
        task={editingTask}
        open={!!editingTask}
        onClose={() => setEditingTask(null)}
        onSaved={() => {
          setEditingTask(null)
          loadCard().catch(failed('Could not reload the project'))
          onChanged()
        }}
      />
    </>
  )
}

export function ReasonChip({ label, tone, detail }: { label: string; tone: 'red' | 'amber'; detail?: string }) {
  return (
    <span title={detail} className={cn('inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap', detail && 'cursor-help',
      tone === 'red'
        ? 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-400'
        : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-400')}>
      {label}
    </span>
  )
}
