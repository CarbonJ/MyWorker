/**
 * AttentionList — the Dashboard's "Needs attention" view: projects with a
 * concrete reason to look at them, most urgent first, each with why. Status
 * comment and RAG are editable in place; "Mark reviewed" counts toward the
 * review cycle without opening the full review. Snoozed projects are listed
 * apart, below, until they wake.
 */

import { useState } from 'react'
import { BellOff, Check, ChevronDown, ChevronRight } from 'lucide-react'
import type { DropdownOption, Project, RagStatus } from '@/types'
import type { ProjectReviewRow } from '@/lib/projectReview'
import { daysSince, reasonDetail, reasonLabel, reasonTone, rowSnoozeLabel } from '@/lib/projectReview'
import { RagPicker, SnoozeMenu, StatusCommentEdit } from './InlineEdits'
import { ReasonChip } from './ReviewSession'
import { fmtDate } from '@/lib/utils'
import { dotClass } from '@/lib/colors'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

export function AttentionList({ rows, snoozedRows, holdStatusLabel, projectStatuses, clearCount, productAreas, now, quietAfter, onOpen, onUpdate, onMarkReviewed, onSnooze }: {
  /** Rows with at least one reason, already in order */
  rows: ProjectReviewRow[]
  /** Snoozed projects (after filters), listed apart */
  snoozedRows: ProjectReviewRow[]
  /** Name of the status marked On hold (for "On hold (status …)") */
  holdStatusLabel: string
  /** For waking an on-hold project by giving it another status */
  projectStatuses: DropdownOption[]
  /** Projects (after filters) with nothing to flag */
  clearCount: number
  productAreas: DropdownOption[]
  /** Date.now() as of page load, for "reviewed Nd ago" */
  now: number
  /** The "Quiet after" days, for explaining a quiet flag */
  quietAfter: number
  onOpen: (id: number) => void
  onUpdate: (p: Project, patch: { latestStatus?: string; ragStatus?: RagStatus; statusId?: number | null }) => void
  onMarkReviewed: (p: Project) => void
  /** Snooze until a date, or wake (null) */
  onSnooze: (p: Project, until: string | null) => void
}) {
  const [showSnoozed, setShowSnoozed] = useState(false)

  return (
    <div className="space-y-1">
      {rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          Nothing needs attention{clearCount > 0 ? ` — all ${clearCount} project${clearCount === 1 ? ' is' : 's are'} on track` : ''}.
        </p>
      ) : (
        <div className="divide-y border rounded-lg bg-background">
          {rows.map(({ project: p, reasons, reviewDue, lastLog }) => (
            <div key={p.id} className="grid grid-cols-[minmax(180px,1.1fr)_minmax(200px,1.4fr)_minmax(160px,1fr)_auto] gap-4 px-3 py-2 items-start hover:bg-accent/30">
              {/* Project and why it's here */}
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 min-w-0">
                  <RagPicker value={p.ragStatus} onChange={rag => onUpdate(p, { ragStatus: rag })} />
                  <button type="button" onClick={() => onOpen(p.id)}
                    className="text-sm font-medium text-primary hover:underline underline-offset-2 truncate text-left">
                    {p.workItem}
                  </button>
                </div>
                <div className="flex gap-1 flex-wrap">
                  {reasons.map(r => <ReasonChip key={r.kind} label={reasonLabel(r)} tone={reasonTone(r)} detail={reasonDetail(r, quietAfter)} />)}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {productAreas.find(a => a.id === p.productAreaId)?.label ?? 'No area'}
                </p>
              </div>

              {/* Status comment, editable */}
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground/70 mb-0.5">
                  Status{p.statusUpdatedAt && <span className="normal-case tracking-normal"> · updated {daysSince(p.statusUpdatedAt, now)}d ago</span>}
                </p>
                <StatusCommentEdit value={p.latestStatus} onSave={text => onUpdate(p, { latestStatus: text })} />
              </div>

              {/* Latest work log line */}
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground/70 mb-0.5">Last update</p>
                {lastLog ? (
                  <p className="text-xs text-muted-foreground line-clamp-2">
                    <span className="font-medium mr-1.5">{fmtDate(lastLog.createdAt.slice(0, 10))}</span>{lastLog.note}
                  </p>
                ) : <p className="text-xs text-muted-foreground/60 italic">None</p>}
              </div>

              {/* Review state */}
              <div className="flex flex-col items-end gap-1 pt-0.5 shrink-0">
                {reviewDue ? (
                  <button type="button" onClick={() => onMarkReviewed(p)}
                    className="inline-flex items-center gap-1 h-6 px-2 rounded-md border text-xs whitespace-nowrap hover:bg-accent transition-colors">
                    <Check className="h-3.5 w-3.5" /> Mark reviewed
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs whitespace-nowrap text-green-700 dark:text-green-400">
                    <Check className="h-3.5 w-3.5" /> Reviewed
                  </span>
                )}
                <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                  {p.reviewedAt ? `last ${daysSince(p.reviewedAt, now)}d ago` : 'never reviewed'}
                </span>
                <SnoozeMenu onSnooze={until => onSnooze(p, until)} className="-mr-2" />
              </div>
            </div>
          ))}
        </div>
      )}
      {rows.length > 0 && clearCount > 0 && (
        <p className="text-xs text-muted-foreground px-1 pt-1">
          {clearCount} other project{clearCount === 1 ? '' : 's'} on track — see All projects.
        </p>
      )}

      {/* Snoozed: out of the way, but never out of sight */}
      {snoozedRows.length > 0 && (
        <div className="pt-3">
          <button type="button" onClick={() => setShowSnoozed(v => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
            <ChevronRight className={`h-3.5 w-3.5 transition-transform ${showSnoozed ? 'rotate-90' : ''}`} />
            <BellOff className="h-3.5 w-3.5" /> Snoozed ({snoozedRows.length})
          </button>
          {showSnoozed && (
            <ul className="mt-1.5 divide-y border rounded-lg bg-background">
              {snoozedRows.map(row => { const { project: p, reasons } = row; return (
                <li key={p.id} className="flex items-center gap-3 px-3 py-1.5">
                  <button type="button" onClick={() => onOpen(p.id)}
                    className="text-sm text-primary hover:underline underline-offset-2 truncate text-left min-w-0">
                    {p.workItem}
                  </button>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">{rowSnoozeLabel(row, holdStatusLabel)}</span>
                  {reasons.length > 0 && (
                    <span className="text-[11px] text-muted-foreground/80 truncate">· {reasons.map(reasonLabel).join(', ')}</span>
                  )}
                  {row.heldByStatus ? (
                    <WakeByStatus statuses={projectStatuses.filter(s => !s.isHold)} onPick={id => onUpdate(p, { statusId: id })} />
                  ) : (
                    <button type="button" onClick={() => onSnooze(p, null)}
                      className="ml-auto h-6 px-2 rounded-md border text-xs whitespace-nowrap hover:bg-accent transition-colors">
                      Wake now
                    </button>
                  )}
                </li>
              ) })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

/** "Change status…": pick another status, which ends the On hold. */
function WakeByStatus({ statuses, onPick }: { statuses: DropdownOption[]; onPick: (statusId: number) => void }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" title="Give it another status to wake it"
          className="ml-auto inline-flex items-center gap-1 h-6 px-2 rounded-md border text-xs whitespace-nowrap hover:bg-accent transition-colors">
          Change status <ChevronDown className="h-3 w-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-48 p-1" align="end">
        {statuses.length === 0
          ? <p className="px-2 py-1 text-xs text-muted-foreground">No other statuses</p>
          : statuses.map(s => (
            <button key={s.id} type="button" onClick={() => onPick(s.id)}
              className="w-full flex items-center gap-2 px-2 py-1 rounded text-left text-xs hover:bg-accent">
              <span className={`w-2 h-2 rounded-full shrink-0 ${s.color ? dotClass(s.color) : 'bg-muted-foreground/40'}`} />
              {s.label}
            </button>
          ))}
      </PopoverContent>
    </Popover>
  )
}
