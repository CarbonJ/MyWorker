import { useEffect, useState } from 'react'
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

// cmdk never reorders groups (its group sort can't find them), so the
// Navigate group always lists first. Drop matches whose letters are only
// scattered across words (e.g. "task" in "calendar due dates schedule week")
// so a weak match there can't sit above a real one in a later group.
const MIN_SCORE = 0.1
const paletteFilter = (value: string, search: string, keywords?: string[]) => {
  const score = defaultFilter(value, search, keywords)
  return score >= MIN_SCORE ? score : 0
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

  const go = (path: string) => { navigate(path); onClose() }

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent showCloseButton={false} className="p-0 gap-0 max-w-lg overflow-hidden">
        <Command filter={paletteFilter}>
          <CommandInput placeholder="Search projects, notes, contacts or jump to…" autoFocus />
          <CommandList className="max-h-[420px]">
            <CommandEmpty>No results found.</CommandEmpty>

            <CommandGroup heading="Navigate">
              {PALETTE_SCREENS.map(({ label, path, keywords, icon: Icon }) => (
                <CommandItem key={path} value={`${label} ${keywords}`} onSelect={() => go(path)}>
                  <Icon className="text-muted-foreground" /> {label}
                </CommandItem>
              ))}
            </CommandGroup>

            <CommandSeparator />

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

            {projects.length > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup heading="Projects">
                  {projects.map(p => (
                    <CommandItem
                      key={p.id}
                      value={p.workItem}
                      onSelect={() => go(`/projects/${p.id}`)}
                    >
                      <ENTITY_ICONS.project className="text-muted-foreground" />
                      <span className="flex-1 truncate">{p.workItem}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}

            {notes.length > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup heading="Notes">
                  {notes.map(n => (
                    <CommandItem
                      key={n.id}
                      value={`note ${n.id} ${n.title}`}
                      onSelect={() => go(`/notebook?page=${n.id}`)}
                    >
                      <ENTITY_ICONS.note className="text-muted-foreground" />
                      <span className="flex-1 truncate">{n.title || 'Untitled'}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}

            {contacts.length > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup heading="Contacts">
                  {contacts.map(c => (
                    <CommandItem
                      key={c.id}
                      value={`contact ${c.id} ${c.name}`}
                      onSelect={() => go(`/contacts?q=${encodeURIComponent(c.name)}`)}
                    >
                      <ENTITY_ICONS.contact className="text-muted-foreground" />
                      <span className="flex-1 truncate">{c.name}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
