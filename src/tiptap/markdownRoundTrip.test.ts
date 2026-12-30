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
import { repairDoubledQuotes } from '@/lib/quoteRepair'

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
  // A line break (Shift+Enter) inside a quote or list (4.2.2: "> a" gained a "> " every save)
  '> a\\\n> b',
  '- a\\\n  b',
  '1. a\\\n   b',
  '- [ ] a\\\n  b',
  '> - a\\\n>   b\n> - c',
  '> **a**\\\n> *b*',
  'x\\\ny\\\nz',
  '> a\\\n> \u00A0\n\nafter',
  '- a\\\n  \u00A0\n- b',
  // Patterns together, as real notes have them
  '> **Note:** see [[Budget Review]] and #risk-log',
  '> - quoted list\n> - with **bold**',
  '## Plan for [[Budget Review]] #q3',
  '1. one\n   - nested bullet\n2. two',
  '| [[Vendor Review]] | #risk-log |\n| --- | --- |\n| **bold** | `code [[x]]` |',
  '- **Owner:** [[Dana Lee]]\n- *Due:* ==Friday==',
  '> quote\n\n- list after quote\n\n```\ncode after list\n```',
  '- [x] ~~done~~ [[Old Project]]',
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
  // A nested checklist is saved with a blank line between items (displays the same)
  '- [ ] Call [[Dana Lee]] about #vendor-risk\n  - [ ] sub with `code`',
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

  it('a long note mixing everything is unchanged after many saves', () => {
    // Written as the editor saves it
    const note = [
      '# Vendor review',
      '',
      '**Owner:** [[Dana Lee]] · #vendor-risk #q3',
      '',
      '> **Decision:** go ahead\\',
      '> with conditions',
      '',
      '- [ ] Send [[Budget Review]] pack\\',
      '  by Friday',
      '  - [ ] attach `contract_v2.pdf`',
      '- [x] ~~Call legal~~',
      '',
      '1. First, *then*',
      '2. ==Second==',
      '',
      '| Risk | Owner |',
      '| --- | --- |',
      '| **High** | [[Dana Lee]] |',
      '',
      '```',
      'const x = "[[not a link]] #not-a-tag"',
      '```',
      '',
      '![chart](asset://chart.png?w=400)',
      '',
      '\u00A0',
      '',
      'Cost: 5 < 6, a -> b, snake_case',
    ].join('\n')
    let saved = save(note)
    expect(saved.trimEnd()).toBe(note)
    for (let i = 0; i < 5; i++) saved = save(saved)
    expect(saved.trimEnd()).toBe(note)
  })

  it('a checklist is saved without blank lines between items (before 4.7.4 each item had one)', () => {
    const tight = '- [ ] Alpha\n- [ ] Beta [[Dana Lee]] #risk\n  - [ ] sub\n- [x] Gamma'
    expect(save(tight)).toBe(tight)
    // A checklist saved by an older version tightens on its next save, keeping every word
    expect(save('- [ ] Alpha\n\n- [ ] Beta [[Dana Lee]] #risk\n\n  - [ ] sub\n\n- [x] Gamma')).toBe(tight)
    // An item with a second paragraph keeps it and is stable
    const twoParas = save('- [ ] Alpha\n\n  more about alpha\n\n- [ ] Beta')
    expect(words(twoParas)).toBe(words('Alpha more about alpha Beta'))
    expect(save(twoParas)).toBe(twoParas)
    // A blank line written after the list stays; bullet lists are as before
    expect(save('- [ ] a\n- [ ] b\n\n\u00A0\n\nafter')).toBe('- [ ] a\n- [ ] b\n\n\u00A0\n\nafter')
    expect(save('- a\n- b')).toBe('- a\n- b')
    expect(save('- a\n\n- b')).toBe('- a\n\n- b')
  })

  it('a quote damaged by the old line-break bug loads nested; repaired, it loads as one quote and saves unchanged', () => {
    for (const damaged of ['> > a\\\n> b', '> > > > a\\\n> > b', '> > a\\\n> > b', '> - > a\\\n>   b']) {
      expect(load(damaged).getHTML().match(/<blockquote>/g)!.length, damaged).toBeGreaterThan(1)
      const repaired = repairDoubledQuotes(damaged)
      expect(load(repaired).getHTML().match(/<blockquote>/g), damaged).toHaveLength(1)
      expect(save(repaired).trimEnd()).toBe(repaired)
    }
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
