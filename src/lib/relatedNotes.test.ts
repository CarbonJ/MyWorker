import { describe, it, expect } from 'vitest'
import { pageTags, relatedNotes } from './relatedNotes'

let id = 0
const page = (title: string, body: string, updatedAt = '2026-12-01 09:00:00') => ({ id: ++id, title, body, updatedAt })

describe('related notes', () => {
  const current = page('Vendor meeting', 'With [[Dana Lee]] on [[Vendor Review]]. #vendor-risk #Legal')
  const sameTagAndLink = page('Risk log', 'Notes for [[vendor review]] #Vendor-Risk')
  const sameTag = page('Legal list', '#legal items', '2026-12-05 09:00:00')
  const linksHere = page('Index', 'See [[Vendor meeting]]')
  const linkedFromHere = page('Dana Lee', 'person')
  const unrelated = page('Lunch', 'Soup #food')
  const inCode = page('Snippet', '`#vendor-risk` and\n\n```\n[[Vendor Review]]\n```')
  const all = [current, sameTagAndLink, sameTag, linksHere, linkedFromHere, unrelated, inCode]

  it('ranks pages by what they share, then by most recently edited', () => {
    const r = relatedNotes(current, all)
    expect(r.map(x => x.page.title)).toEqual(['Risk log', 'Legal list', 'Index', 'Dana Lee'])
  })

  it('says why: shared tags and links as this page writes them, and direct links', () => {
    const [risk, legal, index, dana] = relatedNotes(current, all)
    expect(risk).toMatchObject({ tags: ['vendor-risk'], links: ['Vendor Review'], direct: false })
    expect(legal).toMatchObject({ tags: ['Legal'], links: [], direct: false })
    // A link to the other page itself is a direct link, not a shared one
    expect(dana).toMatchObject({ tags: [], links: [], direct: true })
    expect(index).toMatchObject({ direct: true })
  })

  it('ignores the page itself, tags and links in code, and respects the limit', () => {
    expect(relatedNotes(current, all).some(r => r.page.id === current.id || r.page.title === 'Snippet')).toBe(false)
    expect(relatedNotes(current, all, 2)).toHaveLength(2)
    expect(relatedNotes(page('Empty', ''), all)).toEqual([])
  })

  it('reads tags from the title too, matching case and hyphens alike', () => {
    expect([...pageTags({ title: 'Plan #Q1', body: '#risk-committee and #Risk_Committee, #Risk-Committee' }).keys()]).toEqual(['q1', 'risk-committee', 'risk_committee'])
  })
})
