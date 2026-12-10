/**
 * ProjectMetrics — one compact line of metric totals for a project ("1,240
 * participants impacted · $85,000 money saved"), with what was added this week.
 * Click a total to see and remove its entries; "+ Metric" records a new number.
 *
 * MetricForm is also used from a work log entry ("Add metric").
 */

import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { addMetric, deleteMetric, getMetricLabels } from '@/db/metrics'
import {
  METRIC_LABEL_SUGGESTIONS, METRIC_UNITS, formatMetricChange, formatMetricValue, metricKey, summarizeMetrics,
} from '@/lib/metrics'
import { weekStart } from '@/lib/weeklyUpdate'
import { ENTITY_ICONS } from '@/lib/icons'
import { fmtDate, localToday } from '@/lib/utils'
import type { ProjectMetric } from '@/types'
import { loadFailed } from '@/lib/loadFailed'

interface FormProps {
  projectId: number
  /** The work log entry this number comes from */
  workLogId?: number | null
  /** Prefill the note (e.g. from the work log entry) */
  initialNote?: string
  onSaved: () => void
  onCancel?: () => void
}

export function MetricForm({ projectId, workLogId = null, initialNote = '', onSaved, onCancel }: FormProps) {
  const [value, setValue] = useState('')
  const [label, setLabel] = useState('')
  const [unit, setUnit] = useState('')
  const [date, setDate] = useState(localToday())
  const [note, setNote] = useState(initialNote)
  const [known, setKnown] = useState<{ label: string; unit: string }[]>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => { getMetricLabels().then(setKnown).catch(loadFailed('metric names')) }, [])

  const labels = [...known.map(k => k.label),
    ...METRIC_LABEL_SUGGESTIONS.filter(s => !known.some(k => metricKey(k.label) === metricKey(s)))]

  // Picking a label already in use brings its unit along
  const chooseLabel = (text: string) => {
    setLabel(text)
    const match = known.find(k => metricKey(k.label) === metricKey(text))
    if (match) setUnit(match.unit)
  }

  const number = Number(value.replace(/[,$\s]/g, ''))
  const valid = value.trim() !== '' && Number.isFinite(number) && label.trim() !== '' && !!date

  const save = async () => {
    if (!valid) return
    setSaving(true)
    try {
      await addMetric({ projectId, label, unit, value: number, date, note, workLogId })
      toast.success(`Recorded ${formatMetricChange(number, unit)} ${label.trim()}`)
      onSaved()
    } catch (err) {
      toast.error(`Failed to save metric: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className="space-y-2 text-sm"
      onSubmit={e => { e.preventDefault(); save() }}
      onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); save() } }}
    >
      <div className="font-medium">Record a metric</div>
      <div className="flex gap-2">
        <Input
          autoFocus inputMode="decimal" value={value} onChange={e => setValue(e.target.value)}
          placeholder="25" className="h-8 w-24" aria-label="Number"
        />
        <Input
          list="metric-label-suggestions" value={label} onChange={e => chooseLabel(e.target.value)}
          placeholder="Participants impacted" className="h-8 flex-1" aria-label="What was counted"
        />
        <datalist id="metric-label-suggestions">
          {labels.map(l => <option key={l} value={l} />)}
        </datalist>
      </div>
      <div className="flex gap-2">
        <Input
          list="metric-unit-suggestions" value={unit} onChange={e => setUnit(e.target.value)}
          placeholder="Unit ($, %, hrs)" className="h-8 w-32" aria-label="Unit"
        />
        <datalist id="metric-unit-suggestions">
          {METRIC_UNITS.filter(Boolean).map(u => <option key={u} value={u} />)}
        </datalist>
        <Input type="date" value={date} onChange={e => setDate(e.target.value)} className="h-8 flex-1" aria-label="Date" />
      </div>
      <Input value={note} onChange={e => setNote(e.target.value)} placeholder="Note (optional)" className="h-8" aria-label="Note" />
      <div className="flex items-center justify-end gap-2 pt-1">
        {onCancel && <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" size="sm" disabled={!valid || saving}>{saving ? 'Saving…' : 'Add'}</Button>
      </div>
    </form>
  )
}

interface Props {
  projectId: number
  metrics: ProjectMetric[]
  onChanged: () => void
}

export function ProjectMetrics({ projectId, metrics, onChanged }: Props) {
  const [adding, setAdding] = useState(false)
  const summaries = summarizeMetrics(metrics, weekStart(localToday()))

  const remove = async (m: ProjectMetric) => {
    try {
      await deleteMetric(m.id)
      toast.success('Metric moved to the Trash')
      onChanged()
    } catch (err) {
      toast.error(`Failed to delete metric: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return (
    <div className="flex items-center gap-1.5 flex-wrap text-xs border rounded-lg px-2.5 py-1.5">
      <ENTITY_ICONS.metric className="h-3.5 w-3.5 text-muted-foreground shrink-0" aria-label="Metrics" />
      {summaries.length === 0 && (
        <span className="text-muted-foreground italic">No metrics yet — turn the work into numbers</span>
      )}
      {summaries.map(s => {
        const entries = metrics.filter(m => metricKey(m.label) === metricKey(s.label))
        return (
          <Popover key={metricKey(s.label)}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="inline-flex items-baseline gap-1 rounded-full border px-2 py-0.5 hover:bg-accent transition-colors"
                title={`${s.count} entr${s.count === 1 ? 'y' : 'ies'} — click to see them`}
              >
                <span className="font-semibold text-foreground">{formatMetricValue(s.total, s.unit)}</span>
                <span className="text-muted-foreground">{s.label}</span>
                {s.change !== 0 && (
                  <span className="text-green-600 dark:text-green-400" title="This week">{formatMetricChange(s.change, s.unit)}</span>
                )}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-80 p-2" align="start">
              <div className="text-sm font-medium mb-1">{s.label}</div>
              <ul className="max-h-64 overflow-y-auto divide-y text-xs">
                {entries.map(m => (
                  <li key={m.id} className="group flex items-start gap-2 py-1.5">
                    <span className="w-16 shrink-0 text-muted-foreground">{fmtDate(m.date)}</span>
                    <span className="w-16 shrink-0 font-medium">{formatMetricChange(m.value, m.unit)}</span>
                    <span className="flex-1 min-w-0 text-muted-foreground break-words">{m.note}</span>
                    <button
                      type="button" onClick={() => remove(m)} title="Delete this entry"
                      className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-opacity"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>
        )
      })}
      <Popover open={adding} onOpenChange={setAdding}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center gap-0.5 rounded-full border border-dashed px-2 py-0.5 text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
            title="Record a number for this project"
          >
            <Plus className="h-3 w-3" /> Metric
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-3" align="start">
          <MetricForm
            projectId={projectId}
            onSaved={() => { setAdding(false); onChanged() }}
            onCancel={() => setAdding(false)}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}
