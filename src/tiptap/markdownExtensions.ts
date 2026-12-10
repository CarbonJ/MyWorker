/**
 * The editor extensions that decide how text is turned into markdown and back.
 * Shared by MarkdownField and markdownRoundTrip.test.ts, so the test checks the
 * exact setup the app saves notes with. Editor-only behaviour (placeholder,
 * paste handling, wiki-link suggestions) stays in MarkdownField.
 */

import StarterKit from '@tiptap/starter-kit'
import { Markdown } from 'tiptap-markdown'
import Link from '@tiptap/extension-link'
import Highlight from '@tiptap/extension-highlight'
import Typography from '@tiptap/extension-typography'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { Table as TipTapTable, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import markdownItMark from 'markdown-it-mark'
import { AssetImage } from '@/tiptap/assetImage'
import { MarkdownSerializerFix } from '@/tiptap/markdownSerializerFix'
import { unescapeMarkdown } from '@/lib/markdownEscapes'
import type { Editor } from '@tiptap/core'

// Extend Highlight with tiptap-markdown serializer so ==text== roundtrips correctly.
const HighlightMarkdown = Highlight.extend({
  addStorage() {
    return {
      markdown: {
        serialize: { open: '==', close: '==', mixable: true, expelEnclosingWhitespace: true },
        parse: {
          setup(md: { use: (plugin: unknown) => void }) {
            md.use(markdownItMark)
          },
        },
      },
    }
  },
})

export function markdownExtensions() {
  return [
    // Code is not prose: no spellcheck squiggles inside it
    StarterKit.configure({
      code: { HTMLAttributes: { spellcheck: 'false' } },
      codeBlock: { HTMLAttributes: { spellcheck: 'false' } },
      // Link is configured below; StarterKit's own copy would run alongside it
      // with autolink and open-on-click on. Underline can't be saved as
      // markdown (html: false), so Ctrl+U would format text only until reload.
      link: false,
      underline: false,
    }),
    Markdown.configure({ html: false, tightLists: true }),
    MarkdownSerializerFix,
    Link.configure({ openOnClick: false, autolink: false }),
    TipTapTable.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    HighlightMarkdown,
    Typography,
    TaskList,
    TaskItem.configure({ nested: true }),
    AssetImage,
  ]
}

/** The markdown saved for the editor's current content. */
export function editorMarkdown(editor: Editor): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return unescapeMarkdown((editor.storage as any).markdown.getMarkdown())
}
