// @vitest-environment happy-dom
/**
 * Pasting plain text into an editor, through the real paste handler and editor
 * setup: Markdown arrives formatted, each line stays a line, and nothing is
 * changed the way the old direct insert did (a pasted quote nested in another,
 * a line break and spaces before a nested list, a blank line before a table).
 */

import { describe, it, expect, afterEach } from 'vitest'
import { Editor } from '@tiptap/core'
import { Slice } from '@tiptap/pm/model'
import { editorMarkdown, markdownExtensions } from './markdownExtensions'
import { MarkdownTextPaste, cleanPastedText } from './pasteMarkdown'

const editors: Editor[] = []
afterEach(() => { while (editors.length) editors.pop()!.destroy() })

function editor(content = ''): Editor {
  const e = new Editor({ element: document.createElement('div'), extensions: [...markdownExtensions(), MarkdownTextPaste], content })
  editors.push(e)
  return e
}

/** A paste event as the browser sends it, run through the editor's paste handlers. */
function paste(e: Editor, data: Record<string, string>): boolean {
  let prevented = false
  const event = {
    clipboardData: { getData: (type: string) => data[type] ?? '', items: [] },
    preventDefault: () => { prevented = true },
  } as unknown as ClipboardEvent
  const handled = e.view.someProp('handlePaste', f => f(e.view, event, Slice.empty)) ?? false
  if (handled) expect(prevented).toBe(true)
  return handled
}

/** Pastes plain text into an empty editor and returns what is saved. */
function pasted(text: string): string {
  const e = editor()
  expect(paste(e, { 'text/plain': text })).toBe(true)
  return editorMarkdown(e).trimEnd()
}

describe('pasting Markdown text', () => {
  it.each([
    '- one\n- two\n  - nested',
    '1. a\n2. b',
    '| A | B |\n| --- | --- |\n| 1 | **2** |',
    '# Heading\n\nbody **bold** and *it*',
    '> quoted\\\n> more',
    '```js\nconst x = 1 < 2\n```',
    'see [[Budget Review]] and #risk-log',
    '[site](https://example.com)',
    '==hi==',
    '![img](asset://abc.png?w=400)',
    'para one\n\npara two',
    'para\n\n- list\n- two\n\nend',
  ])('%j arrives exactly as written', md => {
    expect(pasted(md)).toBe(md)
  })

  it('a pasted checklist is saved as written, without blank lines between items', () => {
    expect(pasted('- [ ] todo\n- [x] done')).toBe('- [ ] todo\n- [x] done')
    expect(pasted('- [ ] todo\r\n- [ ] next\r\n- [x] done\r\n')).toBe('- [ ] todo\n- [ ] next\n- [x] done')
    expect(pasted('- [ ] todo\n\n- [x] done')).toBe('- [ ] todo\n- [x] done')
  })

  it('a checklist from another app with invisible characters on its "blank" lines has no gaps', () => {
    const want = '- [ ] Alpha\n- [ ] Beta\n- [x] Gamma'
    for (const gap of ['\u00a0', '\u200b', ' \u00a0 ', '\ufeff', '\t', '\u00a0\n\n\u00a0', '\n\u00a0\n']) {
      const text = ['- [ ] Alpha', gap, '- [ ] Beta', gap, '- [x] Gamma'].join('\n')
      expect(pasted(text), JSON.stringify(gap)).toBe(want)
      expect(pasted(text.replace(/\n/g, '\r\n')), 'CRLF ' + JSON.stringify(gap)).toBe(want)
    }
    expect(pasted('- one\n\u00a0\n- two')).toBe('- one\n\n- two')
  })

  it('cleans only lines between list items, so a blank line between paragraphs is kept', () => {
    expect(cleanPastedText('Para one\n\n\u00a0\n\nPara two')).toBe('Para one\n\n\u00a0\n\nPara two')
    expect(cleanPastedText('- a\n\u00a0\nNot a list')).toBe('- a\n\u00a0\nNot a list')
    expect(cleanPastedText('- a\n  more\n\u200b\n- b')).toBe('- a\n  more\n\n- b')
    expect(cleanPastedText('1. a\r\n\u00a0\r\n2. b')).toBe('1. a\n\n2. b')
    expect(cleanPastedText('```\n- a\n\u00a0\n```')).toBe('```\n- a\n\u00a0\n```')
    expect(cleanPastedText('```\n- a\n\u00a0\n- b\n```\n- c\n\u00a0\n- d')).toBe('```\n- a\n\u00a0\n- b\n```\n- c\n\n- d')
    expect(cleanPastedText('a\u00a0b')).toBe('a\u00a0b')
  })

  it('keeps each line of pasted text (an address, an email) on its own line', () => {
    expect(pasted('Dana Lee\n12 Main St\nSpringfield')).toBe('Dana Lee\\\n12 Main St\\\nSpringfield')
    expect(pasted('> quoted\n> more')).toBe('> quoted\\\n> more')
    expect(pasted('- item one\n  continued')).toBe('- item one\\\n  continued')
    expect(pasted('**bold\nacross**')).toBe('**bold\\\nacross**')
  })

  it('leaves line breaks in code alone', () => {
    expect(pasted('```\na\nb\n```')).toBe('```\na\nb\n```')
  })

  it('keeps a bare URL as written (no link added)', () => {
    expect(pasted('https://example.com/a_b')).toBe('https://example.com/a_b')
  })

  it('pastes HTML-looking text as text, never as markup', () => {
    expect(pasted('<script>alert(1)</script> after')).toBe('&lt;script>alert(1)&lt;/script> after')
    expect(pasted('<b>raw</b>')).toBe('&lt;b>raw&lt;/b>')
  })

  it('pastes inline text into the line the cursor is on', () => {
    const e = editor('Before')
    e.commands.setTextSelection(e.state.doc.content.size - 1)
    paste(e, { 'text/plain': ' **pasted**' })
    expect(editorMarkdown(e).trimEnd()).toBe('Before **pasted**')
  })

  it('keeps the spaces around pasted words in the middle of a line', () => {
    const e = editor('ab')
    e.commands.setTextSelection(2)
    paste(e, { 'text/plain': ' *x* ' })
    expect(editorMarkdown(e).trimEnd()).toBe('a *x* b')
    paste(e, { 'text/plain': 'y' })
    expect(editorMarkdown(e).trimEnd()).toBe('a *x* yb')
  })

  it('pasting a list into a list item adds items, not a list inside the item', () => {
    const e = editor('- first')
    e.commands.setTextSelection(e.state.doc.content.size - 2)
    e.commands.splitListItem('listItem')
    paste(e, { 'text/plain': '- second\n- third' })
    expect(editorMarkdown(e).trimEnd()).toMatch(/^- first\n- second\n- third$/)
  })

  it('what is pasted saves the same way again (no slow change on later saves)', () => {
    for (const md of ['> a\n> b', '- a\n  - b\n- c', '| A |\n| --- |\n| x |', 'x\ny']) {
      const once = pasted(md)
      const reloaded = editor(once)
      expect(editorMarkdown(reloaded).trimEnd()).toBe(once)
    }
  })

  it('text copied from the app itself is left to the normal HTML paste', () => {
    const e = editor()
    expect(paste(e, { 'text/plain': 'Signed off', 'text/html': '<p data-pm-slice="1 1 []"><strong>Signed</strong> off</p>' })).toBe(false)
    expect(paste(e, { 'text/plain': 'x', 'text/html': '<p data-myworker-copy="1">x</p>' })).toBe(false)
  })

  it('HTML copied from another app is ignored; its Markdown text is used', () => {
    expect((() => {
      const e = editor()
      paste(e, { 'text/plain': '**bold**', 'text/html': '<p style="color:red">**bold**</p>' })
      return editorMarkdown(e).trimEnd()
    })()).toBe('**bold**')
  })

  it('an empty clipboard does nothing', () => {
    expect(paste(editor(), {})).toBe(false)
  })
})
