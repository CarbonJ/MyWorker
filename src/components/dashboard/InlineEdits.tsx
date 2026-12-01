/**
 * Small in-place editors for the Dashboard: a RAG picker and the status
 * comment. Clicks and keys stay inside, so they work in clickable table rows.
 */

import { useState } from 'react'
import { Pencil } from 'lucide-react'
import type { RagStatus } from '@/types'
import { RagBadge } from '@/components/RagBadge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RAG_OPTIONS } from '@/lib/colors'
import { cn } from '@/lib/utils'

const stop = (e: React.SyntheticEvent) => e.stopPropagation()

export function RagPicker({ value, onChange }: { value: RagStatus; onChange: (rag: RagStatus) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" onClick={stop} title="Change RAG" className="rounded-full hover:ring-2 hover:ring-primary/30 transition-shadow">
          <RagBadge status={value} />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-1 flex flex-col gap-0.5" align="start" onClick={stop}>
        {RAG_OPTIONS.map(o => (
          <button key={o.value} type="button"
            className={cn('px-2 py-1 rounded text-left hover:bg-accent', o.value === value && 'bg-accent')}
            onClick={() => { setOpen(false); if (o.value !== value) onChange(o.value) }}>
            <RagBadge status={o.value} />
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}

/**
 * The status comment, shown as text; click to edit. Enter or leaving the field
 * saves, Shift+Enter adds a line, Esc cancels.
 */
export function StatusCommentEdit({ value, onSave, className, display }: {
  value: string
  onSave: (text: string) => void
  className?: string
  /** How the text looks when not editing (defaults to plain small text) */
  display?: React.ReactNode
}) {
  const [draft, setDraft] = useState<string | null>(null)

  const commit = () => {
    if (draft !== null && draft.trim() !== value.trim()) onSave(draft.trim())
    setDraft(null)
  }

  if (draft !== null) {
    return (
      <textarea
        autoFocus
        rows={Math.min(5, Math.max(2, Math.ceil(draft.length / 60)))}
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onClick={stop}
        onBlur={commit}
        onKeyDown={e => {
          e.stopPropagation()
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commit() }
          if (e.key === 'Escape') { e.preventDefault(); setDraft(null) }
        }}
        onFocus={e => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
        className={cn('w-full rounded-md border border-input bg-background px-2 py-1 text-xs resize-none outline-none focus-visible:ring-2 focus-visible:ring-ring/50', className)}
        placeholder="Status comment"
      />
    )
  }

  return (
    // A div, not a button: `display` may hold its own buttons (the table's expand toggle)
    <div role="button" tabIndex={0} title="Edit status comment"
      onClick={e => { stop(e); setDraft(value) }}
      onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); e.stopPropagation(); setDraft(value) } }}
      className={cn('group/status w-full text-left rounded px-1 -mx-1 cursor-text hover:bg-accent/60 transition-colors', className)}>
      {display ?? (value
        ? <span className="text-xs text-muted-foreground whitespace-pre-line">{value}</span>
        : <span className="text-xs text-muted-foreground/60 italic">Add a status comment</span>)}
      <Pencil className="inline h-3 w-3 ml-1 opacity-0 group-hover/status:opacity-60 align-baseline" />
    </div>
  )
}
