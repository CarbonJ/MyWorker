import { useMemo, useState } from 'react'
import { ChevronRight, Link2 } from 'lucide-react'
import { ENTITY_ICONS } from '@/lib/icons'
import { relatedNotes } from '@/lib/relatedNotes'
import { tagKey, tagLabel } from '@/lib/tags'
import type { NotebookPage } from '@/types'

/**
 * Below a notebook page: other pages sharing its #tags or [[links]], or linked
 * to or from it, most connected first, each with the reason. Clicking a tag
 * filters the Notebook list by it.
 */
export function RelatedNotes({ page, pages, onOpen, onTag }: {
  page: NotebookPage
  pages: NotebookPage[]
  onOpen: (id: number) => void
  onTag: (key: string) => void
}) {
  const [open, setOpen] = useState(false)
  const related = useMemo(() => relatedNotes(page, pages), [page, pages])
  if (related.length === 0) return null

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className={`flex items-center gap-1.5 text-xs font-medium transition-colors ${open ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
      >
        <ChevronRight className={`h-3 w-3 transition-transform ${open ? 'rotate-90' : ''}`} />
        <ENTITY_ICONS.note className="h-3 w-3" />
        Related notes ({related.length})
      </button>
      {open && (
        <ul className="mt-2 space-y-1">
          {related.map(r => (
            <li key={r.page.id} className="flex items-baseline gap-2 text-xs min-w-0">
              <button type="button" onClick={() => onOpen(r.page.id)} className="font-medium hover:underline truncate shrink-0 max-w-[40%] text-left">
                {r.page.title || 'Untitled'}
              </button>
              <span className="flex flex-wrap items-center gap-1 text-muted-foreground min-w-0">
                {r.tags.map(t => (
                  <button key={t} type="button" onClick={() => onTag(tagKey(t))} title="Show notes with this tag"
                    className="px-1.5 rounded bg-muted hover:bg-accent hover:text-foreground">#{tagLabel(t)}</button>
                ))}
                {r.links.map(l => <span key={l} className="px-1.5 rounded border">{l}</span>)}
                {r.direct && <span className="inline-flex items-center gap-0.5"><Link2 className="h-3 w-3" />linked</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
