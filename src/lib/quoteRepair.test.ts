/**
 * Finding and repairing quotes damaged by the line-break save bug (3.32.0 –
 * 4.2.1: "> a\" + "> b" was saved as "> > a\" + "> b", doubling every save).
 * markdownRoundTrip.test.ts checks the repaired text in the real editor: it
 * loads as one quote and saves unchanged.
 */

import { describe, it, expect } from 'vitest'
import { doubledQuotePreview, hasDoubledQuotes, repairDoubledQuotes } from './quoteRepair'

describe('finding damaged quotes', () => {
  it.each([
    ['after one save', '> > a\\\n> b'],
    ['after two saves', '> > > > a\\\n> > b'],
    ['after three saves', '> > > > > > > > a\\\n> > > > b'],
    ['saved again by 4.2.2 (all lines deep)', '> > a\\\n> > b'],
    ['with a trailing break placeholder', '> > a\\\n>  '],
    ['several breaks', '> > a\\\n> b\\\n> c'],
    ['between other text', 'intro\n\n> > a\\\n> b\n\noutro'],
    ['a quote in a list item', '> - > a\\\n>   b'],
    ['with no space after the markers', '>> a\\\n> b'],
  ])('%s', (_, md) => {
    expect(hasDoubledQuotes(md)).toBe(true)
  })

  it.each([
    ['a plain quote', '> a\n> b'],
    ['a quote with a line break', '> a\\\n> b'],
    ['a nested quote with no line break', '> > a\n> > b'],
    ['a quote with a list', '> - a\\\n>   b\n> - c'],
    ['a line break outside a quote', 'a\\\nb\n\n> > quoted'],
    ['quotes inside fenced code', '```\n> > a\\\n> b\n```'],
    ['comparison signs', 'a > b\\\nc >> d'],
    ['empty text', ''],
  ])('not %s', (_, md) => {
    expect(hasDoubledQuotes(md)).toBe(false)
    expect(repairDoubledQuotes(md)).toBe(md)
  })
})

describe('repairing', () => {
  it.each([
    ['> > a\\\n> b', '> a\\\n> b'],
    ['> > > > a\\\n> > b', '> a\\\n> b'],
    ['> > > > > > > > a\\\n> > > > b', '> a\\\n> b'],
    ['> > a\\\n> > b', '> a\\\n> b'],
    ['> > a\\\n>  ', '> a\\\n>  '],
    ['>> a\\\n> b', '> a\\\n> b'],
    ['> > **bold** [[Link]] #tag\\\n> more', '> **bold** [[Link]] #tag\\\n> more'],
    ['> > para one\\\n> line\n>\n> para two', '> para one\\\n> line\n>\n> para two'],
    ['> - > a\\\n>   b', '> - a\\\n>   b'],
    ['> - [ ] > a\\\n>   b', '> - [ ] a\\\n>   b'],
  ])('%j → %j', (before, after) => {
    expect(repairDoubledQuotes(before)).toBe(after)
  })

  it('changes only the damaged quote, not other quotes or code', () => {
    const md = '> > a\\\n> b\n\n> > deliberate nesting\n\n```\n> > a\\\n> b\n```\n\nend'
    expect(repairDoubledQuotes(md)).toBe('> a\\\n> b\n\n> > deliberate nesting\n\n```\n> > a\\\n> b\n```\n\nend')
  })

  it('repairs every damaged quote in the text', () => {
    expect(repairDoubledQuotes('> > a\\\n> b\n\nx\n\n> > > > c\\\n> > d')).toBe('> a\\\n> b\n\nx\n\n> c\\\n> d')
  })

  it('a repaired quote is not found again, and repairing twice changes nothing more', () => {
    const once = repairDoubledQuotes('> > > > a\\\n> > b')
    expect(hasDoubledQuotes(once)).toBe(false)
    expect(repairDoubledQuotes(once)).toBe(once)
  })

  it('keeps every word', () => {
    const md = '> > Decision: **go**\\\n> with [[Dana Lee]] #legal\\\n> by Friday'
    const words = (s: string) => s.replace(/[>\s]/g, '')
    expect(words(repairDoubledQuotes(md))).toBe(words(md))
  })
})

describe('preview', () => {
  it('shows the first damaged quote before and after', () => {
    expect(doubledQuotePreview('intro\n\n> > a\\\n> b\n\nend')).toEqual({ before: '> > a\\\n> b', after: '> a\\\n> b' })
  })

  it('is cut short for a long quote', () => {
    const p = doubledQuotePreview('> > 1\\\n> 2\n> 3\n> 4\n> 5\n> 6', 2)!
    expect(p.before).toBe('> > 1\\\n> 2\n…')
    expect(p.after).toBe('> 1\\\n> 2\n…')
  })

  it('is null when nothing is damaged', () => {
    expect(doubledQuotePreview('> a\\\n> b')).toBeNull()
  })
})
