/**
 * AreaCoverage — one card per area showing how much of it has been reviewed
 * this cycle and how many of its projects need attention. Click a card to
 * filter the Dashboard to that area; "Review" starts a review of just that area.
 */

import type { DropdownOption } from '@/types'
import type { ProjectReviewRow } from '@/lib/projectReview'
import { dotClass } from '@/lib/colors'
import { cn } from '@/lib/utils'

/** Area filter value: the area id as text, or '' for projects with no area (as the Dashboard filters use). */
export type AreaKey = string

interface AreaStats { key: AreaKey; label: string; color: string; total: number; reviewed: number; attention: number; snoozed: number }

export function AreaCoverage({ rows, productAreas, selected, onSelect, onReview }: {
  rows: ProjectReviewRow[]
  productAreas: DropdownOption[]
  selected: AreaKey[]
  onSelect: (key: AreaKey) => void
  onReview: (key: AreaKey) => void
}) {
  const stats = new Map<AreaKey, AreaStats>()
  const entry = (key: AreaKey) => {
    let s = stats.get(key)
    if (!s) {
      const area = productAreas.find(a => String(a.id) === key)
      s = { key, label: area?.label ?? 'No area', color: area?.color ?? '', total: 0, reviewed: 0, attention: 0, snoozed: 0 }
      stats.set(key, s)
    }
    return s
  }
  for (const r of rows) {
    const s = entry(String(r.project.productAreaId ?? ''))
    // Snoozed projects are counted apart, not as reviewed or due
    if (r.snoozed) { s.snoozed++; continue }
    s.total++
    if (!r.reviewDue) s.reviewed++
    if (r.reasons.length > 0) s.attention++
  }
  // Areas in their Settings order, "No area" last
  const order = (key: AreaKey) => key === '' ? Infinity : productAreas.findIndex(a => String(a.id) === key)
  const list = [...stats.values()].sort((a, b) => order(a.key) - order(b.key))
  if (list.length === 0) return null

  return (
    <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
      {list.map(s => {
        const pct = s.total ? Math.round(s.reviewed / s.total * 100) : 100
        const isSelected = selected.length === 1 && selected[0] === s.key
        const allDone = s.reviewed === s.total
        return (
          <div key={s.key} role="button" tabIndex={0}
            onClick={() => onSelect(s.key)}
            onKeyDown={e => { if (e.key === 'Enter') onSelect(s.key) }}
            title={isSelected ? 'Show all areas' : `Show only ${s.label}`}
            className={cn('rounded-lg border px-3 py-2 space-y-1.5 cursor-pointer transition-colors hover:bg-accent/40',
              isSelected ? 'ring-2 ring-primary/50 bg-primary/5' : 'bg-background')}>
            <div className="flex items-center gap-1.5">
              {s.color && <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass(s.color)}`} />}
              <span className="text-sm font-medium truncate flex-1">{s.label}</span>
              {!allDone && (
                <button type="button"
                  onClick={e => { e.stopPropagation(); onReview(s.key) }}
                  className="text-[11px] font-medium text-primary hover:underline shrink-0">
                  Review
                </button>
              )}
            </div>
            <div className="h-1.5 rounded-full bg-muted overflow-hidden">
              <div className={cn('h-full transition-all', allDone ? 'bg-green-500' : 'bg-primary')} style={{ width: `${pct}%` }} />
            </div>
            <div className="flex items-center text-[11px] text-muted-foreground tabular-nums">
              <span>{s.reviewed}/{s.total} reviewed{s.snoozed > 0 && ` · ${s.snoozed} snoozed`}</span>
              {s.attention > 0
                ? <span className="ml-auto text-amber-700 dark:text-amber-400 font-medium">{s.attention} need{s.attention === 1 ? 's' : ''} attention</span>
                : <span className="ml-auto">all clear</span>}
            </div>
          </div>
        )
      })}
    </div>
  )
}
