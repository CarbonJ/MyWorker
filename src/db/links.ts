/**
 * Wiki-link maintenance and "mentioned in" lookups.
 *
 * [[Name]] links are plain text matched to an entity by name, so renaming an
 * entity would orphan every link to it. renameWikiLinks() rewrites them, and is
 * called by the update functions for projects, contacts, notebook pages and
 * areas — callers never need to remember it.
 */

import { query } from './index'
import { rebuildAllLinks } from './notebook'
import { SOURCES, rewriteRecords, snippetAround, type TagRef } from './tags'
import { findWikiLinks, indexOfWikiLink, replaceWikiLink, wikiLinkKey } from '@/lib/wikiLinks'
import { firstContentLine, lineWithLink } from '@/lib/plainLine'
import type { LatestItem } from '@/lib/projectLatest'

/**
 * Window event fired after links were rewritten, or a linkable entity was
 * created, renamed, archived or restored, so cached entity lists refresh.
 */
export const LINKS_CHANGED_EVENT = 'myworker:links-changed'

/** Tells open editors their [[link]] suggestions may be out of date. */
export function notifyLinksChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(LINKS_CHANGED_EVENT))
}

/** How many linkable entities (of any type) currently carry this name. */
async function countEntitiesNamed(name: string): Promise<number> {
  const rows = await query(
    `SELECT (SELECT COUNT(*) FROM projects WHERE work_item = ?1 COLLATE NOCASE)
          + (SELECT COUNT(*) FROM contacts WHERE name = ?1 COLLATE NOCASE)
          + (SELECT COUNT(*) FROM notebook_pages WHERE title = ?1 COLLATE NOCASE)
          + (SELECT COUNT(*) FROM dropdown_options WHERE type = 'product_area' AND label = ?1 COLLATE NOCASE) AS n`,
    [name],
  )
  return Number(rows[0]?.n ?? 0)
}

/**
 * Call AFTER an entity was renamed from `oldName` to `newName`: repoints every
 * [[oldName]] link at the new name. Skipped when the links would be ambiguous —
 * another entity still has the old name (the links may be meant for it), or the
 * new name is shared with another entity. Returns the number of records changed.
 */
export async function renameWikiLinks(oldName: string, newName: string): Promise<number> {
  const from = oldName.trim()
  const to = newName.trim()
  if (!from || !to || from === to || from.toLowerCase() === 'untitled') return 0
  if (await countEntitiesNamed(from) > 0) return 0
  if (from.toLowerCase() !== to.toLowerCase() && await countEntitiesNamed(to) > 1) return 0

  const changed = await rewriteRecords(text => replaceWikiLink(text, from, to))
  if (changed > 0) {
    await rebuildAllLinks()
    notifyLinksChanged()
  }
  return changed
}

/**
 * Records whose text links to `name` with a [[wiki link]] — work log entries,
 * tasks, journal entries, projects and contacts. Notebook pages are left out:
 * they are covered by the notebook_links backlink index (getBacklinks).
 * Newest first.
 */
export async function getMentions(name: string): Promise<TagRef[]> {
  const target = name.trim()
  if (!target) return []
  // LIKE narrows the scan to text with a link in it; indexOfWikiLink is the real
  // test (stored text may differ from the name by escapes, spacing or case).
  const refs: TagRef[] = []
  for (const src of SOURCES) {
    if (src.type === 'note') continue
    const where = src.textColumns.map(c => `${c} LIKE '%[%'`).join(' OR ')
    const rows = await query(`SELECT * FROM (${src.select}) WHERE ${where}`)
    for (const row of rows) {
      for (const col of src.textColumns) {
        const text = (row[col] as string | null) ?? ''
        const at = indexOfWikiLink(text, target)
        if (at === -1) continue
        refs.push({
          sourceType: src.type,
          id: row.id as number,
          title: (row.title as string) || 'Untitled',
          projectId: (row.project_id as number | null) ?? null,
          inField: false,
          snippet: snippetAround(text, at, target.length + 4),
          date: (row.date as string) ?? '',
        })
        break
      }
    }
  }
  return refs.sort((a, b) => b.date.localeCompare(a.date))
}

/**
 * For the Projects screen and the Dashboard: every notebook page that links to
 * a project, and every other record that mentions one, as one item per record
 * and project. Notes come from the notebook_links index (dated by their last
 * edit); mentions are found by scanning the same records as getMentions(), in
 * one pass for all projects. A record never counts as a mention of the project
 * it belongs to.
 */
export async function getProjectLinkItems(): Promise<{ projectId: number; item: LatestItem }[]> {
  const out: { projectId: number; item: LatestItem }[] = []

  const notes = await query(
    `SELECT nl.target_id AS project_id, np.id, np.title, np.body, np.updated_at
     FROM notebook_links nl JOIN notebook_pages np ON np.id = nl.source_page_id
     WHERE nl.target_type = 'project'`,
  )
  for (const row of notes) {
    const body = (row.body as string) ?? ''
    out.push({
      projectId: row.project_id as number,
      item: { kind: 'note', at: row.updated_at as string, pageId: row.id as number, title: (row.title as string) || 'Untitled', line: firstContentLine(body) },
    })
  }

  // Project names by link key (two projects can share a name: a link reaches both, as in getMentions)
  const byKey = new Map<string, { id: number; name: string }[]>()
  for (const row of await query(`SELECT id, work_item FROM projects`)) {
    const key = wikiLinkKey(row.work_item as string)
    if (!key) continue
    byKey.set(key, [...(byKey.get(key) ?? []), { id: row.id as number, name: row.work_item as string }])
  }
  if (byKey.size === 0) return out

  for (const src of SOURCES) {
    if (src.type === 'note') continue
    const where = src.textColumns.map(c => `${c} LIKE '%[%'`).join(' OR ')
    for (const row of await query(`SELECT * FROM (${src.select}) WHERE ${where}`)) {
      const sourceProjectId = (row.project_id as number | null) ?? null
      const seen = new Set<number>()
      for (const col of src.textColumns) {
        const text = (row[col] as string | null) ?? ''
        for (const link of findWikiLinks(text)) {
          for (const p of byKey.get(wikiLinkKey(link.name)) ?? []) {
            if (seen.has(p.id) || (src.type === 'project' ? row.id === p.id : sourceProjectId === p.id)) continue
            seen.add(p.id)
            out.push({
              projectId: p.id,
              item: {
                kind: 'mention', at: (row.date as string) ?? '', sourceType: src.type, id: row.id as number, sourceProjectId,
                title: (row.title as string) || 'Untitled', line: lineWithLink(text, p.name),
              },
            })
          }
        }
      }
    }
  }
  return out
}

/** When each notebook page linking to a project was last edited (one row per page and project; all projects, or one). */
export async function getLinkedNoteTimes(projectId?: number): Promise<{ projectId: number; at: string }[]> {
  const rows = await query(
    `SELECT nl.target_id AS project_id, np.updated_at
     FROM notebook_links nl JOIN notebook_pages np ON np.id = nl.source_page_id
     WHERE nl.target_type = 'project'${projectId === undefined ? '' : ' AND nl.target_id = ?'}`,
    projectId === undefined ? [] : [projectId],
  )
  return rows.map(r => ({ projectId: r.project_id as number, at: r.updated_at as string }))
}
