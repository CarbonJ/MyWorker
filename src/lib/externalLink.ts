/**
 * Web links in the editor. A click on one opens it in a new browser tab (an
 * installed app window hands it to the browser). Only http(s) and mailto
 * addresses are opened; anything else (javascript:, data:, asset://) is ignored.
 */
export function externalHref(href: string | null | undefined): string | null {
  if (!href) return null
  const h = href.trim()
  return /^(https?:\/\/|mailto:)/i.test(h) ? h : null
}

/** Opens a web link the way a read-only note's link does: new tab, no opener. */
export function openExternal(href: string): void {
  const a = document.createElement('a')
  a.href = href
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  a.click()
}
