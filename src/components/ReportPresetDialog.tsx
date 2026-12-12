import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { toast } from 'sonner'
import type { DropdownOption, RagStatus, ReportPreset } from '@/types'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FilterChip } from '@/components/FilterChip'
import { WikiLinkContent } from '@/components/WikiLinkContent'
import {
  buildReportMarkdown, DEFAULT_FIELDS, NO_FILTERS, parseFields, parseFilters, reportProjects, REPORT_FIELDS,
  type ReportData, type ReportField, type ReportFilters,
} from '@/lib/report'
import { RAG_ORDER } from '@/lib/reportTemplate'
import { localToday } from '@/lib/utils'
import { createReportPreset, deleteReportPreset, updateReportPreset } from '@/db/reports'

interface Props {
  open: boolean
  /** The preset to edit; null for a new one. */
  preset: ReportPreset | null
  data: ReportData
  onClose: () => void
  onSaved: () => void
}

type ExcludeKey = 'excludedArea' | 'excludedStatus' | 'excludedPriority'

function toggled<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter(x => x !== v) : [...list, v]
}

export function ReportPresetDialog({ open, preset, data, onClose, onSaved }: Props) {
  return (
    <Dialog open={open} onOpenChange={v => { if (!v) onClose() }}>
      {/* Mounted per opening, so the form starts from the preset each time */}
      {open && <PresetForm key={preset?.id ?? 'new'} preset={preset} data={data} onClose={onClose} onSaved={onSaved} />}
    </Dialog>
  )
}

function PresetForm({ preset, data, onClose, onSaved }: Omit<Props, 'open'>) {
  const [name, setName] = useState(preset?.name ?? 'Weekly report')
  const [fields, setFields] = useState<ReportField[]>(() => preset ? parseFields(preset.fields) : [...DEFAULT_FIELDS])
  const [filters, setFilters] = useState<ReportFilters>(() => preset ? parseFilters(preset.filters) : NO_FILTERS)
  const [intro, setIntro] = useState(preset?.intro ?? '')
  const [outro, setOutro] = useState(preset?.outro ?? '')
  const [confirmDelete, setConfirmDelete] = useState(false)

  // Included fields in report order, then the rest in picker order
  const rows = [
    ...fields.map(key => ({ key, on: true })),
    ...REPORT_FIELDS.filter(f => !fields.includes(f.key)).map(f => ({ key: f.key, on: false })),
  ]
  const move = (i: number, by: -1 | 1) => {
    const next = [...fields]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    setFields(next)
  }

  const preview = useMemo(() => {
    const first = reportProjects(data.projects, filters)[0]
    return buildReportMarkdown({
      title: name, date: localToday(), fields, filters, data, intro, outro,
      comments: first ? { [first.id]: 'Your comment for this week.' } : {},
    })
  }, [name, fields, filters, data, intro, outro])
  const included = reportProjects(data.projects, filters).length

  const chipRow = (label: string, options: DropdownOption[], key: ExcludeKey, none: string) => (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs text-muted-foreground w-14">{label}</span>
      {[...options.map(o => ({ id: o.id as number | null, label: o.label })), { id: null, label: none }].map(c => (
        <FilterChip key={c.id ?? 'none'} label={c.label} on={!filters[key].includes(c.id)}
          onToggle={() => setFilters({ ...filters, [key]: toggled(filters[key], c.id) })} />
      ))}
    </div>
  )

  const save = async () => {
    const trimmed = name.trim()
    if (!trimmed) { toast.error('Give the preset a name'); return }
    try {
      if (preset) await updateReportPreset(preset.id, trimmed, JSON.stringify(fields), JSON.stringify(filters), intro, outro)
      else await createReportPreset(trimmed, JSON.stringify(fields), JSON.stringify(filters), intro, outro)
      onSaved()
    } catch (err) {
      console.error('[MyWorker] Could not save the report preset', err)
      toast.error('Couldn\'t save the preset')
    }
  }

  const remove = async () => {
    if (!preset) return
    if (!confirmDelete) { setConfirmDelete(true); return }
    try {
      await deleteReportPreset(preset.id)
      onSaved()
    } catch (err) {
      console.error('[MyWorker] Could not delete the report preset', err)
      toast.error('Couldn\'t delete the preset')
    }
  }

  return (
    <DialogContent className="sm:max-w-5xl max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{preset ? 'Edit report preset' : 'New report preset'}</DialogTitle>
        <DialogDescription>
          Choose what each project shows, in which order, and which projects are included. Saved reports keep the layout they were run with.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-6 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className="space-y-5">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="preset-name">Name (also the report's title)</label>
            <Input id="preset-name" value={name} onChange={e => setName(e.target.value)} />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="preset-intro">Opening text (above the projects)</label>
            <Textarea id="preset-intro" rows={2} value={intro} onChange={e => setIntro(e.target.value)}
              placeholder="e.g. Hi team, here is this week's status." />
          </div>

          <div className="space-y-1.5">
            <h3 className="text-xs font-medium text-muted-foreground">Fields, in order</h3>
            <div className="rounded-md border divide-y divide-border">
              {rows.map(({ key, on }, i) => (
                <div key={key} className="flex items-center gap-2.5 px-3 py-1.5">
                  <Checkbox
                    aria-label={REPORT_FIELDS.find(f => f.key === key)!.label}
                    checked={on}
                    onCheckedChange={() => setFields(on ? fields.filter(f => f !== key) : [...fields, key])}
                  />
                  <span className={`text-sm flex-1 ${on ? '' : 'text-muted-foreground'}`}>
                    {REPORT_FIELDS.find(f => f.key === key)!.label}
                  </span>
                  {on && (
                    <>
                      <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}
                        className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30">
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" aria-label="Move down" disabled={i === fields.length - 1} onClick={() => move(i, 1)}
                        className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30">
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-medium text-muted-foreground">Projects included (active only)</h3>
            {chipRow('Area', data.productAreas, 'excludedArea', 'No area')}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground w-14">RAG</span>
              {RAG_ORDER.map((r: RagStatus) => (
                <FilterChip key={r} label={r} on={!filters.excludedRag.includes(r)}
                  onToggle={() => setFilters({ ...filters, excludedRag: toggled(filters.excludedRag, r) })} />
              ))}
            </div>
            {chipRow('Priority', data.priorities, 'excludedPriority', 'No priority')}
            {chipRow('Status', data.projectStatuses, 'excludedStatus', 'No status')}
            <p className="text-xs text-muted-foreground">{included} project{included === 1 ? '' : 's'} today. Values added later are included.</p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="preset-outro">Closing text (below the projects)</label>
            <Textarea id="preset-outro" rows={2} value={outro} onChange={e => setOutro(e.target.value)}
              placeholder="e.g. Let me know if you have questions." />
            <p className="text-xs text-muted-foreground">Both are copied into each report, where you can change them for that report. Markdown works.</p>
          </div>
        </div>

        <div className="space-y-1.5 min-w-0">
          <h3 className="text-xs font-medium text-muted-foreground">Preview</h3>
          <div className="rounded-md border p-4 max-h-[60vh] overflow-y-auto">
            <WikiLinkContent>{preview}</WikiLinkContent>
          </div>
        </div>
      </div>

      <DialogFooter className="mt-2 sm:justify-between">
        <div>
          {preset && (
            <Button variant="ghost" className="text-destructive" onClick={remove}>
              {confirmDelete ? 'Click again to delete' : 'Delete preset'}
            </Button>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save preset</Button>
        </div>
      </DialogFooter>
    </DialogContent>
  )
}
