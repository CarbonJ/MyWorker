/**
 * Copy and paste that keeps formatting between the app's own text.
 *
 * The editor's paste handler (MarkdownField) normally reads the clipboard's
 * plain text as Markdown, so text from web pages and mail lands clean. But
 * text copied from the app's own *rendered* text has no Markdown in its plain
 * text (bold is just the words), so formatting was lost — even within the same
 * note. Two sources are therefore pasted from their HTML instead:
 *
 * - an editor (ProseMirror marks its clipboard HTML with `data-pm-slice`);
 * - a read-only view (WikiLinkContent), whose copy handler below writes HTML
 *   marked with APP_COPY_ATTR, with [[links]], #tags and images put back in
 *   the form the editor stores (a link is a button there, an image a blob URL).
 */

export const APP_COPY_ATTR = 'data-myworker-copy'

/** True when clipboard HTML came from one of the app's editors or rendered views. */
export function isAppClipboardHtml(html: string | undefined | null): boolean {
  return !!html && (html.includes('data-pm-slice') || html.includes(APP_COPY_ATTR))
}

/**
 * The selection inside `root` as HTML the editor can paste, with each element
 * carrying `data-md-source` replaced by that text and each `data-asset-src`
 * replaced by a plain <img>. The selection's ancestors (list, quote, bold…)
 * are kept around it so a part of a list still pastes as a list.
 */
export function selectionHtml(root: HTMLElement, sel: Selection): string | null {
  if (sel.isCollapsed || sel.rangeCount === 0) return null
  const range = sel.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return null

  let out: Node = range.cloneContents()
  // Re-wrap in the selection's ancestors (shallow copies), up to the view itself
  let anc: Node | null = range.commonAncestorContainer
  if (anc.nodeType !== Node.ELEMENT_NODE) anc = anc.parentNode
  while (anc && anc !== root && anc instanceof HTMLElement) {
    const shell = anc.cloneNode(false) as HTMLElement
    shell.appendChild(out)
    out = shell
    anc = anc.parentNode
  }
  const wrap = document.createElement('div')
  wrap.appendChild(out)
  restoreSources(wrap)
  return `<div ${APP_COPY_ATTR}="">${wrap.innerHTML}</div>`
}

/** Puts [[links]], #tags and images back as the editor stores them. */
export function restoreSources(el: HTMLElement): void {
  for (const node of Array.from(el.querySelectorAll<HTMLElement>('[data-md-source]'))) {
    node.replaceWith(document.createTextNode(node.dataset.mdSource ?? node.textContent ?? ''))
  }
  for (const node of Array.from(el.querySelectorAll<HTMLElement>('[data-asset-src]'))) {
    const img = document.createElement('img')
    img.setAttribute('src', node.dataset.assetSrc ?? '')
    node.replaceWith(img)
  }
}
