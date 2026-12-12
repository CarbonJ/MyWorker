import { useEffect, useState } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { MarkdownContent } from '@/components/MarkdownContent'
import { Choice, Group, SectionHeader } from '@/components/settings/SettingsParts'
import { PROSE_FONT_KEY, PROSE_WIDTH_KEY, setProseFont, setProseWidth } from '@/lib/editorDisplay'
import { getAllNotebookPages, getTemplatePage, setTemplatePage, type TemplateRole } from '@/db/notebook'
import { useDataLoader } from '@/hooks/useDataLoader'
import { toast } from 'sonner'
import { useNavigate } from 'react-router-dom'

const TEMPLATE_ROLES: { role: TemplateRole; label: string; hint: string }[] = [
  { role: 'journal', label: 'Journal', hint: 'Each Daily Digest Journal entry from today on starts with this page’s text. It is saved only when you type.' },
  { role: 'page', label: 'New notebook page', hint: 'New notebook pages start with this page’s text.' },
]

/** Notebook pages chosen as templates; saved in the data file, so they follow you to other devices. */
function TemplatesGroup() {
  const navigate = useNavigate()
  const { data, reload } = useDataLoader(async () => {
    const [pages, journal, page] = await Promise.all([getAllNotebookPages(), getTemplatePage('journal'), getTemplatePage('page')])
    return { pages: [...pages].sort((a, b) => a.title.localeCompare(b.title)), chosen: { journal: journal?.id ?? null, page: page?.id ?? null } }
  }, 'Couldn\'t load the templates')

  const choose = (role: TemplateRole, value: string) => {
    setTemplatePage(role, value ? Number(value) : null).then(reload, err => {
      console.error('[MyWorker] Could not set the template', err)
      toast.error('Couldn\'t set the template')
    })
  }

  return (
    <Group title="Templates" hint={<>Write a template as an ordinary notebook page, then choose it here. One page per template. Saved with your data, so every device uses it. <button type="button" className="text-blue-600 dark:text-blue-400 hover:underline" onClick={() => navigate('/notebook?new=1')}>New page…</button></>}>
      {TEMPLATE_ROLES.map(({ role, label, hint }) => (
        <div key={role} className="space-y-1">
          <label className="text-sm font-medium block" htmlFor={`template-${role}`}>{label}</label>
          <select
            id={`template-${role}`}
            className="h-8 w-full max-w-sm rounded-md border border-input bg-background px-2 text-sm"
            value={data?.chosen[role] ?? ''}
            onChange={e => choose(role, e.target.value)}
            disabled={!data}
          >
            <option value="">None</option>
            {data?.pages.map(p => <option key={p.id} value={p.id}>{p.title || 'Untitled'}</option>)}
          </select>
          <p className="text-xs text-muted-foreground">{hint}</p>
        </div>
      ))}
    </Group>
  )
}

export function EditorSection() {
  const [proseSpacing, setProseSpacing] = useState(
    () => localStorage.getItem('myworker:prose-spacing') ?? 'normal'
  )
  useEffect(() => {
    const map: Record<string, string> = { compact: '0.4em', normal: '1em', relaxed: '1.75em' }
    document.documentElement.style.setProperty('--prose-p-spacing', map[proseSpacing] ?? '1em')
  }, [proseSpacing])

  const [listSpacing, setListSpacing] = useState(
    () => localStorage.getItem('myworker:prose-list-spacing') ?? 'normal'
  )
  useEffect(() => {
    const map: Record<string, string> = { compact: '0em', normal: '0.1em', relaxed: '0.4em' }
    document.documentElement.style.setProperty('--prose-li-spacing', map[listSpacing] ?? '0.1em')
  }, [listSpacing])

  const [baseFontSize, setBaseFontSize] = useState(
    () => localStorage.getItem('myworker:prose-base-size') ?? 'm'
  )
  useEffect(() => {
    const map: Record<string, string> = { s: '0.8125rem', m: '0.875rem', l: '1rem' }
    document.documentElement.style.setProperty('--prose-base-size', map[baseFontSize] ?? '0.875rem')
  }, [baseFontSize])

  const [codeWrap, setCodeWrap] = useState(
    () => localStorage.getItem('myworker:prose-code-wrap') === 'true'
  )
  useEffect(() => {
    document.documentElement.classList.toggle('code-wrap', codeWrap)
  }, [codeWrap])

  // Blockquote quotation marks — off by default (class present = marks removed)
  const [blockquoteQuotes, setBlockquoteQuotes] = useState(
    () => localStorage.getItem('myworker:blockquote-quotes') === 'true'
  )
  useEffect(() => {
    document.documentElement.classList.toggle('no-bq-quotes', !blockquoteQuotes)
  }, [blockquoteQuotes])

  const [proseFont, setProseFontState] = useState(() => localStorage.getItem(PROSE_FONT_KEY) ?? 'sans')
  const [proseWidth, setProseWidthState] = useState(() => localStorage.getItem(PROSE_WIDTH_KEY) ?? 'full')

  return (
    <div className="space-y-6 max-w-2xl">
      <SectionHeader title="Editor">
        How notes, descriptions and other text read across the app. Changes apply live; each preview shows the effect.
        The Markdown guide is under Help &amp; About.
      </SectionHeader>
      <div className="space-y-5">
        <TemplatesGroup />

        <Group title="Font" hint="The typeface of notes, descriptions and the editor. Code stays monospace.">
          <Choice label="Font" value={proseFont} onChange={f => { setProseFont(f); setProseFontState(f) }}
            options={[['sans', 'Sans'], ['serif', 'Serif'], ['mono', 'Mono']] as const} />
          <div className="border rounded-md p-3 bg-muted/20">
            <MarkdownContent>{'The quick brown fox jumps over the lazy dog.'}</MarkdownContent>
          </div>
        </Group>

        <Group title="Width" hint="Readable keeps long lines to about 75 characters in wide panes, such as the Notebook and Journal. Full uses the whole pane.">
          <Choice label="Width" value={proseWidth} onChange={w => { setProseWidth(w); setProseWidthState(w) }}
            options={[['full', 'Full'], ['readable', 'Readable']] as const} />
        </Group>

        {/* Paragraph spacing */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium">Paragraph spacing</label>
          <div className="flex gap-1">
            {(['compact', 'normal', 'relaxed'] as const).map(v => (
              <button
                key={v}
                type="button"
                onClick={() => { setProseSpacing(v); localStorage.setItem('myworker:prose-spacing', v) }}
                className={`px-2 py-0.5 rounded text-xs border transition-colors capitalize ${proseSpacing === v ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent'}`}
              >
                {v}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Vertical gap between paragraphs.</p>
          <div className="border rounded-md p-3 bg-muted/20">
            <MarkdownContent>{'First paragraph of the preview.\n\nSecond paragraph — spacing above reflects your choice.'}</MarkdownContent>
          </div>
        </div>

        {/* List spacing */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium">List spacing</label>
          <div className="flex gap-1">
            {(['compact', 'normal', 'relaxed'] as const).map(v => (
              <button
                key={v}
                type="button"
                onClick={() => { setListSpacing(v); localStorage.setItem('myworker:prose-list-spacing', v) }}
                className={`px-2 py-0.5 rounded text-xs border transition-colors capitalize ${listSpacing === v ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent'}`}
              >
                {v}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Vertical gap between list items.</p>
          <div className="border rounded-md p-3 bg-muted/20">
            <MarkdownContent>{'- First item\n- Second item\n- Third item'}</MarkdownContent>
          </div>
        </div>

        {/* Base font size */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium">Base font size</label>
          <div className="flex gap-1">
            {([['s', 'Small'], ['m', 'Medium'], ['l', 'Large']] as const).map(([v, lbl]) => (
              <button
                key={v}
                type="button"
                onClick={() => { setBaseFontSize(v); localStorage.setItem('myworker:prose-base-size', v) }}
                className={`px-2 py-0.5 rounded text-xs border transition-colors ${baseFontSize === v ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent'}`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Base text size of markdown fields.</p>
          <div className="border rounded-md p-3 bg-muted/20">
            <MarkdownContent>{'The quick brown fox jumps over the lazy dog.'}</MarkdownContent>
          </div>
        </div>

        {/* Code block line wrapping */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Checkbox
              id="prose-code-wrap"
              checked={codeWrap}
              onCheckedChange={v => { const next = v === true; setCodeWrap(next); localStorage.setItem('myworker:prose-code-wrap', String(next)) }}
            />
            <label htmlFor="prose-code-wrap" className="text-sm font-medium cursor-pointer select-none">Wrap long lines in code blocks</label>
          </div>
          <p className="text-xs text-muted-foreground">When off, long lines scroll horizontally instead of wrapping.</p>
          <div className="border rounded-md p-3 bg-muted/20">
            <MarkdownContent>{'```\nconst reallyLongVariableName = someFunction(withAnArgument, andAnother, andYetAnotherOne)\n```'}</MarkdownContent>
          </div>
        </div>

        {/* Blockquote quote marks */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Checkbox
              id="blockquote-quotes"
              checked={blockquoteQuotes}
              onCheckedChange={v => { const next = v === true; setBlockquoteQuotes(next); localStorage.setItem('myworker:blockquote-quotes', String(next)) }}
            />
            <label htmlFor="blockquote-quotes" className="text-sm font-medium cursor-pointer select-none">Show blockquote quotation marks</label>
          </div>
          <p className="text-xs text-muted-foreground">When off, blockquotes show only the left border bar (no “ ” marks).</p>
          <div className="border rounded-md p-3 bg-muted/20">
            <MarkdownContent>{'> A quoted line of text.'}</MarkdownContent>
          </div>
        </div>
      </div>
    </div>
  )
}
