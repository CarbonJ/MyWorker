import { describe, it, expect } from 'vitest'
import { firstContentLine, lineWithLink, plainSegments, stripBlockMarkers } from './plainLine'

const plain = (line: string) => plainSegments(line).map(s => s.kind === 'text' ? s.text : s.kind === 'wiki' ? `<${s.name}>` : `<${s.text}|${s.href}>`).join('')

describe('the Projects screen line: first line with something to read', () => {
  it('skips a heading, blank lines and the editor\'s blank-line placeholders', () => {
    expect(firstContentLine('## Vendor call\n\n\u00a0\nAgreed **new** dates\nmore')).toBe('Agreed **new** dates')
    expect(firstContentLine('\\\n\u00a0\n# Only a heading #')).toBe('Only a heading')
    expect(firstContentLine('')).toBe('')
  })

  it('removes quote, list and checkbox markers, and skips code blocks and rules', () => {
    expect(firstContentLine('> > ## Quoted heading\n> - [ ] call **Sam**')).toBe('call **Sam**')
    expect(firstContentLine('```\ncode line\n```\n---\n1. first step')).toBe('first step')
    expect(stripBlockMarkers('- [x] done thing')).toBe('done thing')
    expect(stripBlockMarkers('* 2) nested')).toBe('nested')
  })

  it('finds the line that holds a link, for a mention', () => {
    expect(lineWithLink('Notes\n- met about [[Vendor Review]] today\nend', 'vendor review')).toBe('met about [[Vendor Review]] today')
    expect(lineWithLink('no link here', 'Vendor Review')).toBe('')
  })
})

describe('plain words with links kept', () => {
  it('drops emphasis, highlight and escapes but keeps the words', () => {
    expect(plain('**Bold** and *it* and _it_ and ~~gone~~ and ==hi== and a\\_b')).toBe('Bold and it and it and gone and hi and a_b')
    expect(plain('snake_case_name and 2 * 3 * 4')).toBe('snake_case_name and 2 * 3 * 4')
    expect(plain('a &lt;tag&gt; &amp; more')).toBe('a <tag> & more')
  })

  it('keeps wiki links, markdown links and web addresses as links', () => {
    expect(plain('see [[Vendor Review]] and \\[\\[Escaped\\]\\]')).toBe('see <Vendor Review> and <Escaped>')
    expect(plain('read [the **spec**](https://x.test/a) now')).toBe('read <the spec|https://x.test/a> now')
    expect(plain('at https://x.test/b. and <https://y.test>')).toBe('at <https://x.test/b|https://x.test/b>. and <https://y.test|https://y.test>')
  })

  it('never makes an unsafe link, and code and images become their words', () => {
    expect(plain('[click](javascript:alert(1))')).toBe('click)')
    expect(plainSegments('[click](javascript:alert)').some(s => s.kind === 'url')).toBe(false)
    expect(plain('run `a **b**` ![chart](asset://x.png) ![](asset://y.png)')).toBe('run a **b** chart image')
    expect(plain('`[[Not a link]]`')).toBe('[[Not a link]]')
  })
})
