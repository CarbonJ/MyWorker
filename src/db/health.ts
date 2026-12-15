/**
 * Data Health — finds clutter and broken references, and fixes them.
 *
 * Every check is read-only. Fixes go through the normal write paths: text is
 * rewritten with rewriteRecords() (one transaction, updated_at preserved),
 * deletions go to the Trash, and nothing here deletes a user record outright.
 */

import { exec, getDb, persistToUserFolder, query } from './index'
import { SOURCES, getTagUsage, renameTag, rewriteRecords, type TagRef } from './tags'
import { groupSimilarTags, tagKey } from '@/lib/tags'
import { localToday } from '@/lib/utils'
import { loadAllEntities, rebuildAllLinks, createNotebookPage } from './notebook'
import { notifyLinksChanged } from './links'
import { getOptionUsageCount } from './dropdownOptions'
import { moveToTrash } from './trash'
import { findWikiEntity, findWikiLinks, replaceWikiLink, unlinkWikiLink, wikiLinkKey } from '@/lib/wikiLinks'
import type { DropdownType } from '@/types'
import { listAssetFilenames, parseAssetRefs } from './assets'
import { codeRanges } from '@/lib/markdownEscapes'
import { doubledQuotePreview, repairDoubledQuotes } from '@/lib/quoteRepair'

/** wikiLinkKey of every [[link]] target written anywhere. */
async function linkedKeys(): Promise<Set<string>> {
  const keys = new Set<string>()
  for (const src of SOURCES) {
    const where = src.textColumns.map(c => `${c} LIKE '%[%'`).join(' OR ')
    for (const row of await query(`SELECT * FROM (${src.select}) WHERE ${where}`)) {
      for (const col of src.textColumns) {
        for (const link of findWikiLinks((row[col] as string | null) ?? '')) keys.add(wikiLinkKey(link.name))
      }
    }
  }
  return keys
}

// ── Broken [[links]] ─────────────────────────────────────────────────────────

export interface BrokenLink {
  /** The link text, as most often written. */
  name: string
  /** Records containing it (one entry per record). */
  refs: TagRef[]
  /** The closest existing name, when there is a likely match (a typo, or a renamed entity). */
  suggestion: { type: string; id: number; name: string } | null
  /**
   * Only Journal entries link to it. Those are usually notes planned for a day
   * (a meeting that was cancelled or needed none) rather than mistakes.
   */
  onlyInJournal: boolean
}

/** Edit distance between two short strings. */
function distance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j]
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = up
    }
  }
  return prev[b.length]
}

function closest<T extends { name: string }>(entities: T[], name: string): T | null {
  const key = wikiLinkKey(name)
  let best: T | null = null
  let bestScore = Infinity
  for (const e of entities) {
    const k = wikiLinkKey(e.name)
    if (!k) continue
    // One name contained in the other (e.g. a shortened title) is a strong hint
    const contained = Math.min(k.length, key.length) >= 4 && (k.includes(key) || key.includes(k))
    const score = contained ? Math.abs(k.length - key.length) / 10 : distance(k, key)
    if (score < bestScore) { best = e; bestScore = score }
  }
  // Close enough to be a typo or a small rename
  return best && bestScore <= Math.max(2, key.length * 0.2) ? best : null
}

/**
 * Today's (and any future) Journal entries are left out of broken-link checks
 * and fixes: they often hold links to notes the user is about to write that day.
 */
async function currentJournalIds(): Promise<Set<number>> {
  const rows = await query(`SELECT id FROM journal_entries WHERE entry_date >= ?`, [localToday()])
  return new Set(rows.map(r => r.id as number))
}

function skipCurrentJournal(ids: Set<number>) {
  return (type: string, id: number) => type === 'journal' && ids.has(id)
}

/** A record found by a check, for listing and opening it. */
function refTo(type: TagRef['sourceType'], row: Record<string, unknown>): TagRef {
  return {
    sourceType: type,
    id: row.id as number,
    title: (row.title as string) || 'Untitled',
    projectId: (row.project_id as number | null) ?? null,
    inField: false,
    snippet: null,
    date: (row.date as string) ?? '',
  }
}

/** [[links]] in any text that point at nothing. Most-used first. */
export async function findBrokenLinks(): Promise<BrokenLink[]> {
  const entities = await loadAllEntities()
  const skip = skipCurrentJournal(await currentJournalIds())
  const byKey = new Map<string, { spellings: Map<string, number>; refs: TagRef[] }>()
  for (const src of SOURCES) {
    const where = src.textColumns.map(c => `${c} LIKE '%[%'`).join(' OR ')
    for (const row of await query(`SELECT * FROM (${src.select}) WHERE ${where}`)) {
      if (skip(src.type, row.id as number)) continue
      const seen = new Set<string>()
      for (const col of src.textColumns) {
        for (const link of findWikiLinks((row[col] as string | null) ?? '')) {
          const key = wikiLinkKey(link.name)
          if (!key || findWikiEntity(entities, link.name)) continue
          const entry = byKey.get(key) ?? { spellings: new Map<string, number>(), refs: [] as TagRef[] }
          const spelling = link.name.trim()
          entry.spellings.set(spelling, (entry.spellings.get(spelling) ?? 0) + 1)
          if (!seen.has(key)) {
            seen.add(key)
            entry.refs.push(refTo(src.type, row))
          }
          byKey.set(key, entry)
        }
      }
    }
  }
  return [...byKey.values()]
    .map(e => {
      const name = [...e.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0]
      return {
        name,
        refs: e.refs.sort((a, b) => b.date.localeCompare(a.date)),
        suggestion: closest(entities, name),
        onlyInJournal: e.refs.every(r => r.sourceType === 'journal'),
      }
    })
    .sort((a, b) => b.refs.length - a.refs.length || a.name.localeCompare(b.name))
}

async function afterLinkRewrite(changed: number): Promise<number> {
  if (changed > 0) {
    await rebuildAllLinks()
    notifyLinksChanged()
  }
  return changed
}

/** Point every [[from]] link at `to`. Returns the number of records changed. */
export async function repointLinks(from: string, to: string): Promise<number> {
  const skip = skipCurrentJournal(await currentJournalIds())
  return afterLinkRewrite(await rewriteRecords(text => replaceWikiLink(text, from, to), undefined, skip))
}

/** Turn every [[name]] link into plain text. Returns the number of records changed. */
export async function unlinkLinks(name: string): Promise<number> {
  const skip = skipCurrentJournal(await currentJournalIds())
  return afterLinkRewrite(await rewriteRecords(text => unlinkWikiLink(text, name), undefined, skip))
}

/** Create an empty note with this title, so the links to it work. */
export async function createNoteForLink(name: string): Promise<number> {
  const id = await createNotebookPage(name.trim(), '')
  await rebuildAllLinks()
  return id
}

// ── Open tasks in archived projects ──────────────────────────────────────────

export interface ArchivedOpenTask {
  id: number
  title: string
  status: string
  projectId: number
  projectName: string
}

/** Tasks still open or in progress although their project is archived (e.g. added after it was closed). */
export async function findOpenTasksInArchivedProjects(): Promise<ArchivedOpenTask[]> {
  const rows = await query(`
    SELECT t.id, t.title, t.status, p.id AS project_id, p.work_item
    FROM tasks t JOIN projects p ON p.id = t.project_id
    WHERE p.is_archived = 1 AND t.status != 'done'
    ORDER BY p.work_item COLLATE NOCASE, t.title COLLATE NOCASE`)
  return rows.map(r => ({
    id: r.id as number, title: (r.title as string) || 'Untitled task', status: r.status as string,
    projectId: r.project_id as number, projectName: r.work_item as string,
  }))
}

/**
 * Mark these tasks done the way closing their project would have: their status
 * is remembered, so reopening the project brings them back as they were.
 */
export async function closeTasksOfArchivedProjects(ids: number[]): Promise<void> {
  if (ids.length === 0) return
  const { sqlite, db } = getDb()
  await exec(sqlite, db, 'BEGIN')
  try {
    for (const id of ids) {
      await exec(sqlite, db,
        `UPDATE tasks SET pre_archive_status = status, status = 'done'
         WHERE id = ? AND status != 'done'
           AND project_id IN (SELECT id FROM projects WHERE is_archived = 1)`, [id])
    }
    await exec(sqlite, db, 'COMMIT')
  } catch (err) {
    await exec(sqlite, db, 'ROLLBACK')
    throw err
  }
  await persistToUserFolder()
}

// ── Missing images ───────────────────────────────────────────────────────────

/** Images shown by a markdown text; `asset://` written inside code is just text. */
function shownImages(md: string): string[] {
  let text = md
  for (const [start, end] of codeRanges(md)) text = text.slice(0, start) + ' '.repeat(end - start) + text.slice(end)
  return parseAssetRefs(text)
}

export interface MissingImage {
  filename: string
  /** Records showing it, newest first */
  refs: TagRef[]
}

/**
 * Pasted images (asset://…) whose file is in none of the image folders, e.g.
 * after a sync problem or a file deleted outside the app. Report only: the
 * file may still be in OneDrive's recycle bin or version history. Null when
 * there is no storage folder to check.
 */
export async function findMissingImages(): Promise<MissingImage[] | null> {
  const files = await listAssetFilenames()
  if (!files) return null
  const byName = new Map<string, TagRef[]>()
  for (const src of SOURCES) {
    const where = src.textColumns.map(c => `${c} LIKE '%asset://%'`).join(' OR ')
    for (const row of await query(`SELECT * FROM (${src.select}) WHERE ${where}`)) {
      const names = new Set(src.textColumns.flatMap(col => shownImages((row[col] as string | null) ?? '')))
      for (const name of names) {
        if (files.has(name)) continue
        byName.set(name, [...(byName.get(name) ?? []), refTo(src.type, row)])
      }
    }
  }
  return [...byName.entries()]
    .map(([filename, refs]) => ({ filename, refs: refs.sort((a, b) => b.date.localeCompare(a.date)) }))
    .sort((a, b) => a.filename.localeCompare(b.filename))
}

// ── Empty notes ──────────────────────────────────────────────────────────────

export interface EmptyNote {
  id: number
  title: string
  createdAt: string
  /** Other text links to it, so removing it would break those links. */
  linkedTo: boolean
}

/** Notebook pages with no text (the Home page and the templates are never listed: they are chosen in Settings). */
export async function findEmptyNotes(): Promise<EmptyNote[]> {
  const rows = await query(`
    SELECT id, title, created_at FROM notebook_pages
    WHERE trim(body) = '' AND is_home = 0 AND template_for = ''
    ORDER BY created_at DESC`)
  if (rows.length === 0) return []
  const linked = await linkedKeys()
  return rows.map(r => ({
    id: r.id as number,
    title: (r.title as string) || 'Untitled',
    createdAt: r.created_at as string,
    linkedTo: linked.has(wikiLinkKey((r.title as string) || 'Untitled')),
  }))
}

/** Move these notes to the Trash (restorable for 30 days). */
export async function trashNotes(ids: number[]): Promise<void> {
  for (const id of ids) await moveToTrash('note', id)
}

// ── Possible duplicate contacts ──────────────────────────────────────────────

export interface DuplicateContacts {
  name: string
  contacts: { id: number; name: string; role: string }[]
}

/** Contacts whose names match apart from case, spacing or punctuation. */
export async function findDuplicateContacts(): Promise<DuplicateContacts[]> {
  const rows = await query(`SELECT id, name, role FROM contacts ORDER BY name COLLATE NOCASE`)
  const groups = new Map<string, DuplicateContacts['contacts']>()
  for (const r of rows) {
    const key = wikiLinkKey((r.name as string) ?? '').replace(/[^\p{L}\p{N}]/gu, '')
    if (!key) continue
    groups.set(key, [...(groups.get(key) ?? []), { id: r.id as number, name: r.name as string, role: (r.role as string) ?? '' }])
  }
  return [...groups.values()].filter(g => g.length > 1).map(contacts => ({ name: contacts[0].name, contacts }))
}

// ── Unused dropdown values ───────────────────────────────────────────────────

export interface UnusedOption {
  id: number
  type: DropdownType
  label: string
}

const OPTION_TYPES: DropdownType[] = ['priority', 'product_area', 'project_status']

/**
 * Dropdown values no project or task uses. Areas that are [[linked]] somewhere
 * are left out (deleting them would break those links), and so are the done
 * and on-hold statuses, which Mark Complete and the Dashboard rely on.
 */
export async function findUnusedOptions(): Promise<UnusedOption[]> {
  const rows = await query(`SELECT id, type, label, is_done, is_hold FROM dropdown_options WHERE type IN ('priority', 'product_area', 'project_status') ORDER BY type, sort_order`)
  const linked = await linkedKeys()
  const out: UnusedOption[] = []
  for (const r of rows) {
    const type = r.type as DropdownType
    const label = r.label as string
    if (!OPTION_TYPES.includes(type)) continue
    if (type === 'project_status' && (r.is_done || r.is_hold)) continue
    if (type === 'product_area' && linked.has(wikiLinkKey(label))) continue
    if (await getOptionUsageCount(r.id as number, type) === 0) out.push({ id: r.id as number, type, label })
  }
  return out
}

// ── Tags ─────────────────────────────────────────────────────────────────────

export { findSpacedTags, hyphenateSpacedTags } from './tags'

export interface SimilarTags {
  /** Most-used first. `inline` = written as #tag in some text, so the kept name must work as a #tag. */
  tags: { name: string; count: number; inline: boolean }[]
}

/** Tags that look like one tag written differently ("risk review" / "riskreview" / "risk-reviews"). */
export async function findSimilarTags(): Promise<SimilarTags[]> {
  const usage = (await getTagUsage()).map(t => ({ name: t.name, count: t.refs.length, inline: t.refs.some(r => r.snippet !== null || !r.inField) }))
  return groupSimilarTags(usage)
    .map(tags => ({ tags }))
    .sort((a, b) => a.tags[0].name.localeCompare(b.tags[0].name, undefined, { sensitivity: 'base' }))
}

/** Rename every other tag in the group onto `into`. Returns the number of records changed. */
export async function mergeTags(names: string[], into: string): Promise<number> {
  let changed = 0
  for (const name of names) if (tagKey(name) !== tagKey(into)) changed += await renameTag(name, into)
  return changed
}

// ── Quotes damaged by the line-break save bug ────────────────────────────

export interface DoubledQuote {
  ref: TagRef
  /** The first damaged quote in the record, before and after repair. */
  before: string
  after: string
}

/**
 * Records with a quote damaged by the 3.32.0 – 4.2.1 line-break bug (a quote
 * with a line break saved one level deeper on every save; src/lib/quoteRepair.ts).
 * Today's and future Journal entries are left out, as for every fix here.
 */
export async function findDoubledQuotes(): Promise<DoubledQuote[]> {
  const skip = skipCurrentJournal(await currentJournalIds())
  const found: DoubledQuote[] = []
  for (const src of SOURCES) {
    const where = src.textColumns.map(c => `${c} LIKE '%>%'`).join(' OR ')
    for (const row of await query(`SELECT * FROM (${src.select}) WHERE ${where}`)) {
      if (skip(src.type, row.id as number)) continue
      for (const col of src.textColumns) {
        const preview = doubledQuotePreview((row[col] as string | null) ?? '')
        if (preview) {
          found.push({ ref: refTo(src.type, row), ...preview })
          break
        }
      }
    }
  }
  return found.sort((a, b) => b.ref.date.localeCompare(a.ref.date))
}

/**
 * Bring the damaged quotes in these records back to one level. Only the chosen
 * records change (never today's or future Journal entries); dates are kept.
 * Returns the number of records changed.
 */
export async function repairDoubledQuotesIn(records: Pick<TagRef, 'sourceType' | 'id'>[]): Promise<number> {
  const chosen = new Set(records.map(r => `${r.sourceType}:${r.id}`))
  const current = skipCurrentJournal(await currentJournalIds())
  return rewriteRecords(repairDoubledQuotes, undefined, (type, id) => !chosen.has(`${type}:${id}`) || current(type, id))
}
