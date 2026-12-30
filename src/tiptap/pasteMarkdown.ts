/**
 * Pasting plain text: it is read as Markdown, so a list, table or **bold**
 * copied from elsewhere arrives formatted, and each line stays a line.
 * MarkdownField adds this after its image paste; pasteMarkdown.test.ts tests
 * it with the real editor setup.
 *
 * The parsed HTML goes through ProseMirror's own paste parsing (view.pasteHTML),
 * which fits the content to where it lands; this handler then inserts that
 * fitted slice. Inserting the parsed slice directly (before 4.2.2) nested a
 * pasted quote inside another, put a line break and stray spaces before a
 * nested list, doubled the space after a checkbox and left a blank line before
 * a table. The insert is not marked as a paste, so paste rules (a bare URL
 * becoming a link) leave the text as it was written.
 */

import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { Slice } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { isAppClipboardHtml } from '@/lib/richCopy'

const BLOCK = new Set(['UL', 'OL', 'TABLE', 'BLOCKQUOTE', 'P', 'PRE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR', 'DIV'])

/**
 * HTML for Markdown text, from the editor's own Markdown parser. A single line
 * break inside a paragraph becomes a line break (Markdown would join the lines,
 * but pasted text such as an address or an email keeps its lines); code is left alone.
 */
export function markdownToPasteHtml(editor: Editor, text: string): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const html: string = (editor.storage as any).markdown.parser.parse(text)
  const root = document.createElement('div')
  root.innerHTML = html
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!(n.parentElement?.closest('pre, code'))) texts.push(n as Text)
  }
  for (const t of texts) {
    const value = t.data
    if (!value.includes('\n')) continue
    const next = t.nextSibling
    // A newline before a block (a nested list) or at the end of its block is layout, not a line break
    const endsBlock = !next || (next.nodeType === Node.ELEMENT_NODE && BLOCK.has((next as Element).tagName))
    const body = endsBlock ? value.replace(/\n+$/, '') : value
    const parts = body.split('\n')
    if (parts.length === 1) { t.data = body; continue }
    const frag = document.createDocumentFragment()
    parts.forEach((p, i) => {
      if (i > 0) frag.appendChild(document.createElement('br'))
      if (p) frag.appendChild(document.createTextNode(p))
    })
    t.replaceWith(frag)
  }
  return root.innerHTML
}

// A line that looks blank: only spaces and invisible characters (non-breaking
// and other Unicode spaces, zero-width spaces/joiners, the BOM).
const LOOKS_BLANK = /^[\s\u00a0\u1680\u2000-\u200d\u2028\u2029\u202f\u205f\u2060\u3000\ufeff]*$/
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/

/**
 * Text copied from other apps (Outlook, Teams, Copilot, web pages) often has
 * "blank" lines holding a non-breaking or zero-width space. Markdown reads such
 * a line as text, so between list items it became an extra line in each task
 * (big gaps that can't be seen in the raw text). Between list items, such a line
 * is made truly blank; elsewhere it is left alone, so a deliberate blank line
 * between paragraphs (the app saves one as a non-breaking-space line) is kept.
 * Code blocks are left alone. Windows line endings become plain newlines.
 */
export function cleanPastedText(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  // Lines inside a ``` / ~~~ code block are never changed
  let fence: string | null = null
  const inCode = lines.map(l => {
    const m = /^\s{0,3}(`{3,}|~{3,})/.exec(l)
    if (fence) { if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null; return true }
    if (m) { fence = m[1]; return true }
    return false
  })
  const blank = lines.map((l, i) => !inCode[i] && LOOKS_BLANK.test(l))
  const nearest = (i: number, step: number) => {
    for (let j = i + step; j >= 0 && j < lines.length; j += step) if (!blank[j]) return inCode[j] ? null : lines[j]
    return null
  }
  return lines.map((l, i) => {
    if (!blank[i] || l === '') return l
    const before = nearest(i, -1), after = nearest(i, 1)
    return before !== null && after !== null && LIST_ITEM.test(after) && (LIST_ITEM.test(before) || /^\s/.test(before)) ? '' : l
  }).join('\n')
}

/** Set while pasteHTML runs, so the handler inserts the slice it fitted. */
let fitting: { view: EditorView, lead: string, trail: string } | null = null

function insertFitted(view: EditorView, slice: Slice, lead: string, trail: string): void {
  const single = slice.openStart === 0 && slice.openEnd === 0 && slice.content.childCount === 1
    ? slice.content.firstChild : null
  const from = view.state.selection.from
  const tr = single ? view.state.tr.replaceSelectionWith(single, false) : view.state.tr.replaceSelection(slice)
  // Pasted words joining a line keep the spaces around them ("word " pasted before
  // another word); HTML parsing drops them.
  const inline = !single && slice.openStart > 0 && slice.content.childCount === 1 && slice.content.firstChild!.isTextblock
  if (inline) {
    if (trail) tr.insertText(trail, tr.selection.from)
    if (lead) tr.insertText(lead, from)
  }
  view.dispatch(tr.scrollIntoView())
}

/** Paste Markdown text at the selection. Returns false if the editor didn't take it. */
export function pasteMarkdown(view: EditorView, editor: Editor, raw: string): boolean {
  const text = cleanPastedText(raw)
  const oneLine = !text.includes('\n')
  fitting = {
    view,
    lead: oneLine ? (/^ +/.exec(text)?.[0] ?? '') : '',
    trail: oneLine ? (/ +$/.exec(text)?.[0] ?? '') : '',
  }
  try {
    return view.pasteHTML(markdownToPasteHtml(editor, text))
  } finally {
    fitting = null
  }
}

/** The paste handler for text (images are handled before it, in MarkdownField). */
export function handleTextPaste(editor: Editor, view: EditorView, event: ClipboardEvent, slice: Slice): boolean {
  if (fitting?.view === view) {
    const { lead, trail } = fitting
    fitting = null
    insertFitted(view, slice, lead, trail)
    return true
  }
  // Copied from the app's own editors or rendered text: paste its HTML, which
  // keeps the formatting (its plain text has no Markdown). See src/lib/richCopy.ts.
  if (isAppClipboardHtml(event.clipboardData?.getData('text/html'))) return false
  const text = event.clipboardData?.getData('text/plain')
  if (!text) return false
  event.preventDefault()
  return pasteMarkdown(view, editor, text)
}

export const MarkdownTextPaste = Extension.create({
  name: 'markdownTextPaste',
  addProseMirrorPlugins() {
    const editor = this.editor
    return [new Plugin({
      key: new PluginKey('markdownTextPaste'),
      props: { handlePaste: (view, event, slice) => handleTextPaste(editor, view, event, slice) },
    })]
  },
})
