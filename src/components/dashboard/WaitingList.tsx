/**
 * WaitingList — Dashboard → Needs attention: every open task waiting on
 * someone else, in chase order (due follow-ups first). "Got it" ends the wait;
 * +3 days / +1 week push the follow-up when the answer is still coming.
 */

import { Check, Hourglass } from 'lucide-react'
import type { Task } from '@/types'
import { byFollowUp, followUpState } from '@/lib/waiting'
import { cn, fmtDate, localToday } from '@/lib/utils'
import { addDays } from '@/lib/calendarLoad'

/** Push a follow-up from its current date, or from today once that has passed — never earlier. */
const pushed = (t: Task, days: number, today: string) =>
  addDays(t.followUpDate && t.followUpDate > today ? t.followUpDate : today, days)

export function WaitingList({ tasks, whereLabel, onOpen, onUpdate }: {
  /** Open tasks that are waiting on someone */
  tasks: Task[]
  /** Project or area name for a task */
  whereLabel: (t: Task) => string
  onOpen: (t: Task) => void
  onUpdate: (t: Task, patch: { waitingOn?: string; followUpDate?: string | null }, done: string) => void
}) {
  if (tasks.length === 0) return null
  const today = localToday()
  const sorted = [...tasks].sort(byFollowUp)
  const due = sorted.filter(t => { const s = followUpState(t, today); return s === 'today' || s === 'overdue' }).length
  const action = 'h-6 px-2 rounded-md border text-xs whitespace-nowrap hover:bg-accent transition-colors'

  return (
    <section className="space-y-1.5">
      <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <Hourglass className="h-3.5 w-3.5" /> Waiting on others ({tasks.length})
        {due > 0 && <span className="normal-case tracking-normal font-medium text-amber-700 dark:text-amber-400">· {due} to chase</span>}
      </h2>
      <ul className="divide-y border rounded-lg bg-background">
        {sorted.map(t => {
          const state = followUpState(t, today)
          return (
            <li key={t.id} className="flex items-center gap-3 px-3 py-1.5">
              <span className="text-sm font-medium whitespace-nowrap w-36 truncate" title={t.waitingOn}>{t.waitingOn}</span>
              <button type="button" onClick={() => onOpen(t)} className="text-sm text-left truncate min-w-0 hover:underline underline-offset-2" title={t.title}>
                {t.title}
              </button>
              <span className="text-[11px] text-muted-foreground truncate shrink min-w-0">{whereLabel(t)}</span>
              <span className={cn('ml-auto text-xs whitespace-nowrap',
                state === 'overdue' ? 'text-red-700 dark:text-red-400 font-medium'
                  : state === 'today' ? 'text-amber-700 dark:text-amber-400 font-medium'
                    : 'text-muted-foreground')}>
                {t.followUpDate ? (state === 'today' ? 'Follow up today' : `Follow up ${fmtDate(t.followUpDate)}`) : 'No follow-up date'}
              </span>
              <div className="flex gap-1 shrink-0">
                <button type="button" className={action} title="Push the follow-up 3 days"
                  onClick={() => { const d = pushed(t, 3, today); onUpdate(t, { followUpDate: d }, `Follow-up moved to ${fmtDate(d)}`) }}>+3d</button>
                <button type="button" className={action} title="Push the follow-up a week"
                  onClick={() => { const d = pushed(t, 7, today); onUpdate(t, { followUpDate: d }, `Follow-up moved to ${fmtDate(d)}`) }}>+1w</button>
                <button type="button" className={cn(action, 'inline-flex items-center gap-1')} title="Stop waiting (the task stays open)"
                  onClick={() => onUpdate(t, { waitingOn: '', followUpDate: null }, `No longer waiting on ${t.waitingOn}`)}>
                  <Check className="h-3.5 w-3.5" /> Got it
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
