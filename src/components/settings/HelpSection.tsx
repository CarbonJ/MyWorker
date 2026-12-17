import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { SectionHeader } from '@/components/settings/SettingsParts'
import { PALETTE_ACTIONS, PALETTE_SCREENS } from '@/components/paletteItems'
import { query, getFolderSaveStatus, getStorageFolder, isStoragePersisted, listSnapshots, FOLDER_SAVE_EVENT } from '@/db'
import { getLastMirrorResult } from '@/db/markdownMirror'
import { clearIssues, getIssues, ISSUES_EVENT, MAX_ISSUES, type Issue } from '@/lib/issueLog'
import { formatDateTime, formatTime } from '@/lib/dateFormat'

const kbd = 'inline-flex h-5 items-center rounded border border-border bg-muted px-1.5 font-mono text-[11px] text-muted-foreground'

interface About {
  engine: string
  records: string
  storageUsed: string
  snapshots: string
}

function useAbout(): About | null {
  const [about, setAbout] = useState<About | null>(null)
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const count = async (sql: string) => Number((await query(sql))[0]?.n ?? 0)
      const [engine, projects, tasks, log, notes, reports, trash, est, snaps] = await Promise.all([
        query('SELECT sqlite_version() AS v').then(r => `SQLite ${r[0]?.v}`, () => 'unknown'),
        count('SELECT COUNT(*) AS n FROM projects'),
        count('SELECT COUNT(*) AS n FROM tasks'),
        count('SELECT COUNT(*) AS n FROM work_log_entries'),
        count('SELECT COUNT(*) AS n FROM notebook_pages'),
        count('SELECT COUNT(*) AS n FROM reports'),
        count('SELECT COUNT(*) AS n FROM trash'),
        navigator.storage?.estimate?.().catch(() => null) ?? Promise.resolve(null),
        listSnapshots().catch(() => null),
      ])
      if (cancelled) return
      setAbout({
        engine,
        records: `${projects} projects, ${tasks} tasks, ${log} log entries, ${notes} notes, ${reports} reports, ${trash} in Trash`,
        storageUsed: est?.usage != null ? `${(est.usage / 1024 / 1024).toFixed(1)} MB used by this browser's copy` : 'unknown',
        snapshots: snaps === null ? 'unavailable' : snaps.length === 0 ? 'none yet' : `${snaps.length}, newest ${snaps[0]}`,
      })
    })().catch(err => console.error('[MyWorker] Could not read the About details', err))
    return () => { cancelled = true }
  }, [])
  return about
}

function issueTime(at: string): string {
  return formatDateTime(new Date(at))
}

export function HelpSection() {
  const about = useAbout()
  const [issues, setIssues] = useState<Issue[]>(getIssues)
  const [folderSave, setFolderSave] = useState(getFolderSaveStatus)
  useEffect(() => {
    const refresh = () => setIssues(getIssues())
    const refreshSave = () => setFolderSave(getFolderSaveStatus())
    window.addEventListener(ISSUES_EVENT, refresh)
    window.addEventListener(FOLDER_SAVE_EVENT, refreshSave)
    return () => { window.removeEventListener(ISSUES_EVENT, refresh); window.removeEventListener(FOLDER_SAVE_EVENT, refreshSave) }
  }, [])

  const persisted = isStoragePersisted()
  const mirror = getLastMirrorResult()
  const folder = getStorageFolder()
  const details: [string, string][] = [
    ['Version', `${__APP_VERSION__}`],
    ['Database engine', about?.engine ?? '…'],
    ['Browser', navigator.userAgent],
    ['Records', about?.records ?? '…'],
    ['Browser storage', `${persisted === true ? 'protected' : persisted === false ? 'not protected (the browser may clear it when disk space runs low)' : 'unknown'}; ${about?.storageUsed ?? '…'}`],
    ['Folder', folder ? `${folder.name || 'chosen'}${folderSave.error ? ` — last save failed: ${folderSave.error}` : folderSave.lastSavedAt ? ` — last saved ${formatTime(new Date(folderSave.lastSavedAt))}` : ' — not saved yet this session'}` : 'none chosen'],
    ['Daily snapshots', about?.snapshots ?? '…'],
    ['Markdown copy', mirror ? `${mirror.at ? formatDateTime(new Date(mirror.at.replace(' ', 'T'))) : mirror.date}, ${mirror.files} files${mirror.failed ? `, ${mirror.failed} failed` : ''}` : 'not written yet'],
  ]

  const copyDiagnostics = async () => {
    const text = [
      'MyWorker diagnostics',
      ...details.map(([k, v]) => `${k}: ${v}`),
      '',
      `Problems (${issues.length}, newest first):`,
      ...[...issues].reverse().map(i => `${i.at} ${i.level.toUpperCase()}${i.count > 1 ? ` ×${i.count}` : ''} ${i.message}`),
    ].join('\n')
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Diagnostics copied')
    } catch {
      toast.error('Couldn\'t copy to the clipboard')
    }
  }

  const errors = issues.filter(i => i.level === 'error').length

  return (
    <div className="space-y-8 max-w-3xl">
      <SectionHeader title="Help &amp; About">The app's details and recent problems, keyboard shortcuts, the Markdown guide and the license.</SectionHeader>

      <section className="space-y-3">
        <h3 className="text-base font-semibold">About this copy</h3>
        <table className="w-full text-sm">
          <tbody>
            {details.map(([k, v]) => (
              <tr key={k} className="border-b border-border/50 last:border-0">
                <td className="py-1.5 pr-4 font-medium align-top whitespace-nowrap w-40">{k}</td>
                <td className={`py-1.5 text-muted-foreground break-words ${k === 'Folder' && folderSave.error ? 'text-destructive' : ''}`}>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h3 className="text-base font-semibold">Problems</h3>
          <span className="text-xs text-muted-foreground">
            {issues.length === 0 ? 'None recorded in this browser.' : `${issues.length} recorded${errors ? `, ${errors} error${errors === 1 ? '' : 's'}` : ''}`}
          </span>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="sm" onClick={copyDiagnostics}>Copy diagnostics</Button>
            {issues.length > 0 && <Button variant="ghost" size="sm" onClick={clearIssues}>Clear</Button>}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Errors and warnings the app hit here — including messages that were shown briefly — kept for the last {MAX_ISSUES} so they can be looked at later.
          They stay in this browser and are never written to your data file. Copy diagnostics puts the details above and this list on the clipboard.
        </p>
        {issues.length > 0 && (
          <div className="border rounded-md divide-y divide-border max-h-80 overflow-y-auto">
            {[...issues].reverse().map((i, n) => (
              <div key={`${i.at}-${n}`} className="px-3 py-2 text-xs space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className={`font-semibold uppercase ${i.level === 'error' ? 'text-destructive' : 'text-amber-600 dark:text-amber-400'}`}>{i.level}</span>
                  <span className="text-muted-foreground tabular-nums">{issueTime(i.at)}</span>
                  {i.count > 1 && <span className="text-muted-foreground">×{i.count}</span>}
                </div>
                <p className="font-mono break-words whitespace-pre-wrap">{i.message}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      <Separator />

      <section className="space-y-4">
        <h3 className="text-base font-semibold">Keyboard shortcuts</h3>
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <h4 className="font-medium text-sm">Command palette</h4>
            <div className="flex items-center gap-1">
              <kbd className={kbd}>⌘</kbd><kbd className={kbd}>K</kbd>
              <span className="text-xs text-muted-foreground ml-1">/ Ctrl+K</span>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Jump to any screen, project, note or contact, or start an action. Type to filter. Works everywhere, including while typing in a note.
          </p>
          <div className="border rounded-md divide-y divide-border text-sm overflow-hidden">
            <div className="px-3 py-2 bg-muted/40">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Screens</span>
            </div>
            {PALETTE_SCREENS.map(({ label, desc, icon: Icon }) => (
              <div key={label} className="flex items-baseline gap-3 px-3 py-2">
                <span className="w-36 shrink-0 font-medium text-sm flex items-center gap-1.5"><Icon className="h-3.5 w-3.5 text-muted-foreground self-center" />{label}</span>
                <span className="text-xs text-muted-foreground">{desc}</span>
              </div>
            ))}
            <div className="px-3 py-2 bg-muted/40">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Actions</span>
            </div>
            {PALETTE_ACTIONS.map(({ label, desc, icon: Icon }) => (
              <div key={label} className="flex items-baseline gap-3 px-3 py-2">
                <span className="w-36 shrink-0 font-medium text-sm flex items-center gap-1.5"><Icon className="h-3.5 w-3.5 text-muted-foreground self-center" />{label}</span>
                <span className="text-xs text-muted-foreground">{desc}</span>
              </div>
            ))}
            <div className="px-3 py-2 bg-muted/40">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Projects, notes and contacts</span>
            </div>
            <div className="px-3 py-2">
              <span className="text-xs text-muted-foreground">Every project, note and contact is listed by name; choosing one opens it.</span>
            </div>
          </div>
        </div>

        <h4 className="font-medium text-sm">Other shortcuts</h4>
      <div className="space-y-2">
                <div className="border rounded-md divide-y divide-border overflow-hidden">
          {[
            {
              keys: ['⌘', 'Shift', 'T'],
              alt:  'Ctrl+Shift+T',
              desc: 'Open quick task creation modal (global)',
            },
            {
              keys: ['⌘', 'Shift', 'K'],
              alt:  'Ctrl+Shift+K',
              desc: 'In a text editor: insert a link (pre-fills the selected text), or edit the link under the cursor',
            },
            {
              keys: ['⌘', 'Enter'],
              alt:  'Ctrl+Enter',
              desc: 'Save in editors and modals',
            },
            {
              keys: ['[['],
              alt:  null,
              desc: 'In a text editor: link to a note, project, contact or area (suggestions appear as you type)',
            },
            {
              keys: ['#'],
              alt:  null,
              desc: 'In a text editor: add a tag (existing tags are suggested); ⌘/Ctrl-click a tag to open it on the Tags screen',
            },
            {
              keys: ['Esc'],
              alt:  null,
              desc: 'Return to main screen when no modal is open',
            },
            {
              keys: ['/'],
              alt:  null,
              desc: 'Focus the top search box from anywhere; press Enter to jump to full search results',
            },
          ].map(({ keys, alt, desc }) => (
            <div key={desc} className="flex items-center gap-4 px-3 py-2">
              <div className="flex items-center gap-1 shrink-0 w-44">
                {keys.map(k => (
                  <kbd key={k} className="inline-flex h-5 items-center rounded border border-border bg-muted px-1.5 font-mono text-[11px] text-muted-foreground">{k}</kbd>
                ))}
                {alt && <span className="text-xs text-muted-foreground ml-1">/ {alt}</span>}
              </div>
              <span className="text-xs text-muted-foreground">{desc}</span>
            </div>
          ))}
        </div>
      </div>
      </section>

      <Separator />

      <section>
      <h3 className="text-base font-semibold mb-3">Markdown guide</h3>
      <p className="text-xs text-muted-foreground mb-4">
        All text fields in MyWorker use a rich markdown editor. You can type markdown syntax directly or use the formatting toolbar — fixed at the top of the Notebook editor, and floating (appears while editing) in the smaller note fields.
      </p>

      {([
        {
          heading: 'Text Formatting',
          rows: [
            ['`**text**`', 'Bold'],
            ['`*text*`', 'Italic'],
            ['`~~text~~`', 'Strikethrough'],
            ['`==text==`', 'Highlight (amber background)'],
            ['`` `text` ``', 'Inline code'],
          ],
        },
        {
          heading: 'Headings',
          rows: [
            ['`# Heading`', 'Heading 1'],
            ['`## Heading`', 'Heading 2'],
            ['`### Heading`', 'Heading 3'],
          ],
        },
        {
          heading: 'Lists',
          rows: [
            ['`- item`', 'Bullet list (also `*` or `+`)'],
            ['`1. item`', 'Numbered list'],
            ['`[ ] task`', 'Task list — type `[ ] ` (or `[x] ` for checked) at the start of a line to get a clickable checkbox. Note: a leading dash (`- [ ] `) makes a normal bullet while typing, but pasted or saved `- [ ] ` markdown still renders as a checkbox.'],
          ],
        },
        {
          heading: 'Blocks',
          rows: [
            ['`> text`', 'Blockquote'],
            ['` ``` `', 'Code block'],
            ['`---`', 'Horizontal rule'],
          ],
        },
        {
          heading: 'Links & Tables',
          rows: [
            ['`[label](url)`', 'Hyperlink'],
            ['`[[Name]]`', 'Wiki link — links to a note, project, contact, or area; shows blue if the target exists'],
            ['`| A | B |`', 'Table — the toolbar table button opens a size picker; with the cursor inside a table, the toolbar shows row/column add & delete controls. Tab / Shift+Tab move between cells.'],
          ],
        },
        {
          heading: 'Auto Typography',
          rows: [
            ['--', 'En dash (–)'],
            ['---', 'Em dash (—)'],
            ['...', 'Ellipsis (…)'],
            ['"quoted"', 'Curly double quotes (" ")'],
            ["'quoted'", "Curly single quotes (' ')"],
            ["1/2  1/4  3/4", 'Fractions (½ ¼ ¾)'],
            ['(c)  (r)  (tm)', 'Symbols (© ® ™)'],
          ],
        },
        {
          heading: 'Not Supported',
          rows: [
            ['`^superscript^`', 'Superscript'],
            ['`~subscript~`', 'Subscript'],
            ['Merged table cells', 'Markdown pipe tables cannot represent merged cells'],
            ['Table column widths / alignment', 'Not representable in the stored markdown'],
          ],
        },
      ] as { heading: string; rows: [string, string][] }[]).map(section => (
        <div key={section.heading} className="mb-5">
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">{section.heading}</h4>
          <table className="w-full text-sm border-collapse">
            <tbody>
              {section.rows.map(([syntax, desc]) => (
                <tr key={syntax} className="border-b border-border/50 last:border-0">
                  <td className="py-1.5 pr-6 font-mono text-xs whitespace-nowrap text-foreground/80 w-44">{syntax.replace(/^`|`$/g, '').trim()}</td>
                  <td className="py-1.5 text-muted-foreground">{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      <p className="text-xs text-muted-foreground border-t pt-4">
        Tip: select any text in the editor to reveal the floating toolbar for bold, italic, highlight, headings, code, and tables.
        Place the cursor inside a table to reveal row and column controls in the same toolbar.
      </p>
      </section>

      <Separator />

      <section className="space-y-4">
        <h3 className="text-base font-semibold">License</h3>
          <p className="text-sm text-muted-foreground">
            MyWorker is released into the public domain under the <strong>Unlicense</strong> — the most permissive open-source license available.
            You are free to use, copy, modify, publish, sell, or distribute this software for any purpose, with no restrictions.
          </p>
          <pre className="text-xs text-muted-foreground bg-muted rounded-md p-4 whitespace-pre-wrap font-mono leading-relaxed">
{`This is free and unencumbered software released into the public domain.

Anyone is free to copy, modify, publish, use, compile, sell, or
distribute this software, either in source code form or as a compiled
binary, for any purpose, commercial or non-commercial, and by any means.

In jurisdictions that recognize copyright laws, the author or authors
of this software dedicate any and all copyright interest in the software
to the public domain. We make this dedication for the benefit of the
public at large and to the detriment of our heirs and successors.
We intend this dedication to be an overt act of relinquishment in
perpetuity of all present and future rights to this software under
copyright law.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL
THE AUTHORS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

For more information, please refer to <https://unlicense.org>`}
        </pre>
      </section>
    </div>
  )
}
