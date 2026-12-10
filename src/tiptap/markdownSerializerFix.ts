/**
 * Works around a tiptap-markdown 0.9 bug that drops the opening delimiter of
 * bold/italic/highlight text at the start of a list item, task, quote or
 * heading: "- **Title**" is saved as "- Title**", which then reloads as plain
 * or italic text with stray asterisks.
 *
 * tiptap-markdown adds its own pass that moves whitespace out of marks, but it
 * records where a mark opens before the block prefix ("- ", "> ", "## ") is
 * written, so it trims the wrong characters. prosemirror-markdown (1.11+)
 * already moves that whitespace itself, so serializing with its plain state
 * gives the same output minus the bug.
 *
 * Must be listed after the Markdown extension (it replaces that extension's
 * serializer.serialize, which getMarkdown() and copying both call).
 */

import { Extension } from '@tiptap/core'
import { MarkdownSerializerState } from 'prosemirror-markdown'
import type { Node as PMNode } from '@tiptap/pm/model'

interface TiptapMarkdownSerializer {
  nodes: unknown
  marks: unknown
  serialize: (content: PMNode) => string
}

// The state's constructor and output are public at runtime but left out of
// prosemirror-markdown's type declarations.
const PlainState = MarkdownSerializerState as unknown as new (
  nodes: unknown, marks: unknown, options: { hardBreakNodeName: string },
) => { renderContent: (content: PMNode) => void; out: string }

export const MarkdownSerializerFix = Extension.create({
  name: 'markdownSerializerFix',
  onBeforeCreate() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const serializer = (this.editor.storage as any).markdown?.serializer as TiptapMarkdownSerializer | undefined
    if (!serializer) return
    serializer.serialize = content => {
      const state = new PlainState(serializer.nodes, serializer.marks, { hardBreakNodeName: 'hardBreak' })
      state.renderContent(content)
      return state.out
    }
  },
})
