import { query, run, insert, exec, getDb, persistToUserFolder } from './index'
import { parseTags, stringifyTags } from '@/lib/tags'
import { getKnownTagNames } from './tags'
import { notifyLinksChanged, renameWikiLinks } from './links'
import { moveToTrash } from './trash'
import type { Project, RagStatus, Stakeholder } from '@/types'

function parseStakeholders(raw: string): Stakeholder[] {
  if (!raw || raw.trim() === '') return []
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) return parsed as Stakeholder[]
    return []
  } catch {
    // Legacy: plain comma-separated string — migrate on read
    return raw.split(',').map(n => ({ name: n.trim() })).filter(s => s.name)
  }
}

function stringifyStakeholders(stakeholders: Stakeholder[]): string {
  return stakeholders.length === 0 ? '' : JSON.stringify(stakeholders)
}

function rowToProject(row: Record<string, unknown>): Project {
  return {
    id: row.id as number,
    workItem: row.work_item as string,
    workDescription: row.work_desc as string,
    ragStatus: row.rag_status as RagStatus,
    priorityId: row.priority_id as number | null,
    latestStatus: row.latest_status as string,
    productAreaId: row.product_area_id as number | null,
    statusId: row.status_id as number | null,
    stakeholders: parseStakeholders(row.stakeholders as string),
    tags: parseTags(row.tags as string),
    dueDate: (row.due_date as string | null) ?? null,
    isArchived: !!(row.is_archived as number),
    archivedAt: (row.archived_at as string | null) ?? null,
    reviewedAt: (row.reviewed_at as string | null) ?? null,
    statusUpdatedAt: (row.status_updated_at as string | null) ?? null,
    snoozedUntil: (row.snoozed_until as string | null) ?? null,
    outcome: (row.outcome as string | null) ?? '',
    businessValue: (row.business_value as string | null) ?? '',
    weeklyUpdate: !!(row.weekly_update as number),
    weeklyUpdateAt: (row.weekly_update_at as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  }
}

/** Returns all non-archived projects, newest first */
export async function getAllProjects(): Promise<Project[]> {
  const rows = await query(`SELECT * FROM projects WHERE is_archived = 0 ORDER BY updated_at DESC`)
  return rows.map(rowToProject)
}

/** Returns every project regardless of archive status — used for lookups that need the full set */
export async function getAllProjectsIncludingArchived(): Promise<Project[]> {
  const rows = await query(`SELECT * FROM projects ORDER BY updated_at DESC`)
  return rows.map(rowToProject)
}

/** Returns all archived projects, newest first */
export async function getArchivedProjects(): Promise<Project[]> {
  const rows = await query(`SELECT * FROM projects WHERE is_archived = 1 ORDER BY COALESCE(archived_at, updated_at) DESC`)
  return rows.map(rowToProject)
}

/**
 * Close a project in one transaction: write the closing note to its work log,
 * mark its open tasks done (remembering their status for a later reopen),
 * archive it, and optionally set its status. All of it happens or none of it.
 */
export async function closeProject(id: number, closingNote: string, doneStatusId: number | null): Promise<void> {
  const { sqlite, db } = getDb()
  await exec(sqlite, db, 'BEGIN')
  try {
    await exec(sqlite, db, `INSERT INTO work_log_entries (project_id, note, is_system) VALUES (?, ?, 0)`, [id, closingNote])
    await exec(sqlite, db,
      `UPDATE tasks SET pre_archive_status = status, status = 'done'
       WHERE project_id = ? AND status IN ('open', 'in_progress')`, [id])
    await exec(sqlite, db,
      `UPDATE projects SET is_archived = 1, status_id = COALESCE(?, status_id) WHERE id = ?`, [doneStatusId, id])
    await exec(sqlite, db, 'COMMIT')
  } catch (err) {
    await exec(sqlite, db, 'ROLLBACK')
    throw err
  }
  await persistToUserFolder()
  notifyLinksChanged()
}

/** Reopen an archived project in one transaction, restoring the tasks that closing it auto-completed. */
export async function reopenProject(id: number): Promise<void> {
  const { sqlite, db } = getDb()
  await exec(sqlite, db, 'BEGIN')
  try {
    await exec(sqlite, db,
      `UPDATE tasks SET status = pre_archive_status, pre_archive_status = NULL
       WHERE project_id = ? AND pre_archive_status IS NOT NULL`, [id])
    await exec(sqlite, db, `UPDATE projects SET is_archived = 0, status_id = NULL WHERE id = ?`, [id])
    await exec(sqlite, db, 'COMMIT')
  } catch (err) {
    await exec(sqlite, db, 'ROLLBACK')
    throw err
  }
  await persistToUserFolder()
  notifyLinksChanged()
}

/** Marks a project as archived (independent of its status label). */
export async function archiveProject(id: number): Promise<void> {
  await run(`UPDATE projects SET is_archived = 1 WHERE id = ?`, [id])
  notifyLinksChanged()
}

/** Restores an archived project back to active. */
export async function restoreProject(id: number): Promise<void> {
  await run(`UPDATE projects SET is_archived = 0 WHERE id = ?`, [id])
  notifyLinksChanged()
}

export async function getProjectById(id: number): Promise<Project | null> {
  const rows = await query(`SELECT * FROM projects WHERE id = ?`, [id])
  return rows.length > 0 ? rowToProject(rows[0]) : null
}

export interface CreateProjectInput {
  workItem: string
  workDescription?: string
  ragStatus?: RagStatus
  priorityId?: number | null
  latestStatus?: string
  productAreaId?: number | null
  statusId?: number | null
  stakeholders?: Stakeholder[]
  tags?: string[]
  dueDate?: string | null
  outcome?: string
  businessValue?: string
  weeklyUpdate?: boolean
}

export async function createProject(input: CreateProjectInput): Promise<number> {
  const id = await insert(
    `INSERT INTO projects
      (work_item, work_desc, rag_status, priority_id, latest_status, product_area_id, status_id, stakeholders, tags, due_date,
       outcome, business_value, weekly_update)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.workItem,
      input.workDescription ?? '',
      input.ragStatus ?? 'Green',
      input.priorityId ?? null,
      input.latestStatus ?? '',
      input.productAreaId ?? null,
      input.statusId ?? null,
      stringifyStakeholders(input.stakeholders ?? []),
      stringifyTags(input.tags ?? []),
      input.dueDate ?? null,
      (input.outcome ?? '').trim(),
      (input.businessValue ?? '').trim(),
      input.weeklyUpdate ? 1 : 0,
    ],
  )
  notifyLinksChanged()
  return id
}

export interface UpdateProjectInput extends Partial<CreateProjectInput> {
  id: number
}

export async function updateProject(input: UpdateProjectInput): Promise<void> {
  const current = await getProjectById(input.id)
  if (!current) throw new Error(`Project ${input.id} not found`)

  // A changed status comment, RAG or project status is a status update, and
  // also counts as reviewing the project (Dashboard).
  const statusChanged =
    (input.latestStatus !== undefined && input.latestStatus !== current.latestStatus) ||
    (input.ragStatus !== undefined && input.ragStatus !== current.ragStatus) ||
    (input.statusId !== undefined && input.statusId !== current.statusId)

  await run(
    `UPDATE projects SET
      work_item       = ?,
      work_desc       = ?,
      rag_status      = ?,
      priority_id     = ?,
      latest_status   = ?,
      product_area_id = ?,
      status_id       = ?,
      stakeholders    = ?,
      tags            = ?,
      due_date        = ?,
      outcome         = ?,
      business_value  = ?,
      weekly_update   = ?,
      status_updated_at = CASE WHEN ? THEN datetime('now') ELSE status_updated_at END,
      reviewed_at       = CASE WHEN ? THEN datetime('now') ELSE reviewed_at END
     WHERE id = ?`,
    [
      input.workItem ?? current.workItem,
      input.workDescription ?? current.workDescription,
      input.ragStatus ?? current.ragStatus,
      input.priorityId !== undefined ? input.priorityId : current.priorityId,
      input.latestStatus ?? current.latestStatus,
      input.productAreaId !== undefined ? input.productAreaId : current.productAreaId,
      input.statusId !== undefined ? input.statusId : current.statusId,
      stringifyStakeholders(input.stakeholders !== undefined ? input.stakeholders : current.stakeholders),
      stringifyTags(input.tags !== undefined ? input.tags : current.tags),
      input.dueDate !== undefined ? input.dueDate : current.dueDate,
      input.outcome !== undefined ? input.outcome.trim() : current.outcome,
      input.businessValue !== undefined ? input.businessValue.trim() : current.businessValue,
      (input.weeklyUpdate ?? current.weeklyUpdate) ? 1 : 0,
      statusChanged ? 1 : 0,
      statusChanged ? 1 : 0,
      input.id,
    ],
  )
  // Keep [[links]] to this project working after a rename
  if (input.workItem !== undefined && input.workItem !== current.workItem) {
    await renameWikiLinks(current.workItem, input.workItem)
    notifyLinksChanged()
  }
}

/** Marks the project reviewed now (Dashboard → Weekly Review). */
export async function markProjectReviewed(id: number): Promise<void> {
  await run(`UPDATE projects SET reviewed_at = datetime('now') WHERE id = ?`, [id])
}

/** Puts back an earlier reviewed_at (undo of markProjectReviewed). */
export async function restoreProjectReviewed(id: number, reviewedAt: string | null): Promise<void> {
  await run(`UPDATE projects SET reviewed_at = ? WHERE id = ?`, [reviewedAt, id])
}

/**
 * Saves a weekly update: the text goes to the work log (a user-written entry,
 * so it is activity and counts as a review) and the project's weekly_update_at
 * is set, in one transaction. Returns the new entry's id.
 */
export async function saveWeeklyUpdate(id: number, note: string): Promise<number> {
  const { sqlite, db } = getDb()
  let entryId = 0
  await exec(sqlite, db, 'BEGIN')
  try {
    await exec(sqlite, db, `INSERT INTO work_log_entries (project_id, note, is_system) VALUES (?, ?, 0)`, [id, note])
    entryId = Number((await exec(sqlite, db, `SELECT last_insert_rowid() AS id`))[0].id)
    await exec(sqlite, db,
      `UPDATE projects SET weekly_update_at = datetime('now'), reviewed_at = datetime('now') WHERE id = ?`, [id])
    await exec(sqlite, db, 'COMMIT')
  } catch (err) {
    await exec(sqlite, db, 'ROLLBACK')
    throw err
  }
  await persistToUserFolder()
  notifyLinksChanged()
  return entryId
}

/** Snoozes the project on the Dashboard until a local date ('9999-12-31' = on hold), or wakes it (null). */
export async function setProjectSnooze(id: number, until: string | null): Promise<void> {
  await run(`UPDATE projects SET snoozed_until = ? WHERE id = ?`, [until, id])
}

/** Moves the project — with its tasks and work log entries — to the Trash. */
export async function deleteProject(id: number): Promise<void> {
  await moveToTrash('project', id)
}

/** Renames a stakeholder across all projects. */
/**
 * A contact was renamed: rename them on projects' stakeholder lists and in
 * tasks' "Waiting on", in one transaction. This is upkeep, not an edit, so each
 * record's updated_at is put back (the triggers ignore writes to updated_at itself).
 */
export async function renameContactReferences(oldName: string, newName: string): Promise<void> {
  const { sqlite, db } = getDb()
  let changed = 0
  await exec(sqlite, db, 'BEGIN')
  try {
    const projects = await exec(sqlite, db, `SELECT id, stakeholders, updated_at FROM projects WHERE stakeholders IS NOT NULL AND stakeholders != ''`)
    for (const row of projects) {
      const parsed = parseStakeholders(row.stakeholders as string)
      const updated = parsed.map(s => s.name === oldName ? { ...s, name: newName } : s)
      if (!updated.some((s, i) => s.name !== parsed[i].name)) continue
      await exec(sqlite, db, `UPDATE projects SET stakeholders = ? WHERE id = ?`, [stringifyStakeholders(updated), row.id as number])
      await exec(sqlite, db, `UPDATE projects SET updated_at = ? WHERE id = ?`, [row.updated_at as string, row.id as number])
      changed++
    }
    const tasks = await exec(sqlite, db, `SELECT id, updated_at FROM tasks WHERE waiting_on = ? COLLATE NOCASE`, [oldName])
    for (const row of tasks) {
      await exec(sqlite, db, `UPDATE tasks SET waiting_on = ? WHERE id = ?`, [newName, row.id as number])
      await exec(sqlite, db, `UPDATE tasks SET updated_at = ? WHERE id = ?`, [row.updated_at as string, row.id as number])
      changed++
    }
    await exec(sqlite, db, 'COMMIT')
  } catch (err) {
    await exec(sqlite, db, 'ROLLBACK')
    throw err
  }
  if (changed > 0) await persistToUserFolder()
}

/** Removes a stakeholder from all projects. */
export async function deleteStakeholder(name: string): Promise<void> {
  const rows = await query(`SELECT id, stakeholders FROM projects WHERE stakeholders IS NOT NULL AND stakeholders != ''`)
  for (const row of rows) {
    const parsed = parseStakeholders(row.stakeholders as string)
    const updated = parsed.filter(s => s.name !== name)
    if (updated.length !== parsed.length) {
      await run(`UPDATE projects SET stakeholders = ? WHERE id = ?`, [stringifyStakeholders(updated), row.id as number])
    }
  }
}

/** Returns active projects where the named contact appears as a stakeholder, newest first. */
export async function getProjectsByStakeholder(contactName: string): Promise<Project[]> {
  const rows = await query(
    `SELECT * FROM projects WHERE is_archived = 0 AND stakeholders LIKE ? ORDER BY updated_at DESC`,
    [`%"name":"${contactName.replace(/"/g, '\\"')}"%`]
  )
  return rows.map(rowToProject)
}

/** Returns a sorted, deduplicated list of all stakeholder names — from projects and the contacts table. */
export async function getAllStakeholderNames(): Promise<string[]> {
  const [projectRows, contactRows] = await Promise.all([
    query(`SELECT stakeholders FROM projects WHERE stakeholders != '' AND stakeholders IS NOT NULL`),
    query(`SELECT name FROM contacts ORDER BY name COLLATE NOCASE ASC`),
  ])
  const nameSet = new Set<string>()
  for (const row of projectRows) {
    const parsed = parseStakeholders(row.stakeholders as string)
    for (const s of parsed) if (s.name.trim()) nameSet.add(s.name.trim())
  }
  for (const row of contactRows) {
    const name = (row.name as string).trim()
    if (name) nameSet.add(name)
  }
  return [...nameSet].sort((a, b) => a.localeCompare(b))
}

/** All tag names in use — tag fields and inline #tags — for autocomplete. */
export function getAllTagNames(): Promise<string[]> {
  return getKnownTagNames()
}
