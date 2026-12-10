import { toast } from 'sonner'

/**
 * Catch handler for reads that fill a screen: logs the error and says so,
 * instead of leaving the screen looking empty. Repeats of the same message
 * share one toast.
 */
export function loadFailed(what: string) {
  return (err: unknown) => {
    console.error(`[MyWorker] Couldn't load ${what}`, err)
    toast.error(`Couldn't load ${what}. Reload the page to try again.`, { id: `load-failed-${what}` })
  }
}
