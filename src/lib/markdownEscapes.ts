/**
 * Removes escapes that prosemirror-markdown adds where they aren't needed, so
 * saved notes stay readable ([[links]], [text](url), list-like lines, ---).
 * Code blocks and inline code are left exactly as written: there a backslash
 * is content (regexes, LaTeX, Windows paths), not an escape.
 */

const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/

function unescapeText(s: string): string {
  return s.replace(/\\\[([^\]\\]+)\\\]\(([^)]+)\)/g, '[$1]($2)')
    .replace(/^\\---$/gm, '---')
    .replace(/^\\- /gm, '- ')
    .replace(/\\\[/g, '[')
    .replace(/\\\]/g, ']')
}

/** Applies unescapeText outside inline code spans. */
function unescapeLine(line: string): string {
  let out = ''
  let last = 0
  for (const m of line.matchAll(/(`+)[\s\S]*?[^`]\1(?!`)|(`+)\2(?!`)/g)) {
    out += unescapeText(line.slice(last, m.index)) + m[0]
    last = m.index + m[0].length
  }
  return out + unescapeText(line.slice(last))
}

export function unescapeMarkdown(md: string): string {
  let fence: string | null = null
  return md.split('\n').map(line => {
    const open = line.match(FENCE_RE)
    if (fence) {
      if (open && open[1][0] === fence[0] && open[1].length >= fence.length && line.trim() === open[1]) fence = null
      return line
    }
    if (open) { fence = open[1]; return line }
    return unescapeLine(line)
  }).join('\n')
}
