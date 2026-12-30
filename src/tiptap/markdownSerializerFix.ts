/**
 * Fixes the ways tiptap-markdown 0.9 changes text when it saves markdown.
 *
 * 1. Lost delimiters: it dropped the opening delimiter of bold/italic/highlight
 *    text at the start of a list item, task, quote or heading: "- **Title**"
 *    was saved as "- Title**", which reloads as plain or italic text with stray
 *    asterisks. Its own pass that moves whitespace out of marks records where a
 *    mark opens before the block prefix ("- ", "> ", "## ") is written, so it
 *    trims the wrong characters. prosemirror-markdown (1.11+) already moves that
 *    whitespace itself, so we serialize with its plain state instead.
 *
 * 2. Lost blank lines: markdown folds any run of blank lines into one paragraph
 *    break, and a line break at the end of a paragraph is dropped. An empty
 *    paragraph is saved as a line holding a non-breaking space (BLANK_LINE),
 *    and a trailing line break as "\" + newline + BLANK_LINE. On load, those
 *    placeholders are removed again (updateDOM), so the editor shows plain empty
 *    lines and the read-only views show a blank line.
 *
 * 3. Doubled prefixes: a line break inside a quote or list item was saved with
 *    the quote marker or indent twice ("> > a"), adding another level on every
 *    save. Line breaks are written as text (see nodes.hardBreak below).
 *
 * 3a. Loose checklists: every checklist was saved with a blank line between
 *    items (plain state without tightLists), so other markdown readers showed
 *    big gaps between tasks. Checklists are now saved tight.
 *
 * 4. Over-escaped HTML characters: every < and > was saved as &lt; / &gt;,
 *    so "5 < 6" and "->" read badly in the raw text and the Markdown copy.
 *    Only a "<" that could start an HTML tag or comment (<div>, </p>, <!--)
 *    needs it, since other markdown viewers (Obsidian) render raw HTML.
 *
 * Priority is below the Markdown extension's (100) so this runs after it has
 * created its serializer; replacing serializer.serialize covers getMarkdown()
 * and copying.
 */

import { Extension } from '@tiptap/core'
import { MarkdownSerializerState } from 'prosemirror-markdown'
import type { Node as PMNode } from '@tiptap/pm/model'

export const BLANK_LINE = ' '

type NodeSerializer = (state: SerializerState, node: PMNode, parent: PMNode, index: number) => void

interface SerializerState {
  renderContent: (content: PMNode) => void
  renderInline: (node: PMNode) => void
  closeBlock: (node: PMNode) => void
  write: (content?: string) => void
  text: (text: string, escape?: boolean) => void
  out: string
}

interface TiptapMarkdownSerializer {
  nodes: Record<string, NodeSerializer>
  marks: unknown
  serialize: (content: PMNode) => string
}

// The state's constructor and output are public at runtime but left out of
// prosemirror-markdown's type declarations.
const PlainState = MarkdownSerializerState as unknown as new (
  nodes: Record<string, NodeSerializer>, marks: unknown, options: { hardBreakNodeName: string, tightLists: boolean },
) => SerializerState

/** Escapes only a "<" that could open an HTML tag, comment or declaration. */
export function escapeHtmlStart(text: string): string {
  return text.replace(/<(?=[A-Za-z/!?])/g, '&lt;')
}

/** Whether anything other than empty paragraphs follows this child. */
function hasContentAfter(parent: PMNode, index: number): boolean {
  for (let i = index + 1; i < parent.childCount; i++) {
    const n = parent.child(i)
    if (n.type.name !== 'paragraph' || n.content.size > 0) return true
  }
  return false
}

/** Whether only hard breaks follow this child in its textblock. */
function isTrailingBreak(parent: PMNode, index: number): boolean {
  for (let i = index + 1; i < parent.childCount; i++) {
    if (parent.child(i).type.name !== 'hardBreak') return false
  }
  return true
}

export const MarkdownSerializerFix = Extension.create({
  name: 'markdownSerializerFix',
  priority: 50,

  addStorage() {
    return {
      markdown: {
        parse: {
          // Turn the saved placeholders back into empty lines
          updateDOM(element: HTMLElement) {
            element.querySelectorAll('p').forEach(p => {
              const last = p.lastChild
              if (last?.nodeType !== Node.TEXT_NODE || last.textContent !== BLANK_LINE) return
              const prev = last.previousSibling
              if (!prev || (prev.nodeType === Node.ELEMENT_NODE && (prev as Element).tagName === 'BR')) last.remove()
            })
          },
        },
      },
    }
  },

  onBeforeCreate() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const serializer = (this.editor.storage as any).markdown?.serializer as TiptapMarkdownSerializer | undefined
    if (!serializer) return
    serializer.serialize = content => {
      const nodes = { ...serializer.nodes }
      const paragraph = nodes.paragraph
      nodes.paragraph = (state, node, parent, index) => {
        // Empty lines between content (not inside lists, and not at the end of the note)
        if (node.content.size === 0 && !/item$/i.test(parent.type.name) && hasContentAfter(parent, index)) {
          state.write(BLANK_LINE)
          state.closeBlock(node)
          return
        }
        paragraph(state, node, parent, index)
      }
      const hardBreak = nodes.hardBreak
      nodes.hardBreak = (state, node, parent, index) => {
        // Tables keep tiptap-markdown's own handling
        if ((state as unknown as { inTable?: boolean }).inTable) return hardBreak(state, node, parent, index)
        // Written as text, not with write(): write() inside a paragraph leaves the
        // start-of-line flag set, so the quote marker or list indent was written
        // twice ("> a" + break became "> > a", growing on every save; "- a" became
        // "-   a"). As text, each following line gets its "> " or indent once.
        if (!isTrailingBreak(parent, index)) { state.text('\\\n', false); return }
        state.text('\\\n', false)
        if (index === parent.childCount - 1) state.text(BLANK_LINE, false)
      }
      nodes.text = (state, node) => {
        state.text(escapeHtmlStart(node.text ?? ''))
      }
      // tightLists: a list without its own "tight" attribute (checklists: tiptap-
      // markdown only gives bullet and numbered lists one) is written without
      // blank lines between items, as the Markdown extension is configured.
      // Before 4.7.4 every checklist was saved with a blank line after each item.
      const state = new PlainState(nodes, serializer.marks, { hardBreakNodeName: 'hardBreak', tightLists: true })
      state.renderContent(content)
      return state.out
    }
  },
})
