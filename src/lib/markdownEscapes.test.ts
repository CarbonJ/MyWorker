import { describe, it, expect } from 'vitest'
import { codeRanges, inCode, unescapeMarkdown } from './markdownEscapes'

describe('unescapeMarkdown', () => {
  it('removes needless escapes in text', () => {
    expect(unescapeMarkdown('see \\[\\[Alpha\\]\\]')).toBe('see [[Alpha]]')
    expect(unescapeMarkdown('\\[text\\](https://x.com)')).toBe('[text](https://x.com)')
    expect(unescapeMarkdown('\\---')).toBe('---')
    expect(unescapeMarkdown('\\- not a list')).toBe('- not a list')
  })

  it('leaves code blocks alone', () => {
    const md = 'before \\[x\\]\n\n```\nconst re = /\\[a\\]/\n\\- keep\n```\n\nafter \\[y\\]'
    expect(unescapeMarkdown(md)).toBe('before [x]\n\n```\nconst re = /\\[a\\]/\n\\- keep\n```\n\nafter [y]')
  })

  it('leaves tilde fences and longer fences alone until they close', () => {
    expect(unescapeMarkdown('~~~\n\\[a\\]\n~~~\n\\[b\\]')).toBe('~~~\n\\[a\\]\n~~~\n[b]')
    expect(unescapeMarkdown('````\n```\n\\[a\\]\n````\n\\[b\\]')).toBe('````\n```\n\\[a\\]\n````\n[b]')
  })

  it('leaves inline code alone', () => {
    expect(unescapeMarkdown('use `\\[x\\]` not \\[x\\]')).toBe('use `\\[x\\]` not [x]')
    expect(unescapeMarkdown('``a `\\[b\\]` c`` and \\[d\\]')).toBe('``a `\\[b\\]` c`` and [d]')
  })

  it('applies line-start rules only at real line starts', () => {
    expect(unescapeMarkdown('`x`\\- y')).toBe('`x`\\- y')
    expect(unescapeMarkdown('`x`\n\\- y')).toBe('`x`\n- y')
  })
})

describe('codeRanges', () => {
  it('finds fenced blocks and inline code', () => {
    const md = 'a `b` c\n```\n[[X]]\n```\nd'
    const ranges = codeRanges(md)
    expect(ranges.map(([s, e]) => md.slice(s, e))).toEqual(['`b`', '```\n[[X]]\n```'])
    expect(inCode(ranges, md.indexOf('[[X]]'))).toBe(true)
    expect(inCode(ranges, md.indexOf('d'))).toBe(false)
  })

  it('treats an unclosed fence as running to the end', () => {
    const md = 'a\n```\n[[X]]'
    expect(inCode(codeRanges(md), md.indexOf('[[X]]'))).toBe(true)
  })
})
