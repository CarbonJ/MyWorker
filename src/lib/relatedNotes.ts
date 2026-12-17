/**
 * Notebook pages connected to a page: ones sharing a #tag, linking to the same
 * [[project / contact / area / note]], or linked directly to or from it. Pure,
 * so the Notebook can work it out from the pages it already has.
 */

import { extractHashtags, tagKey } from './tags'
import { findWikiLinks, wikiLinkKey } from './wikiLinks'

interface Page { id: number; title: string; body: string; updatedAt: string }

export interface RelatedNote<T extends Page> {
  page: T
  /** Tags both pages use, as this page writes them */
  tags: string[]
  /** [[Names]] both pages link to, as this page writes them */
  links: string[]
  /** One page links to the other */
  direct: boolean
}

/** Tags in a page (title included), keyed by tagKey. */
export function pageTags(page: Pick<Page, 'title' | 'body'>): Map<string, string> {
  return new Map(extractHashtags(`${page.title}\n${page.body}`).map(t => [tagKey(t), t]))
}

function pageLinks(page: Page): Map<string, string> {
  const out = new Map<string, string>()
  for (const l of findWikiLinks(page.body)) {
    const name = l.name.trim()
    if (!out.has(wikiLinkKey(name))) out.set(wikiLinkKey(name), name)
  }
  return out
}

/** The most connected pages first (then the most recently edited), at most `limit`. */
export function relatedNotes<T extends Page>(current: T, pages: readonly T[], limit = 8): RelatedNote<T>[] {
  const tags = pageTags(current)
  const links = pageLinks(current)
  const selfKey = wikiLinkKey(current.title.trim())
  const found: (RelatedNote<T> & { score: number })[] = []
  for (const page of pages) {
    if (page.id === current.id) continue
    const theirTags = pageTags(page)
    const theirLinks = pageLinks(page)
    const theirKey = wikiLinkKey(page.title.trim())
    const sharedTags = [...tags].filter(([k]) => theirTags.has(k)).map(([, t]) => t)
    // Links to either page itself are the direct link, not a shared target
    const sharedLinks = [...links].filter(([k]) => k !== theirKey && k !== selfKey && theirLinks.has(k)).map(([, n]) => n)
    const direct = (!!theirKey && links.has(theirKey)) || (!!selfKey && theirLinks.has(selfKey))
    const score = sharedTags.length + sharedLinks.length + (direct ? 1 : 0)
    if (score > 0) found.push({ page, tags: sharedTags, links: sharedLinks, direct, score })
  }
  return found
    .sort((a, b) => b.score - a.score || b.page.updatedAt.localeCompare(a.page.updatedAt))
    .slice(0, limit)
    .map(({ page, tags, links, direct }) => ({ page, tags, links, direct }))
}
