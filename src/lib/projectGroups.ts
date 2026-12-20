/**
 * Projects screen: sections by Area (pure — no database access).
 *
 * Sections follow the Area list's order in Settings → Lists; projects with no
 * area, or with an area that no longer exists, are in "No area" at the end.
 * The screen's sort order is kept inside each section, and empty sections are
 * left out.
 */

export interface AreaGroup<P> {
  /** Stable key for remembering which sections are closed: `area-<id>` or `none`. */
  key: string
  label: string
  color: string
  projects: P[]
}

export const NO_AREA_KEY = 'none'

export function groupProjectsByArea<P extends { productAreaId: number | null }>(
  projects: readonly P[],
  areas: readonly { id: number; label: string; color: string }[],
): AreaGroup<P>[] {
  const known = new Set(areas.map(a => a.id))
  const byArea = new Map<number | null, P[]>()
  for (const p of projects) {
    const id = p.productAreaId != null && known.has(p.productAreaId) ? p.productAreaId : null
    const list = byArea.get(id)
    if (list) list.push(p)
    else byArea.set(id, [p])
  }
  const groups: AreaGroup<P>[] = []
  for (const a of areas) {
    const list = byArea.get(a.id)
    if (list) groups.push({ key: `area-${a.id}`, label: a.label, color: a.color, projects: list })
  }
  const none = byArea.get(null)
  if (none) groups.push({ key: NO_AREA_KEY, label: 'No area', color: '', projects: none })
  return groups
}

/** The projects in the order the sections show them (for the Review queue). */
export function groupedOrder<P>(groups: readonly AreaGroup<P>[]): P[] {
  return groups.flatMap(g => g.projects)
}
