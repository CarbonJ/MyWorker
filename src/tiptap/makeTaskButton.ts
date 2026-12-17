/**
 * "→ Task" on each open checklist item (shown on hover): opens the task form
 * filled in from the line; once the task is saved the item is ticked off, so
 * it can't be turned into a task twice. The button is a decoration, so it is
 * never part of the saved text or a copy.
 */

import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'

/** Opens the task form for `line`; resolves true once the task is saved. */
export type MakeTaskHandler = (line: string, documentText: string) => Promise<boolean>

const isOpenItem = (node: PMNode | null | undefined): node is PMNode =>
  !!node && node.type.name === 'taskItem' && !node.attrs.checked && node.firstChild?.type.name === 'paragraph'

const lineOf = (item: PMNode) => item.firstChild?.textContent.trim() ?? ''

/** Tick the item at `pos`, or, if the note changed meanwhile, the first open item with the same text. */
export function tickItem(view: EditorView, pos: number, line: string): boolean {
  const { doc } = view.state
  let at = isOpenItem(doc.nodeAt(pos)) && lineOf(doc.nodeAt(pos)!) === line ? pos : -1
  if (at < 0) {
    doc.descendants((node, p) => {
      if (at >= 0) return false
      if (isOpenItem(node) && lineOf(node) === line) at = p
      return true
    })
  }
  if (at < 0) return false
  const node = doc.nodeAt(at)!
  view.dispatch(view.state.tr.setNodeMarkup(at, undefined, { ...node.attrs, checked: true }))
  return true
}

export function makeTaskExtension(handler: { current: MakeTaskHandler | null }) {
  return Extension.create({
    name: 'makeTaskButton',
    addProseMirrorPlugins() {
      return [new Plugin({
        key: new PluginKey('makeTaskButton'),
        props: {
          decorations(state) {
            const widgets: Decoration[] = []
            state.doc.descendants((node, pos) => {
              if (!isOpenItem(node) || !lineOf(node)) return true
              const end = pos + 1 + node.firstChild!.nodeSize - 1
              widgets.push(Decoration.widget(end, (view) => {
                const button = document.createElement('button')
                button.type = 'button'
                button.className = 'make-task-btn'
                button.contentEditable = 'false'
                button.textContent = '→ Task'
                button.title = 'Make this a task (the item is ticked off once it is saved)'
                button.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation() })
                button.addEventListener('click', e => {
                  e.preventDefault()
                  e.stopPropagation()
                  const item = view.state.doc.nodeAt(pos)
                  if (!isOpenItem(item) || !handler.current) return
                  const line = lineOf(item)
                  const text = view.state.doc.textBetween(0, view.state.doc.content.size, '\n')
                  handler.current(line, text)
                    .then(saved => { if (saved && !view.isDestroyed) tickItem(view, pos, line) })
                    .catch(err => console.warn('[MyWorker] Make task failed', err))
                })
                return button
              }, { side: 1, ignoreSelection: true, key: `make-task-${pos}-${lineOf(node)}` }))
              return true
            })
            return DecorationSet.create(state.doc, widgets)
          },
        },
      })]
    },
  })
}
