/**
 * Reports — run a preset (Settings of a report: fields and filters), fill in
 * each project's comment, then finish it: the report is kept exactly as sent.
 * Copy for email puts formatted text on the clipboard. The quick Markdown/CSV
 * export (ReportingExportModal) lives here too.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Pencil, Play, Plus } from 'lucide-react'
import type { Report, ReportPreset } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { WikiLinkContent } from '@/components/WikiLinkContent'
import { ReportPresetDialog } from '@/components/ReportPresetDialog'
import { ReportingExportModal } from '@/components/ReportingExportModal'
import { useDataLoader } from '@/hooks/useDataLoader'
import { getAllProjects } from '@/db/projects'
import { getDropdownOptions } from '@/db/dropdownOptions'
import { getAllTasks } from '@/db/tasks'
import { getAllWorkLogEntries } from '@/db/workLog'
import { getAllMetrics } from '@/db/metrics'
import {
  createDraftReport, deleteReport, finalizeReport, getReport, getReportPresets, getReports, updateDraftReport,
} from '@/db/reports'
import {
  buildReportMarkdown, groupByArea, initialComments, parseFields, parseFilters, reportProjects, type ReportData,
} from '@/lib/report'
import { copyReportForEmail } from '@/lib/reportEmail'
import { downloadBlob, safeFilename } from '@/lib/noteExport'
import { loadFailed } from '@/lib/loadFailed'
import { fmtDate, localToday, utcTimestampToLocalDate } from '@/lib/utils'

/** How long typing pauses before a comment is saved. */
const SAVE_DELAY = 600

async function copyForEmail(markdown: string) {
  try {
    await copyReportForEmail(markdown)
    toast.success('Copied — paste it into your email')
  } catch (err) {
    console.error('[MyWorker] Could not copy the report', err)
    toast.error('Couldn\'t copy to the clipboard')
  }
}

const download = (title: string, date: string, markdown: string) =>
  downloadBlob(markdown, `${safeFilename(title)} ${date}.md`, 'text/markdown')

export default function ReportsPage() {
  const [params, setParams] = useSearchParams()
  const selectedId = Number(params.get('id')) || null
  const select = (id: number | null) => setParams(id ? { id: String(id) } : {})

  const { data: loaded, reload } = useDataLoader(async () => {
    const [projects, productAreas, priorities, projectStatuses, tasks, workLog, metrics, presets, reports] = await Promise.all([
      getAllProjects(),
      getDropdownOptions('product_area'),
      getDropdownOptions('priority'),
      getDropdownOptions('project_status'),
      getAllTasks(),
      getAllWorkLogEntries(),
      getAllMetrics(),
      getReportPresets(),
      getReports(),
    ])
    const data: ReportData = { projects, productAreas, priorities, projectStatuses, tasks, workLog, metrics }
    return { data, presets, reports }
  }, 'Couldn\'t load reports')

  const [editingPreset, setEditingPreset] = useState<ReportPreset | null | 'new'>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportFormat, setExportFormat] = useState<'brief' | 'detailed'>('brief')

  const run = async (preset: ReportPreset) => {
    if (!loaded) return
    try {
      const date = localToday()
      // Running again the same day carries on with that day's draft
      const draft = loaded.reports.find(r => r.presetId === preset.id && r.reportDate === date && !r.finalizedAt)
      if (draft) { select(draft.id); return }
      const projects = reportProjects(loaded.data.projects, parseFilters(preset.filters))
      const id = await createDraftReport(preset, date, initialComments(projects, loaded.data.workLog, date))
      await reload()
      select(id)
    } catch (err) {
      console.error('[MyWorker] Could not start the report', err)
      toast.error('Couldn\'t start the report')
    }
  }

  // ?run=<preset id> (from the command palette) runs that preset once
  const runParam = Number(params.get('run')) || null
  const ranFor = useRef<number | null>(null)
  useEffect(() => {
    if (!loaded || !runParam || ranFor.current === runParam) return
    ranFor.current = runParam
    const preset = loaded.presets.find(p => p.id === runParam)
    if (preset) void run(preset)
    else { toast.error('That report preset no longer exists'); select(null) }
  // run reads loaded, which this effect waits for
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, runParam])

  if (!loaded) return null
  const { data, presets, reports } = loaded

  return (
    <div className="flex flex-col md:flex-row h-full min-h-0">
      <aside className="md:w-72 shrink-0 border-b md:border-b-0 md:border-r overflow-y-auto p-4 space-y-6">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-semibold">Reports</h1>
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setExportOpen(true)}>Quick export…</Button>
        </div>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Presets</h2>
            <button type="button" onClick={() => setEditingPreset('new')}
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <Plus className="h-3.5 w-3.5" /> New preset
            </button>
          </div>
          {presets.length === 0 && (
            <p className="text-xs text-muted-foreground">
              A preset sets what a report shows and which projects it covers. Create one, e.g. "Weekly to management", then run it each week.
            </p>
          )}
          {presets.map(p => (
            <div key={p.id} className="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5">
              <span className="text-sm flex-1 truncate">{p.name}</span>
              <button type="button" aria-label={`Edit ${p.name}`} onClick={() => setEditingPreset(p)}
                className="p-1 text-muted-foreground hover:text-foreground">
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <Button size="sm" className="h-7 text-xs gap-1" onClick={() => run(p)} aria-label={`Run ${p.name}`}>
                <Play className="h-3 w-3" /> Run
              </Button>
            </div>
          ))}
        </section>

        <section className="space-y-1">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Saved reports</h2>
          {reports.length === 0 && <p className="text-xs text-muted-foreground">None yet.</p>}
          {reports.map(r => (
            <button key={r.id} type="button" onClick={() => select(r.id)}
              className={`w-full text-left rounded-md px-2.5 py-1.5 transition-colors ${r.id === selectedId ? 'bg-accent' : 'hover:bg-accent/50'}`}>
              <div className="text-sm truncate">{r.title || 'Report'}</div>
              <div className="text-xs text-muted-foreground">
                {fmtDate(r.reportDate)}{r.finalizedAt ? '' : ' · Draft'}
              </div>
            </button>
          ))}
        </section>
      </aside>

      <main className="flex-1 min-w-0 overflow-y-auto p-4 md:p-6">
        {selectedId
          ? <ReportPane key={selectedId} id={selectedId} data={data} onChanged={reload} onDeleted={() => { select(null); reload() }} />
          : <p className="text-sm text-muted-foreground">Run a preset to start a report, or open a saved one.</p>}
      </main>

      <ReportPresetDialog
        open={editingPreset !== null}
        preset={editingPreset === 'new' ? null : editingPreset}
        data={data}
        onClose={() => setEditingPreset(null)}
        onSaved={() => { setEditingPreset(null); reload() }}
      />
      <ReportingExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        projects={data.projects}
        productAreas={data.productAreas}
        priorities={data.priorities}
        projectStatuses={data.projectStatuses}
        allTasks={data.tasks}
        allWorkLog={data.workLog}
        allMetrics={data.metrics}
        exportFormat={exportFormat}
        onExportFormatChange={setExportFormat}
      />
    </div>
  )
}

function ReportPane({ id, data, onChanged, onDeleted }: {
  id: number
  data: ReportData
  onChanged: () => void
  onDeleted: () => void
}) {
  const [report, setReport] = useState<Report | null>(null)
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    getReport(id)
      .then(r => { if (r) setReport(r); else setMissing(true) })
      .catch(loadFailed('the report'))
  }, [id])

  if (missing) return <p className="text-sm text-muted-foreground">This report is no longer here (it may be in the Trash).</p>
  if (!report) return null
  return report.finalizedAt
    ? <FinishedReport report={report} onDeleted={onDeleted} />
    : <DraftReport report={report} data={data} onChanged={onChanged} onFinished={setReport} onDeleted={onDeleted} />
}

async function remove(id: number, onDeleted: () => void) {
  try {
    await deleteReport(id)
    toast.success('Report moved to the Trash')
    onDeleted()
  } catch (err) {
    console.error('[MyWorker] Could not delete the report', err)
    toast.error('Couldn\'t delete the report')
  }
}

function FinishedReport({ report, onDeleted }: { report: Report; onDeleted: () => void }) {
  const finished = utcTimestampToLocalDate(report.finalizedAt)
  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-0">
          <div className="text-xs text-muted-foreground">Finished {finished ? fmtDate(finished) : ''} · kept as sent</div>
        </div>
        <Button size="sm" onClick={() => copyForEmail(report.body)}>Copy for email</Button>
        <Button size="sm" variant="outline" onClick={() => download(report.title, report.reportDate, report.body)}>Download .md</Button>
        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => remove(report.id, onDeleted)}>Delete</Button>
      </div>
      <div className="rounded-md border p-6">
        <WikiLinkContent>{report.body}</WikiLinkContent>
      </div>
    </div>
  )
}

function DraftReport({ report, data, onChanged, onFinished, onDeleted }: {
  report: Report
  data: ReportData
  onChanged: () => void
  onFinished: (r: Report) => void
  onDeleted: () => void
}) {
  const [title, setTitle] = useState(report.title)
  const [date, setDate] = useState(report.reportDate)
  const [comments, setComments] = useState<Record<string, string>>(() => {
    try { return JSON.parse(report.comments) ?? {} } catch { return {} }
  })
  const [intro, setIntro] = useState(report.intro)
  const [outro, setOutro] = useState(report.outro)
  const fields = useMemo(() => parseFields(report.fields), [report.fields])
  const filters = useMemo(() => parseFilters(report.filters), [report.filters])
  const groups = groupByArea(reportProjects(data.projects, filters), data)
  const markdown = buildReportMarkdown({ title, date, fields, filters, comments, data, intro, outro })

  // Comments save shortly after typing stops, and before leaving or finishing
  const pending = useRef<Record<string, string> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flush = async () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const next = pending.current
    pending.current = null
    if (next) await updateDraftReport(report.id, { comments: next })
  }
  const saveFailed = (err: unknown) => {
    console.error('[MyWorker] Could not save the report draft', err)
    toast.error('Couldn\'t save the report draft', { id: 'report-draft-save' })
  }
  useEffect(() => () => { flush().catch(saveFailed) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const setComment = (projectId: number, text: string) => {
    const next = { ...comments, [projectId]: text }
    setComments(next)
    pending.current = next
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { flush().catch(saveFailed) }, SAVE_DELAY)
  }

  const saveHeader = (changes: { title?: string; reportDate?: string; intro?: string; outro?: string }) =>
    updateDraftReport(report.id, changes).then(onChanged).catch(saveFailed)

  const finish = async () => {
    try {
      await flush()
      await updateDraftReport(report.id, { intro, outro })
      await finalizeReport(report.id, markdown)
      const r = await getReport(report.id)
      if (r) onFinished(r)
      onChanged()
      toast.success('Report saved')
    } catch (err) {
      console.error('[MyWorker] Could not finish the report', err)
      toast.error('Couldn\'t save the report')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1 flex-1 min-w-[12rem]">
          <label className="text-xs text-muted-foreground block" htmlFor="report-title">Title · Draft</label>
          <Input id="report-title" value={title} onChange={e => setTitle(e.target.value)}
            onBlur={() => title !== report.title && saveHeader({ title })} />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground block" htmlFor="report-date">Date</label>
          <Input id="report-date" type="date" value={date} className="w-40"
            onChange={e => { if (e.target.value) { setDate(e.target.value); saveHeader({ reportDate: e.target.value }) } }} />
        </div>
        <Button size="sm" variant="outline" onClick={() => copyForEmail(markdown)}>Copy for email</Button>
        <Button size="sm" variant="outline" onClick={() => download(title, date, markdown)}>Download .md</Button>
        <Button size="sm" onClick={finish}>Finish &amp; save</Button>
        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => remove(report.id, onDeleted)}>Delete draft</Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-5 min-w-0">
          <div className="space-y-1">
            <label className="text-sm font-medium block" htmlFor="report-intro">Opening text</label>
            <Textarea id="report-intro" rows={2} placeholder="Above the projects (left out when empty)"
              value={intro} onChange={e => setIntro(e.target.value)}
              onBlur={() => intro !== report.intro && saveHeader({ intro })} />
          </div>
          {!fields.includes('comments') && (
            <p className="text-sm text-muted-foreground">This preset has no Comments field, so there is nothing to fill in.</p>
          )}
          {fields.includes('comments') && groups.map(g => (
            <section key={g.label} className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.label}</h2>
              {g.projects.map(p => (
                <div key={p.id} className="space-y-1">
                  <label className="text-sm font-medium block" htmlFor={`comment-${p.id}`}>{p.workItem}</label>
                  {p.latestStatus && <p className="text-xs text-muted-foreground">Status: {p.latestStatus}</p>}
                  <Textarea id={`comment-${p.id}`} rows={2} placeholder="Comments (left out of the report when empty)"
                    value={comments[p.id] ?? ''} onChange={e => setComment(p.id, e.target.value)} />
                </div>
              ))}
            </section>
          ))}
          <div className="space-y-1">
            <label className="text-sm font-medium block" htmlFor="report-outro">Closing text</label>
            <Textarea id="report-outro" rows={2} placeholder="Below the projects (left out when empty)"
              value={outro} onChange={e => setOutro(e.target.value)}
              onBlur={() => outro !== report.outro && saveHeader({ outro })} />
          </div>
        </div>
        <div className="min-w-0 space-y-1.5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Preview</h2>
          <div className="rounded-md border p-6">
            <WikiLinkContent>{markdown}</WikiLinkContent>
          </div>
        </div>
      </div>
    </div>
  )
}
