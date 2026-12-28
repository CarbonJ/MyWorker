/**
 * One line of a markdown note as plain words (pure — no database access).
 *
 * The Projects screen shows the latest thing written about each project in a
 * single line. Markdown there (a heading, a quote, bold) looks like part of the
 * screen rather than part of the note, so the line is shown as plain text with
 * only its links kept: [[wiki links]], [text](url) links and bare web addresses.
 */

import { findWikiLinks, indexOfWikiLink } from '@/lib/wikiLinks'

export type PlainSegment =
  | { kind: 'text'; text: string }
  | { kind: 'wiki'; name: string }
  | { kind: 'url'; href: string; text: string }

const FENCE_RE = /^\s*(```|~~~)/
const RULE_RE = /^\s*([-*_])(\s*\1){2,}\s*$/
const HEADING_RE = /^\s*#{1,6}(\s|$)/
// What the editor saves for an empty line, and a trailing line break
const BLANK_RE = /^[\s\u00a0\\]*$/

/** The line's text with its block markers (quote, heading, list, checkbox) removed. */
export function stripBlockMarkers(line: string): string {
  let s = line
  for (let i = 0; i < 10; i++) {
    const next = s
      .replace(/^\s*>\s?/, '')
      .replace(/^\s*#{1,6}(\s+|$)/, '')
      .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
      .replace(/^\s*\[[ xX]\]\s+/, '')
    if (next === s) break
    s = next
  }
  return s
    .replace(/\s+#+\s*$/, '')       // closing #s of a heading
    .replace(/\\$/, '')             // a trailing line break
    .replace(/\u00a0/g, ' ')
    .trim()
}

/** The first line of `md` with something to read: not blank, not code, not a rule; a heading only when nothing else is there. */
export function firstContentLine(md: string): string {
  let firstHeading = ''
  let inFence = false
  for (const line of md.split('\n')) {
    if (FENCE_RE.test(line)) { inFence = !inFence; continue }
    if (inFence || BLANK_RE.test(line) || RULE_RE.test(line)) continue
    const text = stripBlockMarkers(line)
    if (!text) continue
    if (HEADING_RE.test(line.replace(/^\s*(>\s?)+/, ''))) {
      if (!firstHeading) firstHeading = text
      continue
    }
    return text
  }
  return firstHeading
}

/** The line of `text` holding the [[name]] link, block markers removed ('' when there is none). */
export function lineWithLink(text: string, name: string): string {
  const at = indexOfWikiLink(text, name)
  if (at === -1) return ''
  const start = text.lastIndexOf('\n', at) + 1
  const end = text.indexOf('\n', at)
  return stripBlockMarkers(text.slice(start, end === -1 ? undefined : end))
}

/** Emphasis, highlight and escape markers removed from plain words. */
function plainWords(s: string): string {
  return s
    .replace(/\*\*|__|~~|==/g, '')
    .replace(/(^|[\s(])[*_](?=\S)([^*_\n]*?\S)[*_](?=$|[\s).,;:!?])/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!|~<>])/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
}

const SAFE_HREF = /^(https?:|mailto:)/i

// Inline code, image, [text](url) link, <autolink>, bare web address
const INLINE_RE = /`([^`\n]+)`|!\[([^\]\n]*)\]\(([^)\s]*)(?:\s+"[^"]*")?\)|\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|<((?:https?:\/\/|mailto:)[^>\s]+)>|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"*_])/g

/** A line split into plain text and links (wiki links are matched exactly as everywhere else). */
export function plainSegments(line: string): PlainSegment[] {
  const out: PlainSegment[] = []
  const text = (t: string) => {
    if (!t) return
    const last = out[out.length - 1]
    if (last?.kind === 'text') last.text += t
    else out.push({ kind: 'text', text: t })
  }
  const inline = (s: string) => {
    let pos = 0
    for (const m of s.matchAll(INLINE_RE)) {
      text(plainWords(s.slice(pos, m.index)))
      pos = m.index + m[0].length
      if (m[1] !== undefined) text(m[1])                                    // `code` keeps its words as typed
      else if (m[3] !== undefined) text(plainWords(m[2]) || 'image')        // image → its description
      else if (m[5] !== undefined) {
        const label = plainWords(m[4])
        if (SAFE_HREF.test(m[5])) out.push({ kind: 'url', href: m[5], text: label })
        else text(label)
      } else if (m[6] !== undefined) out.push({ kind: 'url', href: m[6], text: m[6] })
      else if (m[7] !== undefined) out.push({ kind: 'url', href: m[7], text: m[7] })
    }
    text(plainWords(s.slice(pos)))
  }
  let pos = 0
  for (const l of findWikiLinks(line)) {
    inline(line.slice(pos, l.index))
    out.push({ kind: 'wiki', name: plainWords(l.name).trim() })
    pos = l.index + l.length
  }
  inline(line.slice(pos))
  return out
}
