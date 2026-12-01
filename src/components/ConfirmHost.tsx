/**
 * ConfirmHost — renders askConfirm() questions (src/lib/confirm.ts) as an app
 * dialog. Mounted once beside <App /> so it works on every screen, including
 * the startup recovery screen, and above any open modal.
 */

import { useEffect, useState } from 'react'
import { setConfirmListener, type ConfirmRequest } from '@/lib/confirm'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

export function ConfirmHost() {
  const [queue, setQueue] = useState<ConfirmRequest[]>([])
  const current = queue[0] ?? null

  useEffect(() => setConfirmListener(req => setQueue(q => [...q, req])), [])

  const answer = (ok: boolean) => {
    current?.resolve(ok)
    setQueue(q => q.slice(1))
  }

  return (
    <Dialog open={!!current} onOpenChange={v => { if (!v) answer(false) }}>
      {current && (
        <DialogContent className="max-w-md" showCloseButton={false}
          onKeyDown={e => {
            // Esc answers this question only, never the modal behind it
            if (e.key === 'Escape') e.stopPropagation()
          }}>
          <DialogHeader>
            <DialogTitle>{current.title ?? 'Are you sure?'}</DialogTitle>
            <DialogDescription className="whitespace-pre-line">{current.message}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => answer(false)}>Cancel</Button>
            {/* Focused first, so Enter confirms as the browser's box did */}
            <Button autoFocus variant={current.destructive ? 'destructive' : 'default'} onClick={() => answer(true)}>
              {current.confirmLabel ?? 'OK'}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  )
}
