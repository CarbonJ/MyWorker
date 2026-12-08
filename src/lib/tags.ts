/**
 * Tag (de)serialisation — tags are stored in the database as a JSON array
 * string, or '' when empty. Shared by projects, tasks and contacts, which
 * previously each carried their own copy of these functions.
 */

/**
 * Parse a stored tags value into a string array.
 * `legacyCommaFallback` treats unparseable values as a comma-separated list
 * (used by contacts, whose early data predates the JSON format).
 */
export function parseTags(raw: string, legacyCommaFallback = false): string[] {
  if (!raw || raw.trim() === '') return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as string[]) : []
  } catch {
    if (legacyCommaFallback) {
      return raw.split(',').map(t => t.trim()).filter(Boolean)
    }
    return []
  }
}

/** Stores tags in their hyphenated form, dropping blanks and duplicates. */
export function stringifyTags(tags: string[]): string {
  const byKey = new Map<string, string>()
  for (const t of tags.map(normalizeTagName)) if (t && !byKey.has(tagKey(t))) byKey.set(tagKey(t), t)
  return byKey.size === 0 ? '' : JSON.stringify([...byKey.values()])
}

// ── Spaces ────────────────────────────────────────────────────────────────────
// A tag is stored with hyphens for spaces ("Risk-Committee"), so the same name
// works in a tag field and inline as #Risk-Committee, and is shown with spaces
// ("Risk Committee"). "Risk Committee" and "risk-committee" are one tag.

/**
 * Stored form of a tag name: any run of spaces and hyphens becomes one hyphen,
 * with none at either end ("Q4 - 2025" → "Q4-2025"). This is exactly what
 * tagLabel() reverses, so a tag shown and saved again never changes.
 */
export function normalizeTagName(name: string): string {
  return name.replace(/[\s-]+/g, '-').replace(/^-|-$/g, '')
}

/** How a tag name is shown: hyphens read as spaces ("Risk-Committee" → "Risk Committee"). */
export function tagLabel(name: string): string {
  return name.replace(/-+/g, ' ').trim()
}

/** Distinct tags (first spelling of each), sorted as shown — for filter lists. */
export function uniqueTags(names: Iterable<string>): string[] {
  const byKey = new Map<string, string>()
  for (const n of names) if (n.trim() && !byKey.has(tagKey(n))) byKey.set(tagKey(n), n.trim())
  return [...byKey.values()].sort((a, b) => tagLabel(a).localeCompare(tagLabel(b), undefined, { sensitivity: 'base' }))
}

/** True when a stored tag name isn't in its stored form yet (spaces, or doubled/stray hyphens). */
export function needsTidying(name: string): boolean {
  return name !== normalizeTagName(name)
}

// ── Inline #hashtags ──────────────────────────────────────────────────────────
// Tags can also be written inline in any markdown text (work log, task notes,
// notebook pages, …) as #tag. A hashtag starts with a letter and may contain
// letters, digits, "-", "_" and "/". Tag identity is case-insensitive.

export interface HashtagMatch {
  /** Offset of the "#" in the text. */
  index: number
  /** Length of the whole token including the "#". */
  length: number
  /** Tag name without the "#" (markdown escapes removed). */
  name: string
}

/**
 * Identity of a tag name: case-insensitive, with spaces and hyphens alike
 * ("Audit" and "audit" are one tag; so are "Risk Committee" and "risk-committee").
 */
export function tagKey(name: string): string {
  return normalizeTagName(name).toLowerCase()
}

/** True when `name` can be written inline as #name. */
export function isHashtagName(name: string): boolean {
  return /^\p{L}[\p{L}\p{N}_/-]*$/u.test(name) && !/[-_/]$/.test(name)
}

// "#" must start the text or follow whitespace/opening punctuation, so URL
// anchors (page#section) and mid-word hashes never match. "\_" is how the
// editor's markdown serializer writes an underscore.
const HASHTAG_RE = /(^|[\s([{>"',;])#(\p{L}(?:[\p{L}\p{N}/-]|\\?_)*)/gu

// Markdown regions where a "#word" is not a tag: code, links/images, wiki links, bare URLs.
const SKIP_RE = /```[\s\S]*?```|`[^`\n]*`|!?\[[^\]\n]*\]\([^)\n]*\)|\\?\[\\?\[[^\]\n]*\]\\?\]|https?:\/\/\S+/g

// Common English words that happen to be valid 3-digit hex colours; these stay tags.
const HEX_WORDS = new Set(['ace', 'add', 'bad', 'bed', 'bee', 'cab', 'dab', 'dad', 'ebb', 'fab', 'fad', 'fed', 'fee'])

/**
 * True for CSS hex colours written with a "#": #fff, #a1b2c3, #a1b2c3ff.
 * Hex digits only, 3, 6 or 8 long — except a few real words like #bad or #add.
 */
export function isHexColour(name: string): boolean {
  if (!/^[0-9a-f]+$/i.test(name)) return false
  if (name.length === 3) return !HEX_WORDS.has(name.toLowerCase())
  return name.length === 6 || name.length === 8
}

/**
 * Find every #hashtag in `text`. With `markdown` (default) the text is treated
 * as markdown source and code/link regions are skipped; pass false for plain
 * text such as an editor text node.
 */
export function findHashtags(text: string, markdown = true): HashtagMatch[] {
  if (!text || !text.includes('#')) return []
  const skip: [number, number][] = []
  if (markdown) {
    for (const m of text.matchAll(SKIP_RE)) skip.push([m.index, m.index + m[0].length])
  }
  const found: HashtagMatch[] = []
  for (const m of text.matchAll(HASHTAG_RE)) {
    // Trailing separators belong to the sentence, not the tag ("#risk-" → "risk")
    const raw = m[2].replace(/(?:[-/]|\\?_)+$/, '')
    const index = m.index + m[1].length
    if (skip.some(([a, b]) => index >= a && index < b)) continue
    const name = raw.replace(/\\/g, '')
    if (isHexColour(name)) continue
    found.push({ index, length: raw.length + 1, name })
  }
  return found
}

/** Distinct tag names used inline in `text` (first spelling of each wins). */
export function extractHashtags(text: string): string[] {
  const seen = new Map<string, string>()
  for (const { name } of findHashtags(text)) {
    if (!seen.has(tagKey(name))) seen.set(tagKey(name), name)
  }
  return [...seen.values()]
}

/**
 * Rewrite every inline occurrence of the tag `name` in markdown `text`.
 * `replacement` is the new tag name, or null to remove the "#" and leave the
 * word as plain text. Returns the text unchanged when the tag isn't present.
 */
export function replaceHashtag(text: string, name: string, replacement: string | null): string {
  const key = tagKey(name)
  const hits = findHashtags(text).filter(h => tagKey(h.name) === key)
  let out = text
  for (const h of hits.reverse()) {
    const next = replacement === null ? h.name : `#${normalizeTagName(replacement)}`
    out = out.slice(0, h.index) + next + out.slice(h.index + h.length)
  }
  return out
}

/**
 * Replace (or with null, remove) a tag in a tag list, matching case-insensitively
 * and collapsing any duplicate the rename creates.
 */
export function replaceInTagList(tags: string[], name: string, replacement: string | null): string[] {
  const key = tagKey(name)
  const out: string[] = []
  const seen = new Set<string>()
  for (const t of tags) {
    const next = tagKey(t) === key ? (replacement === null ? null : normalizeTagName(replacement)) : t
    if (next === null || seen.has(tagKey(next))) continue
    seen.add(tagKey(next))
    out.push(next)
  }
  return out
}

/**
 * Every tag on a record: its tag field plus any #tags written inline in its
 * text fields, de-duplicated case-insensitively (first spelling wins).
 */
export function collectTags(fieldTags: string[], ...texts: (string | null | undefined)[]): string[] {
  const seen = new Map<string, string>()
  const add = (name: string) => {
    const key = tagKey(name)
    if (key && !seen.has(key)) seen.set(key, name.trim())
  }
  fieldTags.forEach(add)
  for (const text of texts) if (text) extractHashtags(text).forEach(add)
  return [...seen.values()]
}

/**
 * How a tag reads once spacing, punctuation and a plural "s" are ignored:
 * "risk review", "Risk-Review", "riskreview" and "riskreviews" are all "riskreview".
 */
export function looseTagKey(name: string): string {
  const key = tagKey(name).replace(/[^\p{L}\p{N}]/gu, '')
  return key.length > 3 && key.endsWith('s') && !key.endsWith('ss') ? key.slice(0, -1) : key
}

/** True when two loose keys differ by one letter (not a digit — "fy25" vs "fy26" are different tags). */
function oneLetterApart(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const [x, y] = [a.slice(i), b.slice(i)]
  const changed = a.length === b.length ? `${x[0] ?? ''}${y[0] ?? ''}` : a.length > b.length ? x[0] : y[0]
  if (/\p{N}/u.test(changed ?? '')) return false
  // Substitution, or one extra letter in either
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1)
}

/**
 * Groups of tags that are probably the same tag written differently — apart
 * from spacing, punctuation or a plural, or one letter out in a longer name.
 * Each group lists its names most-used first. Tags in one group are joined
 * through any chain of matches.
 */
export function groupSimilarTags<T extends { name: string; count: number }>(tags: T[]): T[][] {
  const keys = tags.map(t => looseTagKey(t.name))
  const parent = tags.map((_, i) => i)
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])))
  for (let i = 0; i < tags.length; i++) {
    for (let j = i + 1; j < tags.length; j++) {
      if (keys[i] && (keys[i] === keys[j] || oneLetterApart(keys[i], keys[j]))) parent[root(j)] = root(i)
    }
  }
  const groups = new Map<number, T[]>()
  tags.forEach((t, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), t]))
  return [...groups.values()]
    .filter(g => g.length > 1)
    .map(g => g.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)))
}
