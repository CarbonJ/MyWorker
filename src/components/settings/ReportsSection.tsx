import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Choice, Group, SectionHeader } from '@/components/settings/SettingsParts'
import { useDataLoader } from '@/hooks/useDataLoader'
import { DRAFT_EXPIRY_CHOICES, DRAFT_EXPIRY_KEY, deleteReportPreset, getReportPresets, loadDraftExpiryDays, reorderReportPresets, updateReportPreset } from '@/db/reports'
import { DATE_FORMATS, formatYmd, loadReportDateFormat, REPORT_DATE_FORMAT_KEY, type DateFormat } from '@/lib/dateFormat'
import { EMAIL_FONTS, EMAIL_FONT_KEY, EMAIL_FONT_SIZES, EMAIL_FONT_SIZE_KEY, loadEmailFont } from '@/lib/reportEmail'
import { askConfirm } from '@/lib/confirm'
import { localToday } from '@/lib/utils'
import type { ReportPreset } from '@/types'

export function ReportsSection() {
  const navigate = useNavigate()
  const { data: presets, reload } = useDataLoader(getReportPresets, 'Couldn\'t load report presets')
  const [dateFormat, setDateFormat] = useState<DateFormat>(loadReportDateFormat)
  const [email, setEmail] = useState(loadEmailFont)
  const [draftDays, setDraftDays] = useState(loadDraftExpiryDays)

  const failed = (what: string) => (err: unknown) => {
    console.error(`[MyWorker] Could not ${what}`, err)
    toast.error(`Couldn't ${what}`)
  }

  const move = (i: number, by: -1 | 1) => {
    if (!presets) return
    const ids = presets.map(p => p.id)
    ;[ids[i], ids[i + by]] = [ids[i + by], ids[i]]
    reorderReportPresets(ids).then(reload, failed('reorder the presets'))
  }
  const rename = (p: ReportPreset, name: string) => {
    const clean = name.trim()
    if (!clean || clean === p.name) return
    updateReportPreset(p.id, clean, p.fields, p.filters, p.intro, p.outro).then(reload, failed('rename the preset'))
  }
  const remove = async (p: ReportPreset) => {
    if (!(await askConfirm(`Delete the preset "${p.name}"? Reports already run from it are kept.`, { title: 'Delete preset?', confirmLabel: 'Delete', destructive: true }))) return
    deleteReportPreset(p.id).then(reload, failed('delete the preset'))
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <SectionHeader title="Reports">Presets and how reports are written. Saved reports keep the format they were finished with.</SectionHeader>

      <Group title="Presets" hint={<>The order here is the order on the Reports screen and in the command palette (⌘K → "Run …"). Change a preset's fields and filters on the <button type="button" className="text-blue-600 dark:text-blue-400 hover:underline" onClick={() => navigate('/reports')}>Reports screen</button>.</>}>
        {presets?.length === 0 && <p className="text-sm text-muted-foreground">No presets yet. Create one on the Reports screen.</p>}
        <div className="divide-y divide-border">
          {presets?.map((p, i) => (
            <div key={p.id} className="flex items-center gap-2 py-1.5">
              <Input
                key={p.name}
                defaultValue={p.name}
                aria-label={`Preset name ${i + 1}`}
                className="h-8 text-sm flex-1"
                onBlur={e => rename(p, e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
              />
              <button type="button" aria-label={`Move ${p.name} up`} disabled={i === 0} onClick={() => move(i, -1)}
                className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30">
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button type="button" aria-label={`Move ${p.name} down`} disabled={i === presets.length - 1} onClick={() => move(i, 1)}
                className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30">
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <button type="button" aria-label={`Delete ${p.name}`} onClick={() => remove(p)}
                className="p-1 text-muted-foreground hover:text-destructive">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </Group>

      <Group title="Old drafts" hint="Checked when the app starts. A draft that hasn't changed for this long goes to the Trash, where it can be restored for 30 days. Finished reports are never removed.">
        <Choice label="Move old drafts to the Trash" value={draftDays}
          options={DRAFT_EXPIRY_CHOICES.map(d => [d, d ? `After ${d} days` : 'Never'] as const)}
          onChange={d => { setDraftDays(d); if (d) localStorage.setItem(DRAFT_EXPIRY_KEY, String(d)); else localStorage.removeItem(DRAFT_EXPIRY_KEY) }} />
      </Group>

      <Group title="Report dates" hint="Used in reports you run from now on, and in Quick export.">
        <Choice label="Report date format" value={dateFormat} options={DATE_FORMATS}
          onChange={f => { setDateFormat(f); localStorage.setItem(REPORT_DATE_FORMAT_KEY, f) }} />
        <p className="text-sm">Generated <span className="font-medium tabular-nums">{formatYmd(localToday(), dateFormat)}</span></p>
      </Group>

      <Group title="Copy for email" hint="The font a copied report pastes in. Most mail apps use it as is; Outlook's default is Aptos (new) or Calibri (classic).">
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground w-12 shrink-0">Font</span>
          <Choice label="Email font" value={email.font} options={EMAIL_FONTS}
            onChange={font => { setEmail({ ...email, font }); localStorage.setItem(EMAIL_FONT_KEY, font) }} />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground w-12 shrink-0">Size</span>
          <Choice label="Email font size" value={email.size} options={EMAIL_FONT_SIZES.map(s => [s, `${s} pt`] as const)}
            onChange={size => { setEmail({ ...email, size }); localStorage.setItem(EMAIL_FONT_SIZE_KEY, String(size)) }} />
        </div>
        <div className="rounded-md border bg-white text-[#222] p-3" style={{ fontFamily: `'${email.font}', Arial, sans-serif`, fontSize: `${email.size}pt` }}>
          <div style={{ fontSize: '12pt', fontWeight: 600 }}>Vendor Risk Assessment</div>
          <div><b>Status:</b> <i>Questionnaires out to 12 vendors</i></div>
        </div>
      </Group>
    </div>
  )
}
