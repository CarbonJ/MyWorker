// ── Dropdown Option List Manager ─────────────────────────────────────────────
// Manages one user-editable option list (priorities, areas, statuses):
// add, rename, recolour, reorder and delete, with usage-count warnings. For
// statuses, also which one means "done" (what Mark Complete sets) and which
// means "on hold" (snoozed on the Dashboard).
// Extracted from Settings.tsx.

import { useState } from 'react'
import { toast } from 'sonner'
import {
  getDropdownOptions,
  createDropdownOption,
  updateDropdownOption,
  deleteDropdownOption,
  reorderDropdownOptions,
  getOptionUsageCount,
  setStatusRole,
  type StatusRole,
} from '@/db/dropdownOptions'
import type { DropdownOption, DropdownType } from '@/types'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { useDataLoader } from '@/hooks/useDataLoader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ColorPicker } from './ColorPicker'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { askConfirm } from '@/lib/confirm'

export function OptionList({ type, title }: { type: DropdownType; title: string }) {
  const { handleError } = useErrorHandler()
  const [newLabel, setNewLabel] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editLabel, setEditLabel] = useState('')
  const [editColor, setEditColor] = useState('')

  // type is fixed for the lifetime of each OptionList instance
  const { data, reload: load } = useDataLoader(() => getDropdownOptions(type), 'Failed to load options')
  const options = data ?? []

  const handleAdd = async () => {
    if (!newLabel.trim()) return
    if (options.some(o => o.label.toLowerCase() === newLabel.trim().toLowerCase())) {
      toast.warning(`"${newLabel.trim()}" already exists`)
      return
    }
    try {
      await createDropdownOption(type, newLabel.trim())
      setNewLabel('')
      load()
    } catch (err) {
      handleError(err, 'Failed to add option')
    }
  }

  const handleSaveEdit = async (id: number, sortOrder: number) => {
    if (!editLabel.trim()) return
    try {
      await updateDropdownOption(id, editLabel.trim(), sortOrder, editColor)
      setEditingId(null)
      load()
    } catch (err) {
      handleError(err, 'Failed to update option')
    }
  }

  const handleColorChange = async (opt: DropdownOption, color: string) => {
    try {
      await updateDropdownOption(opt.id, opt.label, opt.sortOrder, color)
      load()
    } catch (err) {
      handleError(err, 'Failed to update color')
    }
  }

  const roleOf = (opt: DropdownOption): StatusRole => opt.isDone ? 'done' : opt.isHold ? 'hold' : null

  /** Each role belongs to one status: choosing it here takes it from the other. */
  const handleSetRole = async (opt: DropdownOption, role: StatusRole) => {
    if (role === roleOf(opt)) return
    const previous = role && options.find(o => o.id !== opt.id && roleOf(o) === role)
    try {
      await setStatusRole(opt.id, role)
      const moved = previous ? ` (no longer "${previous.label}")` : ''
      if (role === 'done') toast.success(`Mark Complete now sets the status to "${opt.label}"${moved}`)
      else if (role === 'hold') toast.success(`Projects set to "${opt.label}" are on hold on the Dashboard${moved}`)
      else toast.success(`"${opt.label}" is an ordinary status now`)
      load()
    } catch (err) {
      handleError(err, 'Failed to change the status role')
    }
  }

  const handleDelete = async (opt: DropdownOption) => {
    const usageCount = await getOptionUsageCount(opt.id, type)
    const noun = type === 'priority' ? 'priority' : type === 'product_area' ? 'area' : 'status'
    const doneNote = opt.isDone ? '\n\nIt is the done status: until you choose another, Mark Complete will leave a project\'s status unchanged.'
      : opt.isHold ? '\n\nIt is the on-hold status: projects that have it will show on the Dashboard again.' : ''
    const msg = (usageCount > 0
      ? `"${opt.label}" is used by ${usageCount} project${usageCount !== 1 ? 's' : ''} or task${usageCount !== 1 ? 's' : ''}. Deleting it will clear that ${noun} from those items. Continue?`
      : `Delete "${opt.label}"?`) + doneNote
    if (!(await askConfirm(msg, { title: 'Delete?', confirmLabel: 'Delete', destructive: true }))) return
    try {
      await deleteDropdownOption(opt.id)
      load()
    } catch (err) {
      handleError(err, 'Failed to delete option')
    }
  }

  const moveUp = async (index: number) => {
    if (index === 0) return
    const reordered = [...options]
    ;[reordered[index - 1], reordered[index]] = [reordered[index], reordered[index - 1]]
    await reorderDropdownOptions(reordered.map(o => o.id))
    load()
  }

  const moveDown = async (index: number) => {
    if (index === options.length - 1) return
    const reordered = [...options]
    ;[reordered[index], reordered[index + 1]] = [reordered[index + 1], reordered[index]]
    await reorderDropdownOptions(reordered.map(o => o.id))
    load()
  }

  return (
    <div className="space-y-3">
      <h3 className="font-medium">{title}</h3>
      {type === 'project_status' && (
        <p className="text-xs text-muted-foreground">
          Mark one status <span className="font-medium">Done</span> (what Mark Complete sets) and one <span className="font-medium">On hold</span> (projects
          with it are snoozed on the Dashboard until their status changes). Choosing a role for another status moves it there. Renaming is fine.
          {options.length > 0 && !options.some(o => o.isDone) && (
            <span className="text-amber-700 dark:text-amber-400"> No status is marked Done yet.</span>
          )}
        </p>
      )}

      <div className="divide-y divide-border border rounded-md">
        {options.length === 0 && (
          <p className="px-3 py-4 text-sm text-muted-foreground text-center">No options yet.</p>
        )}
        {options.map((opt, i) => (
          <div key={opt.id} className="flex items-center gap-2 px-3 py-2">
            {editingId === opt.id ? (
              <>
                <Input
                  value={editLabel}
                  onChange={e => setEditLabel(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleSaveEdit(opt.id, opt.sortOrder)}
                  className="h-7 text-sm flex-1"
                  autoFocus
                />
                <ColorPicker value={editColor} onChange={setEditColor} />
                <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => handleSaveEdit(opt.id, opt.sortOrder)}>Save</Button>
                <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setEditingId(null)}>Cancel</Button>
              </>
            ) : (
              <>
                <span className="flex-1 text-sm">{opt.label}</span>
                {type === 'project_status' && (
                  <Select value={roleOf(opt) ?? 'none'} onValueChange={v => handleSetRole(opt, v === 'none' ? null : v as StatusRole)}>
                    <SelectTrigger size="sm" title="What this status means: Done (Mark Complete sets it) or On hold (snoozed on the Dashboard)"
                      className={cn('h-6 w-[96px] px-2 text-[11px] font-semibold uppercase tracking-wide',
                        opt.isDone ? 'bg-green-100 text-green-800 border-green-300 dark:bg-green-900/50 dark:text-green-200 dark:border-green-800'
                          : opt.isHold ? 'bg-violet-100 text-violet-800 border-violet-300 dark:bg-violet-900/40 dark:text-violet-200 dark:border-violet-800'
                            : 'text-muted-foreground font-normal normal-case tracking-normal')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper" align="end">
                      <SelectItem value="none">No role</SelectItem>
                      <SelectItem value="done">✓ Done</SelectItem>
                      <SelectItem value="hold">⏸ On hold</SelectItem>
                    </SelectContent>
                  </Select>
                )}
                <ColorPicker value={opt.color} onChange={color => handleColorChange(opt, color)} />
                <button onClick={() => moveUp(i)} disabled={i === 0} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-xs px-1">↑</button>
                <button onClick={() => moveDown(i)} disabled={i === options.length - 1} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-xs px-1">↓</button>
                <button onClick={() => { setEditingId(opt.id); setEditLabel(opt.label); setEditColor(opt.color) }} className="text-xs text-muted-foreground hover:text-foreground px-1">Edit</button>
                <button onClick={() => handleDelete(opt)} className="text-xs text-destructive hover:text-destructive/80 px-1">Delete</button>
              </>
            )}
          </div>
        ))}
      </div>

      <div className="flex gap-2">
        <Input
          value={newLabel}
          onChange={e => setNewLabel(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleAdd()}
          placeholder={`New ${title.toLowerCase()} option…`}
          className="flex-1"
        />
        <Button onClick={handleAdd} disabled={!newLabel.trim()}>Add</Button>
      </div>
    </div>
  )
}
