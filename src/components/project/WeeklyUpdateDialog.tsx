/**
 * WeeklyUpdateDialog — drafts a project's weekly update (problem, why it
 * matters, what changed, what's next) from its data; the user edits it, then
 * copies it and/or saves it to the work log, which marks this week's update done.
 */

import { useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { saveWeeklyUpdate, updateProject } from '@/db/projects'
import {
  WEEKLY_QUESTIONS, changesSince, draftWeeklyUpdate, formatWeeklyUpdate, type WeeklyAnswers,
} from '@/lib/weeklyUpdate'
import { fmtDate, utcTimestampToLocalDate } from '@/lib/utils'
import type { Project, ProjectMetric, Task, WorkLogEntry } from '@/types'

/** Mount it only while open: the draft is made when it mounts. */
interface Props {
  project: Project
  tasks: Task[]
  workLog: WorkLogEntry[]
  metrics: ProjectMetric[]
  onClose: () => void
  onSaved: () => void
}

const KEYS = Object.keys(WEEKLY_QUESTIONS) as (keyof WeeklyAnswers)[]

export function WeeklyUpdateDialog({ project, tasks, workLog, metrics, onClose, onSaved }: Props) {
  const [since] = useState(() => changesSince(project, Date.now()))
  const [answers, setAnswers] = useState<WeeklyAnswers>(() => draftWeeklyUpdate({ project, workLog, tasks, metrics, since }))
  const [saving, setSaving] = useState(false)

  const text = () => `${project.workItem}\n\n${formatWeeklyUpdate(answers)}`

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text())
      toast.success('Weekly update copied')
    } catch {
      toast.error('Could not copy to the clipboard')
    }
  }

  const save = async (alsoCopy: boolean) => {
    setSaving(true)
    try {
      if (alsoCopy) await copy()
      await saveWeeklyUpdate(project.id, formatWeeklyUpdate(answers))
      toast.success('Weekly update saved to the work log')
      onSaved()
      onClose()
    } catch (err) {
      toast.error(`Failed to save weekly update: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setSaving(false)
    }
  }

  const sinceDay = utcTimestampToLocalDate(since)

  return (
    <Dialog open onOpenChange={v => { if (!v) onClose() }}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto" onInteractOutside={e => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Weekly update — {project.workItem}</DialogTitle>
          <DialogDescription>
            Drafted from the project's Outcome, Business Value and everything since{' '}
            {project.weeklyUpdateAt ? 'the last update' : 'a week ago'}{sinceDay ? ` (${fmtDate(sinceDay)})` : ''}. Edit before sending.
          </DialogDescription>
        </DialogHeader>

        <div
          className="space-y-3"
          onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); save(true) } }}
        >
          {KEYS.map(key => (
            <div key={key} className="space-y-1">
              <label htmlFor={`weekly-${key}`} className="text-sm font-medium">{WEEKLY_QUESTIONS[key]}</label>
              <textarea
                id={`weekly-${key}`}
                spellCheck
                value={answers[key]}
                onChange={e => setAnswers(a => ({ ...a, [key]: e.target.value }))}
                rows={key === 'changed' || key === 'next' ? 5 : 2}
                placeholder={
                  key === 'problem' ? 'Add an Outcome to the project to fill this in every week'
                    : key === 'why' ? 'Add a Business Value to the project to fill this in every week'
                      : ''}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-y"
              />
            </div>
          ))}
          <label className="flex items-center gap-2 text-sm cursor-pointer w-fit">
            <Checkbox
              checked={project.weeklyUpdate}
              onCheckedChange={async v => {
                await updateProject({ id: project.id, weeklyUpdate: v === true })
                onSaved()
              }}
            />
            Remind me each week (Dashboard flags it until the week's update is saved)
          </label>
        </div>

        <DialogFooter className="gap-2">
          <p className="text-xs text-muted-foreground mr-auto self-center">⌘/Ctrl+↵ to copy and save</p>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="outline" onClick={copy}>Copy</Button>
          <Button onClick={() => save(true)} disabled={saving}>{saving ? 'Saving…' : 'Copy & save to work log'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
