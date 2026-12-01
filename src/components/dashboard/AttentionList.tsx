/**
 * AttentionList — the Dashboard's "Needs attention" view: projects with a
 * concrete reason to look at them, most urgent first, each with why. Status
 * comment and RAG are editable in place; "Mark reviewed" counts toward the
 * review cycle without opening the full review.
 */

import { Check } from 'lucide-react'
import type { DropdownOption, Project, RagStatus } from '@/types'
import type { ProjectReviewRow } from '@/lib/projectReview'
import { daysSince, reasonLabel, reasonTone } from '@/lib/projectReview'
import { RagPicker, StatusCommentEdit } from './InlineEdits'
import { ReasonChip } from './ReviewSession'
import { fmtDate } from '@/lib/utils'

export function AttentionList({ rows, clearCount, productAreas, now, onOpen, onUpdate, onMarkReviewed }: {
  /** Rows with at least one reason, already in order */
  rows: ProjectReviewRow[]
  /** Projects (after filters) with nothing to flag */
  clearCount: number
  productAreas: DropdownOption[]
  /** Date.now() as of page load, for "reviewed Nd ago" */
  now: number
  onOpen: (id: number) => void
  onUpdate: (p: Project, patch: { latestStatus?: string; ragStatus?: RagStatus }) => void
  onMarkReviewed: (p: Project) => void
}) {
  if (rows.length === 0) {
    return (
      <p className="py-10 text-center text-sm text-muted-foreground">
        Nothing needs attention{clearCount > 0 ? ` — all ${clearCount} project${clearCount === 1 ? ' is' : 's are'} on track` : ''}.
      </p>
    )
  }

  return (
    <div className="space-y-1">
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
                {reasons.map(r => <ReasonChip key={r.kind} label={reasonLabel(r)} tone={reasonTone(r)} />)}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {productAreas.find(a => a.id === p.productAreaId)?.label ?? 'No area'}
              </p>
            </div>

            {/* Status comment, editable */}
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground/70 mb-0.5">Status</p>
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
            <div className="flex flex-col items-end gap-1 pt-0.5 w-28">
              {reviewDue ? (
                <button type="button" onClick={() => onMarkReviewed(p)}
                  className="inline-flex items-center gap-1 h-6 px-2 rounded-md border text-xs hover:bg-accent transition-colors">
                  <Check className="h-3.5 w-3.5" /> Mark reviewed
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs text-green-700 dark:text-green-400">
                  <Check className="h-3.5 w-3.5" /> Reviewed
                </span>
              )}
              <span className="text-[10px] text-muted-foreground">
                {p.reviewedAt ? `last ${daysSince(p.reviewedAt, now)}d ago` : 'never reviewed'}
              </span>
            </div>
          </div>
        ))}
      </div>
      {clearCount > 0 && (
        <p className="text-xs text-muted-foreground px-1 pt-1">
          {clearCount} other project{clearCount === 1 ? '' : 's'} on track — see All projects.
        </p>
      )}
    </div>
  )
}
