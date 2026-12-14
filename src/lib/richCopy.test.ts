// @vitest-environment happy-dom
/**
 * Copying the app's rendered text and pasting it into an editor keeps its
 * formatting, [[links]], #tags and images (it used to paste as plain words).
 */

import { describe, it, expect, afterEach } from 'vitest'
import { Editor } from '@tiptap/core'
import { DOMParser as PMDOMParser } from '@tiptap/pm/model'
import { editorMarkdown, markdownExtensions } from '@/tiptap/markdownExtensions'
import { isAppClipboardHtml, selectionHtml } from './richCopy'

const editors: Editor[] = []
afterEach(() => { while (editors.length) editors.pop()!.destroy() })

/** Pastes HTML into an empty editor the way ProseMirror does, and saves. */
function pasteHtml(html: string): string {
  const editor = new Editor({ element: document.createElement('div'), extensions: markdownExtensions(), content: '' })
  editors.push(editor)
  const el = document.createElement('div')
  el.innerHTML = html
  const slice = PMDOMParser.fromSchema(editor.schema).parseSlice(el)
  editor.view.dispatch(editor.state.tr.replaceSelection(slice))
  return editorMarkdown(editor)
}

/** Rendered text, as WikiLinkContent produces it. */
function rendered(): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = [
    '<p>Plain <strong>bold</strong> and <em>soft</em> with ',
    '<button data-md-source="[[Budget Review]]">Budget Review</button> ',
    '<button data-md-source="#risk-log">#risk log</button></p>',
    '<ul><li>first</li><li>second <strong>item</strong></li></ul>',
    '<p><span data-asset-src="asset://pic.png?w=50"><img src="blob:x"></span></p>',
  ].join('')
  document.body.appendChild(root)
  return root
}

function selectAll(root: HTMLElement, from: Node = root, to: Node = root): Selection {
  const sel = window.getSelection()!
  const range = document.createRange()
  range.setStartBefore(from === root ? root.firstChild! : from)
  range.setEndAfter(to === root ? root.lastChild! : to)
  sel.removeAllRanges()
  sel.addRange(range)
  return sel
}

describe('copying rendered text', () => {
  it('pastes back with formatting, links, tags and images', () => {
    const root = rendered()
    const html = selectionHtml(root, selectAll(root))!
    expect(isAppClipboardHtml(html)).toBe(true)
    const md = pasteHtml(html)
    expect(md).toContain('**bold**')
    expect(md).toContain('*soft*')
    expect(md).toContain('[[Budget Review]]')
    expect(md).toContain('#risk-log')
    expect(md).toMatch(/- first\n- second \*\*item\*\*/)
    expect(md).toContain('![](asset://pic.png?w=50)')
    root.remove()
  })

  it('keeps the list around part of a list', () => {
    const root = rendered()
    const items = root.querySelectorAll('li')
    const sel = window.getSelection()!
    const range = document.createRange()
    range.setStart(items[0].firstChild!, 0)
    range.setEnd(items[1].lastChild!, 1)
    sel.removeAllRanges()
    sel.addRange(range)
    expect(pasteHtml(selectionHtml(root, sel)!)).toMatch(/^- first\n- second/)
    root.remove()
  })

  it('ignores HTML from elsewhere', () => {
    expect(isAppClipboardHtml('<p>from a web page</p>')).toBe(false)
    expect(isAppClipboardHtml('<p data-pm-slice="1 1 []">from an editor</p>')).toBe(true)
  })
})
