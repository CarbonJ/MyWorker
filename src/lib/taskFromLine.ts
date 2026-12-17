/**
 * A checklist line from a note or the Journal ("- [ ] Send DPA to [[Dana Lee]]
 * for [[Vendor Review]] #legal 📅 2026-12-20"), as the fields of a new task:
 * the words as the title, a [[project]] it names (or the one project the whole
 * note links to), a written date as the due date and #tags as tags. Links are
 * kept as plain names in the title; the tags and date move to their fields.
 */

import { findHashtags, normalizeTagName, tagKey } from './tags'
import { findWikiEntity, findWikiLinks } from './wikiLinks'
import type { WikiEntity } from '@/types'

export interface LineTask {
  title: string
  projectId: number | null
  dueDate: string | null
  tags: string[]
  /** Where the task came from, for its notes */
  notes: string
}

const DATE_RE = /(?:📅\s*)?\b(\d{4})-(\d{2})-(\d{2})\b/u

function realDate(y: string, m: string, d: string): string | null {
  const date = new Date(Number(y), Number(m) - 1, Number(d))
  return date.getMonth() === Number(m) - 1 && date.getDate() === Number(d) ? `${y}-${m}-${d}` : null
}

/** Active projects linked in `text`, in order, each once. */
function linkedProjects(text: string, entities: readonly WikiEntity[]): WikiEntity[] {
  const out: WikiEntity[] = []
  for (const l of findWikiLinks(text)) {
    const e = findWikiEntity(entities, l.name.trim())
    if (e?.type === 'project' && !e.archived && !out.some(o => o.id === e.id)) out.push(e)
  }
  return out
}

export function taskFromLine(line: string, opts: {
  entities: readonly WikiEntity[]
  /** The whole note, to find its project when the line names none */
  documentText: string
  /** Markdown for the task's notes, e.g. "From [[Vendor meeting]]" */
  source: string
}): LineTask {
  let text = line.replace(/\s+/g, ' ').trim()

  // Due date: the first real date written in the line
  let dueDate: string | null = null
  const date = DATE_RE.exec(text)
  if (date) {
    dueDate = realDate(date[1], date[2], date[3])
    if (dueDate) text = text.slice(0, date.index) + text.slice(date.index + date[0].length)
  }

  // #tags move to the tag field (removed from the end first, so offsets hold)
  const found = findHashtags(text)
  const tags: string[] = []
  for (const tag of found) {
    if (!tags.some(t => tagKey(t) === tagKey(tag.name))) tags.push(normalizeTagName(tag.name))
  }
  for (const tag of [...found].reverse()) text = text.slice(0, tag.index) + text.slice(tag.index + tag.length)

  const inLine = linkedProjects(line, opts.entities)
  const inDoc = linkedProjects(opts.documentText, opts.entities)
  const project = inLine[0] ?? (inDoc.length === 1 ? inDoc[0] : null)

  // [[Name]] → Name
  for (const l of findWikiLinks(text).reverse()) {
    text = text.slice(0, l.index) + l.name.trim() + text.slice(l.index + l.length)
  }
  const title = text.replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim()

  return { title: title || line.trim(), projectId: project?.id ?? null, dueDate, tags, notes: opts.source }
}
