import { useCallback, useState, type ReactNode } from 'react'
import { TaskModal } from '@/components/TaskModal'
import { useWikiEntities } from '@/hooks/useWikiEntities'
import { taskFromLine, type LineTask } from '@/lib/taskFromLine'
import type { MakeTaskHandler } from '@/tiptap/makeTaskButton'

/**
 * "→ Task" on a checklist line: opens the task form filled in from the line
 * (taskFromLine) and tells the editor whether the task was saved, so it can
 * tick the line off. `source` is the task's notes, e.g. "From [[Vendor meeting]]".
 */
export function useMakeTask(source: string): [MakeTaskHandler, ReactNode] {
  const entities = useWikiEntities()
  const [draft, setDraft] = useState<{ task: LineTask; resolve: (saved: boolean) => void } | null>(null)

  const request = useCallback<MakeTaskHandler>((line, documentText) => new Promise<boolean>(resolve => {
    setDraft({ task: taskFromLine(line, { entities, documentText, source }), resolve })
  }), [entities, source])

  const modal = draft && (
    <TaskModal
      open
      projectId={draft.task.projectId}
      initial={draft.task}
      onSaved={() => {
        draft.resolve(true)
        window.dispatchEvent(new Event('myworker:task-saved'))
      }}
      // After a save this resolves nothing: a promise settles once
      onClose={() => { draft.resolve(false); setDraft(null) }}
    />
  )
  return [request, modal]
}
