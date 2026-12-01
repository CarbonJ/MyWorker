/**
 * askConfirm — the in-app replacement for window.confirm().
 *
 * The browser's own confirm box is headed with the site address ("localhost:3000
 * says"), even in an installed app window. This shows the app's dialog instead
 * (ConfirmHost, mounted once in main.tsx) and resolves true when confirmed.
 */

export interface ConfirmOptions {
  /** Heading; defaults to "Are you sure?" */
  title?: string
  /** Label of the confirm button; defaults to "OK" */
  confirmLabel?: string
  /** Red confirm button, for deletes and discards */
  destructive?: boolean
}

export interface ConfirmRequest extends ConfirmOptions {
  message: string
  resolve: (ok: boolean) => void
}

let listener: ((req: ConfirmRequest) => void) | null = null

/** Called by ConfirmHost; returns the unsubscribe. */
export function setConfirmListener(fn: (req: ConfirmRequest) => void): () => void {
  listener = fn
  return () => { if (listener === fn) listener = null }
}

export function askConfirm(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  // Before the host has mounted, fall back to the browser's box rather than lose the question
  if (!listener) return Promise.resolve(window.confirm(message))
  const show = listener
  return new Promise(resolve => show({ ...options, message, resolve }))
}
