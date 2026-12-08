import { describe, it, expect } from 'vitest'
import { parseTags, stringifyTags, findHashtags, extractHashtags, replaceHashtag, replaceInTagList, isHashtagName, isHexColour, looseTagKey, groupSimilarTags, normalizeTagName, tagLabel, tagKey, needsTidying, uniqueTags } from './tags'

describe('parseTags', () => {
  it('parses a JSON array', () => {
    expect(parseTags('["risk","q3"]')).toEqual(['risk', 'q3'])
  })

  it('returns [] for empty or blank input', () => {
    expect(parseTags('')).toEqual([])
    expect(parseTags('   ')).toEqual([])
  })

  it('returns [] for non-array JSON', () => {
    expect(parseTags('{"a":1}')).toEqual([])
  })

  it('returns [] for garbage without the legacy flag', () => {
    expect(parseTags('risk, q3')).toEqual([])
  })

  it('falls back to comma-splitting with the legacy flag (contacts)', () => {
    expect(parseTags('risk, q3', true)).toEqual(['risk', 'q3'])
  })
})

describe('stringifyTags', () => {
  it('round-trips through parseTags', () => {
    expect(parseTags(stringifyTags(['a', 'b']))).toEqual(['a', 'b'])
  })

  it('stores empty as empty string, not "[]"', () => {
    expect(stringifyTags([])).toBe('')
  })

  it('stores spaces as hyphens and drops duplicates', () => {
    expect(parseTags(stringifyTags(['Risk Committee', ' risk-committee ', 'Q2  priority', ' ']))).toEqual(['Risk-Committee', 'Q2-priority'])
  })
})

describe('tags with spaces', () => {
  it('stores hyphens and shows spaces', () => {
    expect(normalizeTagName('  Risk   Committee ')).toBe('Risk-Committee')
    expect(tagLabel('Risk-Committee')).toBe('Risk Committee')
    expect(tagLabel('Risk Committee')).toBe('Risk Committee')
  })

  it('treats a space and a hyphen as the same tag', () => {
    expect(tagKey('Risk Committee')).toBe(tagKey('risk-committee'))
    expect(tagKey('Risk Committee')).not.toBe(tagKey('RiskCommittee'))
  })

  it('spots tags not yet in their stored form', () => {
    expect(needsTidying('Risk Committee')).toBe(true)
    expect(needsTidying('Q4---2025')).toBe(true)
    expect(needsTidying('Risk-Committee')).toBe(false)
  })

  it('saves back unchanged after being shown', () => {
    for (const raw of ['Q4 - 2025', 'pre-', '-x', 'a--b', ' Risk  Committee ', 'follow-up']) {
      const stored = normalizeTagName(raw)
      expect(normalizeTagName(tagLabel(stored))).toBe(stored)
    }
    expect(normalizeTagName('Q4 - 2025')).toBe('Q4-2025')
    expect(tagKey('Q4---2025')).toBe(tagKey('Q4 2025'))
  })

  it('matches an inline #tag to a spaced field tag', () => {
    expect(replaceHashtag('see #Risk-Committee today', 'Risk Committee', 'Board Risk')).toBe('see #Board-Risk today')
    expect(replaceInTagList(['Risk Committee', 'audit'], 'risk-committee', 'Board Risk')).toEqual(['Board-Risk', 'audit'])
  })

  it('lists one spelling per tag, sorted as shown', () => {
    expect(uniqueTags(['risk-committee', 'Audit', 'Risk Committee', 'b-team'])).toEqual(['Audit', 'b-team', 'risk-committee'])
  })
})

describe('hashtags', () => {
  it('finds tags at the start, after whitespace and after punctuation', () => {
    expect(extractHashtags('#audit met with (#Q3-review) and #vendor/acme today'))
      .toEqual(['audit', 'Q3-review', 'vendor/acme'])
  })

  it('ignores headings, numbers, url anchors and mid-word hashes', () => {
    expect(extractHashtags('# Heading\n## Another\nissue #123 see http://x.com/a#frag and a#b C#sharp')).toEqual([])
  })

  it('ignores code, links and wiki links', () => {
    const md = 'run `git #notatag` then\n```\n#alsonot\n```\n[see #nope](http://x) [[Page #no]] but #yes'
    expect(extractHashtags(md)).toEqual(['yes'])
  })

  it('drops trailing punctuation and unescapes underscores', () => {
    expect(extractHashtags('done #risk-, #follow\\_up. #end_')).toEqual(['risk', 'follow_up', 'end'])
  })

  it('treats case variants as one tag', () => {
    expect(extractHashtags('#Audit and #audit')).toEqual(['Audit'])
  })

  it('reports offsets usable for slicing', () => {
    const text = 'a #risk b'
    const [h] = findHashtags(text)
    expect(text.slice(h.index, h.index + h.length)).toBe('#risk')
  })

  it('renames every occurrence case-insensitively, leaving other tags alone', () => {
    expect(replaceHashtag('#Audit x #audits #audit.', 'audit', 'review')).toBe('#review x #audits #review.')
    expect(replaceHashtag('`#audit` #audit', 'audit', 'review')).toBe('`#audit` #review')
  })

  it('removes the hash when deleting', () => {
    expect(replaceHashtag('the #audit plan', 'audit', null)).toBe('the audit plan')
  })

  it('rewrites tag lists and collapses duplicates', () => {
    expect(replaceInTagList(['Audit', 'q3', 'review'], 'audit', 'review')).toEqual(['review', 'q3'])
    expect(replaceInTagList(['Audit', 'q3'], 'audit', null)).toEqual(['q3'])
  })

  it('validates inline-compatible names', () => {
    expect(isHashtagName('vendor/acme-2')).toBe(true)
    expect(isHashtagName('two words')).toBe(false)
    expect(isHashtagName('3q')).toBe(false)
  })
})

describe('hex colours', () => {
  it('are not tags', () => {
    expect(extractHashtags('colour #fff, #FAFAFA and #deadbeef but #audit')).toEqual(['audit'])
  })

  it('keeps real words that look like hex', () => {
    expect(extractHashtags('#bad #add #cafe #facade')).toEqual(['bad', 'add', 'cafe'])
  })

  it('classifies names', () => {
    expect(isHexColour('fff')).toBe(true)
    expect(isHexColour('a1b2c3')).toBe(true)
    expect(isHexColour('bad')).toBe(false)
    expect(isHexColour('risk')).toBe(false)
  })
})

describe('similar tags', () => {
  const t = (name: string, count = 1) => ({ name, count })

  it('ignores spacing, punctuation, case and plurals', () => {
    expect(looseTagKey('Risk Review')).toBe('riskreview')
    expect(looseTagKey('risk-reviews')).toBe('riskreview')
    expect(looseTagKey('process')).toBe('process')
  })

  it('groups near-identical tags, most used first', () => {
    const groups = groupSimilarTags([t('riskreview', 1), t('risk review', 4), t('audit', 2), t('Risk-Reviews', 1)])
    expect(groups).toHaveLength(1)
    expect(groups[0].map(g => g.name)).toEqual(['risk review', 'Risk-Reviews', 'riskreview'])
  })

  it('catches a one-letter typo in a longer tag', () => {
    expect(groupSimilarTags([t('vendor'), t('vendr')])).toHaveLength(0)
    expect(groupSimilarTags([t('compliance'), t('complaince')])).toHaveLength(0)
    expect(groupSimilarTags([t('compliance'), t('complance')])).toHaveLength(1)
    expect(groupSimilarTags([t('incident'), t('incidant')])).toHaveLength(1)
  })

  it('keeps tags that differ by a number apart', () => {
    expect(groupSimilarTags([t('audit2025'), t('audit2026')])).toHaveLength(0)
    expect(groupSimilarTags([t('fy25'), t('fy26')])).toHaveLength(0)
  })
})
