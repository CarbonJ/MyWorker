/**
 * Repairs quotes damaged by the line-break save bug (3.32.0 – 4.2.1).
 *
 * A line break (Shift+Enter) inside a quote was saved with the quote marker
 * twice on its first line: "> a\" + "> b" became "> > a\" + "> b", and each
 * later save doubled the depth again ("> > > > a\"). Since 4.2.2 a quote is
 * saved as it is, so a damaged one stays at whatever depth it reached.
 *
 * A damaged quote is a quote block (lines starting with ">", outside fenced
 * code) that has a line break in it (a line ending in "\") and is nested two
 * or more levels deep. Repair brings the whole block back to a single level,
 * keeping everything after the markers (text, list markers, indents). A quote
 * in a list item ("- > ...") was damaged the same way ("> - > a"); the marker
 * after the list marker is removed too.
 *
 * A deliberately nested quote with a line break also matches, so Data Health
 * shows each one with a before / after preview and fixes only those chosen.
 */

const QUOTE_LINE = /^ {0,3}>/
const FENCE = /^ {0,3}(```|~~~)/
/** Leading quote markers, then the rest of the line. */
const MARKERS = /^( {0,3})((?:> ?)+)(.*)$/
/** Quote markers straight after a list marker or checkbox. */
const LIST_QUOTE = /^((?:[-*+]|\d+[.)]) +(?:\[[ xX]\] +)?)((?:> ?)+)/

interface Block { start: number; end: number }

function depth(line: string): number {
  const m = MARKERS.exec(line)
  if (!m) return 0
  const lead = (m[2].match(/>/g) ?? []).length
  const inList = LIST_QUOTE.exec(m[3])
  return lead + (inList ? (inList[2].match(/>/g) ?? []).length : 0)
}

/** Damaged quote blocks in this text, as line ranges (end exclusive). */
function damagedBlocks(lines: string[]): Block[] {
  const blocks: Block[] = []
  let inFence = false
  let i = 0
  while (i < lines.length) {
    if (FENCE.test(lines[i])) { inFence = !inFence; i++; continue }
    if (inFence || !QUOTE_LINE.test(lines[i])) { i++; continue }
    const start = i
    while (i < lines.length && QUOTE_LINE.test(lines[i])) i++
    const block = lines.slice(start, i)
    const hasBreak = block.some(l => /\\$/.test(l))
    const deep = block.some(l => depth(l) >= 2)
    if (hasBreak && deep) blocks.push({ start, end: i })
  }
  return blocks
}

function flattenLine(line: string): string {
  const m = MARKERS.exec(line)
  if (!m) return line
  const rest = m[3].replace(LIST_QUOTE, '$1')
  return rest === '' ? '>' : `> ${rest}`
}

/** Whether this text has a quote damaged by the line-break bug. */
export function hasDoubledQuotes(md: string): boolean {
  if (!md.includes('>')) return false
  return damagedBlocks(md.split('\n')).length > 0
}

/** The text with every damaged quote brought back to one level. Other text is unchanged. */
export function repairDoubledQuotes(md: string): string {
  if (!md.includes('>')) return md
  const lines = md.split('\n')
  const blocks = damagedBlocks(lines)
  if (blocks.length === 0) return md
  for (const b of blocks) {
    for (let i = b.start; i < b.end; i++) lines[i] = flattenLine(lines[i])
  }
  return lines.join('\n')
}

/** The first damaged quote, before and after repair (at most `maxLines` lines), for a preview. */
export function doubledQuotePreview(md: string, maxLines = 4): { before: string; after: string } | null {
  const lines = md.split('\n')
  const [b] = damagedBlocks(lines)
  if (!b) return null
  const shown = lines.slice(b.start, Math.min(b.end, b.start + maxLines))
  const more = b.end - b.start > maxLines ? '\n…' : ''
  return { before: shown.join('\n') + more, after: shown.map(flattenLine).join('\n') + more }
}
