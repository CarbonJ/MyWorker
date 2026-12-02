/**
 * WaitingChip — "⏳ Jane · follow up Dec 5" on a task that is waiting on
 * someone. Red once the follow-up is overdue, amber on the day.
 */

import { Hourglass } from 'lucide-react'
import type { Task } from '@/types'
import { followUpState, isWaiting, waitingLabel } from '@/lib/waiting'
import { cn, localToday } from '@/lib/utils'

const TONE = {
  overdue: 'text-red-700 dark:text-red-400 bg-red-500/10 border-red-500/30',
  today: 'text-amber-800 dark:text-amber-400 bg-amber-500/10 border-amber-500/30',
  later: 'text-violet-700 dark:text-violet-300 bg-violet-500/10 border-violet-500/25',
  none: 'text-violet-700 dark:text-violet-300 bg-violet-500/10 border-violet-500/25',
}

export function WaitingChip({ task, className }: { task: Task; className?: string }) {
  if (!isWaiting(task)) return null
  const state = followUpState(task, localToday())
  return (
    <span title={`Waiting on ${waitingLabel(task)}`}
      className={cn('inline-flex items-center gap-1 px-1.5 py-px rounded-full border text-[10px] font-medium whitespace-nowrap max-w-full', TONE[state], className)}>
      <Hourglass className="h-2.5 w-2.5 shrink-0" />
      <span className="truncate">{waitingLabel(task)}</span>
    </span>
  )
}
