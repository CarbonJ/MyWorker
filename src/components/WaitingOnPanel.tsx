/**
 * WaitingOnPanel — on a contact: the open tasks you're waiting on them for,
 * soonest follow-up first. Click one to edit it.
 */

import { useEffect, useState } from 'react'
import { Hourglass } from 'lucide-react'
import type { Task } from '@/types'
import { getTasksWaitingOn } from '@/db/tasks'
import { getAllProjects } from '@/db/projects'
import { TaskModal } from '@/components/TaskModal'
import { followUpState } from '@/lib/waiting'
import { cn, fmtDate, localToday } from '@/lib/utils'

export function WaitingOnPanel({ contactName }: { contactName: string }) {
  const [tasks, setTasks] = useState<Task[]>([])
  const [projectNames, setProjectNames] = useState<Map<number, string>>(() => new Map())
  const [editing, setEditing] = useState<Task | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let live = true
    Promise.all([getTasksWaitingOn(contactName), getAllProjects()])
      .then(([t, p]) => { if (live) { setTasks(t); setProjectNames(new Map(p.map(x => [x.id, x.workItem]))) } })
      .catch(err => console.error('[MyWorker] waiting-on tasks', err))
    return () => { live = false }
  }, [contactName, version])

  if (tasks.length === 0) return null
  const today = localToday()

  return (
    <div className="space-y-1">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Hourglass className="h-3.5 w-3.5" /> Waiting on {contactName} ({tasks.length})
      </p>
      <ul className="space-y-0.5">
        {tasks.map(t => {
          const state = followUpState(t, today)
          return (
            <li key={t.id}>
              <button type="button" onClick={() => setEditing(t)}
                className="w-full flex items-center gap-2 rounded px-1.5 py-0.5 text-left text-sm hover:bg-accent/60">
                <span className="truncate">{t.title}</span>
                {t.projectId !== null && (
                  <span className="text-[11px] text-muted-foreground truncate">{projectNames.get(t.projectId)}</span>
                )}
                <span className={cn('ml-auto text-xs whitespace-nowrap',
                  state === 'overdue' ? 'text-red-700 dark:text-red-400 font-medium'
                    : state === 'today' ? 'text-amber-700 dark:text-amber-400 font-medium' : 'text-muted-foreground')}>
                  {t.followUpDate ? `Follow up ${fmtDate(t.followUpDate)}` : ''}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <TaskModal task={editing} open={!!editing} onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); setVersion(v => v + 1) }} />
    </div>
  )
}
