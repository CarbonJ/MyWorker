/**
 * Copy a report for email: the clipboard gets formatted HTML (Outlook, Teams
 * and Word paste real headings and bold) plus a plain-text version, so no raw
 * Markdown marks reach the reader. Styles are inline because mail clients drop
 * style sheets.
 */

import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { reportPlainText } from './report'

const STYLES: Record<string, string> = {
  h1: 'font-size:18pt;margin:0 0 4pt 0;',
  h2: 'font-size:14pt;margin:16pt 0 4pt 0;border-bottom:1px solid #ccc;padding-bottom:2pt;',
  h3: 'font-size:12pt;margin:12pt 0 2pt 0;',
  p: 'margin:0 0 6pt 0;',
  ul: 'margin:0 0 6pt 0;',
}

/** The report as email-ready HTML. */
export function reportEmailHtml(markdown: string): string {
  const safe = DOMPurify.sanitize(marked.parse(markdown, { gfm: true }) as string)
  const box = document.createElement('div')
  box.innerHTML = safe
  for (const [tag, style] of Object.entries(STYLES)) {
    for (const el of box.querySelectorAll<HTMLElement>(tag)) el.setAttribute('style', style)
  }
  return `<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt;color:#222;">${box.innerHTML}</div>`
}

/** Puts the report on the clipboard as HTML and plain text. */
export async function copyReportForEmail(markdown: string): Promise<void> {
  const html = reportEmailHtml(markdown)
  const text = reportPlainText(markdown)
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
    await navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([text], { type: 'text/plain' }),
    })])
  } else {
    await navigator.clipboard.writeText(text)
  }
}
