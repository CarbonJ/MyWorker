/**
 * The newest thing written about each project (pure — no database access).
 *
 * The Projects screen shows one line per project: the newest of its own work
 * log entries (task status lines excluded), notebook pages that link to it,
 * and other records that mention it with a [[link]] (Journal days, tasks and
 * work log entries of other projects, contacts) — the same items as the
 * project's Work Log pane.
 */

import type { WorkLogEntry } from '@/types'
import type { TagSourceType } from '@/db/tags'

export type LatestItem =
  | { kind: 'log'; at: string; entry: WorkLogEntry }
  /** A notebook page linking to the project; `at` is when the page was last edited. */
  | { kind: 'note'; at: string; pageId: number; title: string; line: string }
  /** Another record mentioning the project; `sourceProjectId` is the project that record belongs to, if any. */
  | { kind: 'mention'; at: string; sourceType: TagSourceType; id: number; sourceProjectId: number | null; title: string; line: string }

/** Comparable timestamp: Journal days are bare dates, so they count from midday (as in the Work Log pane). */
export function activityKey(at: string): string {
  return at.length === 10 ? `${at} 12:00:00` : at
}

/** The newest item per project. */
export function newestPerProject(items: Iterable<{ projectId: number; item: LatestItem }>): Map<number, LatestItem> {
  const out = new Map<number, LatestItem>()
  for (const { projectId, item } of items) {
    const cur = out.get(projectId)
    if (!cur || activityKey(item.at) > activityKey(cur.at)) out.set(projectId, item)
  }
  return out
}

/** Work log entries the user wrote, as items (task status lines are left out). */
export function logItems(entries: Iterable<WorkLogEntry>): { projectId: number; item: LatestItem }[] {
  const out: { projectId: number; item: LatestItem }[] = []
  for (const e of entries) if (!e.isSystem) out.push({ projectId: e.projectId, item: { kind: 'log', at: e.createdAt, entry: e } })
  return out
}
