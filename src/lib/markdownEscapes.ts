/**
 * Code-aware helpers for markdown text.
 *
 * codeRanges() finds code blocks and inline code, where text is content, not
 * markup: a backslash isn't an escape and [[Name]] isn't a link.
 *
 * unescapeMarkdown() removes escapes that prosemirror-markdown adds where they
 * aren't needed, so saved notes stay readable ([[links]], [text](url),
 * list-like lines, ---), leaving code exactly as written.
 */

const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/
const INLINE_CODE_RE = /(`+)[\s\S]*?[^`]\1(?!`)|(`+)\2(?!`)/g

/** [start, end) offsets of fenced code blocks (fence lines included) and inline code spans. */
export function codeRanges(md: string): [number, number][] {
  if (!md.includes('`') && !md.includes('~~~')) return []
  const ranges: [number, number][] = []
  let fence: string | null = null
  let fenceStart = 0
  let pos = 0
  for (const line of md.split('\n')) {
    const end = pos + line.length
    const open = line.match(FENCE_RE)
    if (fence) {
      if (open && open[1][0] === fence[0] && open[1].length >= fence.length && line.trim() === open[1]) {
        ranges.push([fenceStart, end])
        fence = null
      }
    } else if (open) {
      fence = open[1]
      fenceStart = pos
    } else if (line.includes('`')) {
      for (const m of line.matchAll(INLINE_CODE_RE)) ranges.push([pos + m.index, pos + m.index + m[0].length])
    }
    pos = end + 1
  }
  // An unclosed fence runs to the end, as markdown renders it
  if (fence) ranges.push([fenceStart, md.length])
  return ranges
}

/** Whether the text at [start, end) overlaps code. */
export function inCode(ranges: [number, number][], start: number, end = start + 1): boolean {
  return ranges.some(([s, e]) => start < e && end > s)
}

function unescapeText(s: string): string {
  return s.replace(/\\\[([^\]\\]+)\\\]\(([^)]+)\)/g, '[$1]($2)')
    .replace(/^\\---$/gm, '---')
    .replace(/^\\- /gm, '- ')
    .replace(/\\\[/g, '[')
    .replace(/\\\]/g, ']')
}

export function unescapeMarkdown(md: string): string {
  const ranges = codeRanges(md)
  if (ranges.length === 0) return unescapeText(md)
  let out = ''
  let last = 0
  // Text resuming mid-line after inline code isn't at a line start, so the
  // line-start rules (\- and \---) mustn't apply to its first line
  const part = (from: number, to: number) => {
    const text = md.slice(from, to)
    return from === 0 || md[from - 1] === '\n' ? unescapeText(text) : unescapeText('x' + text).slice(1)
  }
  for (const [s, e] of ranges) {
    out += part(last, s) + md.slice(s, e)
    last = e
  }
  return out + part(last, md.length)
}
