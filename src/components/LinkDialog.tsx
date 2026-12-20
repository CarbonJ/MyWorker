/**
 * LinkDialog — the small Cmd/Ctrl+Shift+K "insert link" dialog used by MarkdownField.
 * Asks for the text to show (pre-filled from the selection) and the URL, and
 * hands both back; the editor turns them into a standard [text](url) link.
 */

import { useState } from 'react'
import { normalizeUrl } from '@/lib/utils'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export interface LinkDraft {
  text: string
  url: string
  /** Editing a link that already exists (offers Remove link). */
  existing: boolean
}

export function LinkDialog({ draft, onSubmit, onRemove, onClose }: {
  draft: LinkDraft | null
  onSubmit: (text: string, url: string) => void
  onRemove: () => void
  onClose: () => void
}) {
  return (
    <Dialog open={!!draft} onOpenChange={v => { if (!v) onClose() }}>
      {/* Keyed so each opening starts from that draft's text and URL */}
      {draft && <LinkForm key={`${draft.text}\u0000${draft.url}`} draft={draft} onSubmit={onSubmit} onRemove={onRemove} onClose={onClose} />}
    </Dialog>
  )
}

function LinkForm({ draft, onSubmit, onRemove, onClose }: {
  draft: LinkDraft
  onSubmit: (text: string, url: string) => void
  onRemove: () => void
  onClose: () => void
}) {
  const [text, setText] = useState(draft.text)
  const [url, setUrl] = useState(draft.url)

  const href = normalizeUrl(url)
  const submit = () => {
    if (!href) return
    onSubmit(text.trim() ? text : url.trim(), href)
  }

  return (
    // Above a fullscreen editor (z-[100]), which would otherwise hide it
    <DialogContent className="max-w-sm z-[120]" overlayClassName="z-[110]"
      // Focus the URL when text is already there (the usual case: text selected first)
      onOpenAutoFocus={e => {
        e.preventDefault()
        const field = document.getElementById(draft.text ? 'link-dialog-url' : 'link-dialog-text') as HTMLInputElement | null
        field?.focus()
        field?.select()
      }}
      onKeyDown={e => {
        // Esc closes only this dialog, not the one behind it
        if (e.key === 'Escape') e.stopPropagation()
      }}>
      <DialogHeader>
        <DialogTitle>{draft.existing ? 'Edit link' : 'Insert link'}</DialogTitle>
        <DialogDescription className="sr-only">The text to show and the address it opens.</DialogDescription>
      </DialogHeader>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); e.stopPropagation(); submit() }}>
        <div className="space-y-1">
          <Label htmlFor="link-dialog-text">Text to display</Label>
          <Input id="link-dialog-text" value={text} onChange={e => setText(e.target.value)} placeholder="Defaults to the URL"
            // No list of earlier entries: when it is showing, the browser takes the Enter that should insert the link
            autoComplete="off" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="link-dialog-url">URL</Label>
          <Input id="link-dialog-url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://…"
            autoComplete="off" spellCheck={false} />
        </div>
        <DialogFooter className="gap-2">
          {draft.existing && (
            <Button type="button" variant="ghost" className="mr-auto text-destructive hover:text-destructive" onClick={onRemove}>
              Remove link
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!href}>{draft.existing ? 'Update' : 'Insert'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
