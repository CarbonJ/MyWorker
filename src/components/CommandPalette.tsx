import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import {
  Command, CommandInput, CommandList, CommandEmpty,
  CommandGroup, CommandItem, CommandSeparator,
} from '@/components/ui/command'
import { getAllProjects } from '@/db/projects'
import { getAllNotebookPages } from '@/db/notebook'
import { getAllContacts } from '@/db/contacts'
import { defaultFilter } from 'cmdk'
import type { Project, NotebookPage, Contact, ReportPreset } from '@/types'
import { ENTITY_ICONS, NEW_ICONS, RUN_ICON } from '@/lib/icons'
import { getReportPresets } from '@/db/reports'
import { PALETTE_SCREENS } from '@/components/paletteItems'
import { loadFailed } from '@/lib/loadFailed'

interface Props {
  open: boolean
  onClose: () => void
  onNewTask: () => void
  onNewProject: () => void
}

// cmdk never reorders groups (its group sort can't find them), so the palette
// orders them itself (groupScore). Drop matches whose letters are only
// scattered across words (e.g. "task" in "calendar due dates schedule week")
// so a weak match there can't sit above a real one in a later group.
const MIN_SCORE = 0.1
const paletteFilter = (value: string, search: string, keywords?: string[]) => {
  const score = defaultFilter(value, search, keywords)
  return score >= MIN_SCORE ? score : 0
}

/**
 * How well a group's best item matches, for putting the best group first
 * (cmdk only sorts items within a group). A match in an item's name counts
 * fully; one only in its keywords counts half, so "task" puts New Task above
 * the Projects screen (whose keywords mention tasks).
 */
function groupScore(items: { label: string; keywords?: string }[], search: string): number {
  let best = 0
  for (const { label, keywords } of items) {
    const score = Math.max(paletteFilter(label, search), keywords ? paletteFilter(`${label} ${keywords}`, search) / 2 : 0)
    if (score > best) best = score
  }
  return best
}

export function CommandPalette({ open, onClose, onNewTask, onNewProject }: Props) {
  const navigate = useNavigate()
  const [projects, setProjects] = useState<Project[]>([])
  const [notes, setNotes] = useState<NotebookPage[]>([])
  const [contacts, setContacts] = useState<Contact[]>([])
  const [presets, setPresets] = useState<ReportPreset[]>([])

  useEffect(() => {
    if (!open) return
    getAllProjects().then(setProjects).catch(loadFailed('projects'))
    getAllNotebookPages().then(setNotes).catch(loadFailed('notes'))
    getAllContacts().then(setContacts).catch(loadFailed('contacts'))
    getReportPresets().then(setPresets).catch(loadFailed('report presets'))
  }, [open])

  const [search, setSearch] = useState('')
  useEffect(() => { if (open) setSearch('') }, [open])

  const go = (path: string) => { navigate(path); onClose() }

  // Groups in their usual order; with a search, the best-matching group first
  const groups: { key: string; items: { label: string; keywords?: string }[]; node: ReactNode }[] = []
  groups.push({
    key: 'navigate',
    items: PALETTE_SCREENS.map(({ label, keywords }) => ({ label, keywords })),
    node: (
      <CommandGroup heading="Navigate">
        {PALETTE_SCREENS.map(({ label, path, keywords, icon: Icon }) => (
          <CommandItem key={path} value={`${label} ${keywords}`} onSelect={() => go(path)}>
            <Icon className="text-muted-foreground" /> {label}
          </CommandItem>
        ))}
      </CommandGroup>
    ),
  })
  groups.push({
    key: 'actions',
    items: [
      { label: 'New Project', keywords: 'create' }, { label: 'New Task', keywords: 'create' },
      { label: 'New Note', keywords: 'notebook page create' },
      ...presets.map(p => ({ label: `Run ${p.name}`, keywords: 'report preset weekly' })),
    ],
    node: (
      <CommandGroup heading="Actions">
        <CommandItem value="new project create" onSelect={() => { onNewProject(); onClose() }}>
          <NEW_ICONS.project className="text-muted-foreground" /> New Project
        </CommandItem>
        <CommandItem value="new task create" onSelect={() => { onNewTask(); onClose() }}>
          <NEW_ICONS.task className="text-muted-foreground" /> New Task
        </CommandItem>
        <CommandItem value="new note notebook page create" onSelect={() => { go('/notebook?new=1') }}>
          <NEW_ICONS.note className="text-muted-foreground" /> New Note
        </CommandItem>
        {presets.map(p => (
          <CommandItem key={p.id} value={`run report preset weekly ${p.name}`} onSelect={() => go(`/reports?run=${p.id}`)}>
            <RUN_ICON className="text-muted-foreground" /> Run {p.name}
          </CommandItem>
        ))}
      </CommandGroup>
    ),
  })
  if (projects.length > 0) groups.push({
    key: 'projects',
    items: projects.map(p => ({ label: p.workItem })),
    node: (
      <CommandGroup heading="Projects">
        {projects.map(p => (
          <CommandItem key={p.id} value={p.workItem} onSelect={() => go(`/projects/${p.id}`)}>
            <ENTITY_ICONS.project className="text-muted-foreground" />
            <span className="flex-1 truncate">{p.workItem}</span>
          </CommandItem>
        ))}
      </CommandGroup>
    ),
  })
  if (notes.length > 0) groups.push({
    key: 'notes',
    items: notes.map(n => ({ label: n.title, keywords: 'note' })),
    node: (
      <CommandGroup heading="Notes">
        {notes.map(n => (
          <CommandItem key={n.id} value={`note ${n.id} ${n.title}`} onSelect={() => go(`/notebook?page=${n.id}`)}>
            <ENTITY_ICONS.note className="text-muted-foreground" />
            <span className="flex-1 truncate">{n.title || 'Untitled'}</span>
          </CommandItem>
        ))}
      </CommandGroup>
    ),
  })
  if (contacts.length > 0) groups.push({
    key: 'contacts',
    items: contacts.map(c => ({ label: c.name, keywords: 'contact' })),
    node: (
      <CommandGroup heading="Contacts">
        {contacts.map(c => (
          <CommandItem key={c.id} value={`contact ${c.id} ${c.name}`} onSelect={() => go(`/contacts?q=${encodeURIComponent(c.name)}`)}>
            <ENTITY_ICONS.contact className="text-muted-foreground" />
            <span className="flex-1 truncate">{c.name}</span>
          </CommandItem>
        ))}
      </CommandGroup>
    ),
  })
  const query = search.trim()
  const ordered = query
    ? groups.map((g, i) => ({ g, i, score: groupScore(g.items, query) })).sort((a, b) => b.score - a.score || a.i - b.i).map(x => x.g)
    : groups

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent showCloseButton={false} className="p-0 gap-0 max-w-lg overflow-hidden">
        <Command filter={paletteFilter}>
          <CommandInput value={search} onValueChange={setSearch} placeholder="Search projects, notes, contacts or jump to…" autoFocus />
          <CommandList className="max-h-[420px]">
            <CommandEmpty>No results found.</CommandEmpty>

            {ordered.map((g, i) => (
              <div key={g.key} className="contents">
                {i > 0 && <CommandSeparator />}
                {g.node}
              </div>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
