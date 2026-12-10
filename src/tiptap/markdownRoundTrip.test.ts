// @vitest-environment happy-dom
/**
 * Every note, journal entry, work log entry and description is saved by
 * turning the editor's content back into markdown. A bug there changes text
 * silently on each edit (3.32.0: "- **Title**" became "- Title**"). These tests
 * load markdown into the real editor setup, save it as the app does, and check:
 *   - saving is stable: a second save changes nothing (no slow corruption)
 *   - no words or numbers are lost
 *   - known-fragile patterns come back exactly as written
 * When a new kind of content breaks, add it to CORPUS (and to EXACT if its text
 * must come back unchanged).
 */

import { describe, it, expect, afterEach } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorMarkdown, markdownExtensions } from './markdownExtensions'

const editors: Editor[] = []
afterEach(() => { while (editors.length) editors.pop()!.destroy() })

function load(markdown: string): Editor {
  const editor = new Editor({ element: document.createElement('div'), extensions: markdownExtensions(), content: markdown })
  editors.push(editor)
  return editor
}

/** Loads and saves once, as opening and editing a note does. */
const save = (markdown: string) => editorMarkdown(load(markdown))

/** Letters and digits only, so escapes, entities and list markers don't count as changes. */
const words = (s: string) => s
  .replace(/&(lt|gt|amp|quot|#39);/g, ' ')
  .replace(/[^\p{L}\p{N}]/gu, '')

/** Must come back exactly as written. */
const EXACT = [
  '**Title**\n\n- a\n- b',
  '- **Title**\n  - a\n  - b',
  '## **Heading**',
  '> **quote**',
  '- [ ] **task**',
  '- [x] done',
  '1. **one**\n2. two',
  '- *italic item*',
  '- ==highlight item==',
  '- ~~strike item~~',
  '| **bold** | `code` |\n| --- | --- |\n| x | y |',
  'a\n\n\u00A0\n\n\u00A0\n\nb',
  '**Title**\\\n\u00A0\n\n- a',
  'line one\\\nline two',
  '[[Wiki Link]] and [[Other|alias]]',
  '- [[Wiki Link]]',
  '#tag and #other-tag',
  '[link](https://example.com/a_b_c)',
  '```\nconst re = /\\[a\\]/\n```',
  'use `\\[x\\]` here',
  '***both***',
  '**bold *nested* bold**',
  '![img](asset://abc.png?w=400)',
  '- level1\n  - level2\n    - level3',
  'snake_case_word and file_name_v2.txt',
  'Emoji ✅ and café',
  '5 < 6 and 7 > 3',
  'a -> b',
  'x &lt;div> y',
]

/** Any reformatting is allowed, but must be stable and keep every word. */
const CORPUS = [
  ...EXACT,
  'Price is $5 * 3 = $15',
  '<div>html</div>',
  '(c) (tm) ->',
  '1) paren list',
  '+ plus list',
  '* star list',
  'Tab\tseparated',
  '- a\n- b\n\n\n- c',
  '- [ ] task\n  - [ ] sub',
  '# H1\n## H2\n### H3',
  'Setext\n===',
  'C:\\Users\\path',
  '~tilde~',
  '\\*not italic\\*',
  'foo**bar**baz',
  'text\n\n---\n\nmore',
  '> quote\n>\n> para two',
  '50% done, #123 issue, email@example.com',
  '[ ] not a task',
]

describe('markdown round trip', () => {
  it.each(EXACT)('keeps %j exactly', md => {
    expect(save(md).trimEnd()).toBe(md)
  })

  it.each(CORPUS)('saves %j stably without losing words', md => {
    const once = save(md)
    expect(save(once)).toBe(once)
    expect(words(once)).toBe(words(md))
  })

  it('escapes only a < that could start HTML', () => {
    expect(save('<div>html</div>')).toBe('&lt;div>html&lt;/div>')
    expect(save('a &lt;!-- b')).toBe('a &lt;!-- b')
  })

  it('does not offer formatting that cannot be saved', () => {
    const names = load('x').extensionManager.extensions.map(e => e.name)
    expect(names).not.toContain('underline')
    expect(names.filter(n => n === 'link')).toHaveLength(1)
  })
})
