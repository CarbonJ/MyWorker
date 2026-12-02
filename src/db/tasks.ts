import { query, run, insert } from './index'
import { addWorkLogEntry } from './workLog'
import { moveToTrash } from './trash'
import { parseTags, stringifyTags } from '@/lib/tags'
import type { Task, TaskStatus } from '@/types'

function rowToTask(row: Record<string, unknown>): Task {
  return {
    id: row.id as number,
    projectId: row.project_id as number | null,
    productAreaId: (row.product_area_id as number | null) ?? null,
    title: row.title as string,
    description: row.description as string,
    notes: row.notes as string,
    status: row.status as TaskStatus,
    priorityId: row.priority_id as number | null,
    tags: parseTags(row.tags as string),
    startDate: row.start_date as string | null,
    dueDate: row.due_date as string | null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    completedAt: (row.completed_at as string | null) ?? null,
    preArchiveStatus: (row.pre_archive_status as TaskStatus | null) ?? null,
    isRecurring: !!(row.is_recurring as number),
    waitingOn: (row.waiting_on as string | null) ?? '',
    followUpDate: (row.follow_up_date as string | null) ?? null,
  }
}

export async function getTaskById(id: number): Promise<Task | null> {
  const rows = await query(`SELECT * FROM tasks WHERE id = ?`, [id])
  return rows.length > 0 ? rowToTask(rows[0]) : null
}

export async function getTasksByProject(projectId: number): Promise<Task[]> {
  const rows = await query(
    `SELECT * FROM tasks WHERE project_id = ? ORDER BY due_date ASC, created_at ASC`,
    [projectId],
  )
  return rows.map(rowToTask)
}

export async function getOpenTasksByProject(projectId: number): Promise<Task[]> {
  const rows = await query(
    `SELECT * FROM tasks
     WHERE project_id = ? AND status IN ('open', 'in_progress')
     ORDER BY due_date ASC, created_at ASC`,
    [projectId],
  )
  return rows.map(rowToTask)
}

/** Returns all tasks that are overdue or due today, excluding tasks on archived projects */
export async function getDueSoonTasks(): Promise<Task[]> {
  // Archive membership is the is_archived flag (migration v14), not the status
  // label — a project archived under any status name keeps its tasks excluded.
  // date('now', 'localtime') so "due today" flips at local midnight, not UTC.
  const rows = await query(
    `SELECT t.* FROM tasks t
     LEFT JOIN projects p ON t.project_id = p.id
     WHERE t.status != 'done'
       AND t.due_date IS NOT NULL
       AND t.due_date <= date('now', 'localtime')
       AND (t.project_id IS NULL OR p.is_archived = 0)
     ORDER BY t.due_date ASC`,
  )
  return rows.map(rowToTask)
}

export interface CreateTaskInput {
  projectId?: number | null
  /** Direct area — only used when projectId is null (area tasks). */
  productAreaId?: number | null
  title: string
  description?: string
  notes?: string
  status?: TaskStatus
  priorityId?: number | null
  tags?: string[]
  startDate?: string | null
  dueDate?: string | null
  isRecurring?: boolean
  waitingOn?: string
  followUpDate?: string | null
}

/** Open tasks waiting on this person (any case), soonest follow-up first, undated last. */
export async function getTasksWaitingOn(name: string): Promise<Task[]> {
  const rows = await query(
    `SELECT * FROM tasks WHERE status != 'done' AND waiting_on = ? COLLATE NOCASE
     ORDER BY follow_up_date IS NULL, follow_up_date, title`,
    [name.trim()],
  )
  return rows.map(rowToTask)
}

export async function getAllTasks(): Promise<Task[]> {
  const rows = await query(
    `SELECT * FROM tasks
     ORDER BY
       CASE WHEN due_date IS NULL THEN 1 ELSE 0 END,
       due_date ASC,
       created_at ASC`,
  )
  return rows.map(rowToTask)
}

export async function createTask(input: CreateTaskInput): Promise<number> {
  return await insert(
    `INSERT INTO tasks
      (project_id, product_area_id, title, description, notes, status, priority_id, tags, start_date, due_date, is_recurring,
       waiting_on, follow_up_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.projectId ?? null,
      // Only persist direct area when there is no project; otherwise it is inherited from the project
      input.projectId ? null : (input.productAreaId ?? null),
      input.title,
      input.description ?? '',
      input.notes ?? '',
      input.status ?? 'open',
      input.priorityId ?? null,
      stringifyTags(input.tags ?? []),
      input.startDate ?? null,
      input.dueDate ?? null,
      input.isRecurring ? 1 : 0,
      (input.waitingOn ?? '').trim(),
      input.followUpDate ?? null,
    ],
  )
}

export interface UpdateTaskInput extends Partial<CreateTaskInput> {
  id: number
}

export async function updateTask(input: UpdateTaskInput): Promise<void> {
  const rows = await query(`SELECT * FROM tasks WHERE id = ?`, [input.id])
  if (rows.length === 0) throw new Error(`Task ${input.id} not found`)
  const current = rowToTask(rows[0])

  const newProjectId = input.projectId !== undefined ? input.projectId : current.projectId
  const newProductAreaId = newProjectId
    ? null  // area is inherited from the project; clear any direct value
    : (input.productAreaId !== undefined ? input.productAreaId : current.productAreaId)

  await run(
    `UPDATE tasks SET
      project_id      = ?,
      product_area_id = ?,
      title           = ?,
      description     = ?,
      notes           = ?,
      status          = ?,
      priority_id     = ?,
      tags            = ?,
      start_date      = ?,
      due_date        = ?,
      is_recurring    = ?,
      waiting_on      = ?,
      follow_up_date  = ?
     WHERE id = ?`,
    [
      newProjectId,
      newProductAreaId,
      input.title ?? current.title,
      input.description ?? current.description,
      input.notes ?? current.notes,
      input.status ?? current.status,
      input.priorityId !== undefined ? input.priorityId : current.priorityId,
      stringifyTags(input.tags !== undefined ? input.tags : current.tags),
      input.startDate !== undefined ? input.startDate : current.startDate,
      input.dueDate !== undefined ? input.dueDate : current.dueDate,
      input.isRecurring !== undefined ? (input.isRecurring ? 1 : 0) : (current.isRecurring ? 1 : 0),
      (input.waitingOn !== undefined ? input.waitingOn : current.waitingOn).trim(),
      input.followUpDate !== undefined ? input.followUpDate : current.followUpDate,
      input.id,
    ],
  )
}

/** Moves the task to the Trash. */
export async function deleteTask(id: number): Promise<void> {
  await moveToTrash('task', id)
}

export interface CompletedAreaTask {
  id: number
  title: string
  productAreaId: number | null
  areaName: string | null
  completedAt: string
}

/**
 * Completed tasks that have NO project, for a given local date (by completed_at), joined
 * to their direct product area. Used by the Daily Digest, since project-less task
 * completions create no work-log entry and would otherwise never surface.
 */
export async function getCompletedGeneralTasksByDate(date: string): Promise<CompletedAreaTask[]> {
  const rows = await query(
    `SELECT t.id, t.title, t.product_area_id, t.completed_at,
            d.label AS area_name, d.sort_order AS area_sort
     FROM tasks t
     LEFT JOIN dropdown_options d ON d.id = t.product_area_id AND d.type = 'product_area'
     WHERE t.project_id IS NULL AND t.status = 'done'
       AND DATE(t.completed_at, 'localtime') = ?
     ORDER BY (d.sort_order IS NULL), d.sort_order, t.completed_at`,
    [date],
  )
  return rows.map(r => ({
    id: r.id as number,
    title: r.title as string,
    productAreaId: (r.product_area_id as number | null) ?? null,
    areaName: (r.area_name as string | null) ?? null,
    completedAt: r.completed_at as string,
  }))
}

/** When archiving a project: bulk-mark all open/in_progress tasks as done,
 *  saving their current status so they can be restored on reopen. */
export async function archiveTasksByProject(projectId: number): Promise<void> {
  await run(
    `UPDATE tasks
     SET pre_archive_status = status,
         status = 'done'
     WHERE project_id = ?
       AND status IN ('open', 'in_progress')`,
    [projectId],
  )
}

/** When reopening a project: restore tasks that were auto-closed by archiving
 *  back to their pre-archive status, then clear the snapshot. */
export async function restoreTasksByProject(projectId: number): Promise<void> {
  await run(
    `UPDATE tasks
     SET status = pre_archive_status,
         pre_archive_status = NULL
     WHERE project_id = ?
       AND pre_archive_status IS NOT NULL`,
    [projectId],
  )
}

/**
 * Record a task's status change in its project's work log (as a system entry).
 * The one place these lines are written, so every way of changing a status —
 * the status circle, the Edit Task form, the recurring-task prompt — logs the
 * same thing:
 *   → in progress      "▶ Started: <title>"
 *   → done             "✓ Completed: <title>"
 *   done → open        "↩ Reopened: <title>"
 * `detail` is appended to the line (e.g. a recurring task's next due date).
 * Tasks without a project have no work log; returns whether a line was written.
 */
export async function logTaskStatusChange(
  task: Pick<Task, 'projectId' | 'title'>,
  from: TaskStatus,
  to: TaskStatus,
  detail = '',
): Promise<boolean> {
  if (!task.projectId || from === to) return false
  const label =
    to === 'in_progress' ? '▶ Started' :
    to === 'done' ? '✓ Completed' :
    from === 'done' ? '↩ Reopened' : null
  if (!label) return false
  await addWorkLogEntry(task.projectId, `${label}: ${task.title}${detail}`, true)
  return true
}
