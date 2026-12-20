/**
 * "Reset screen layouts" (Settings → General): the filters, sort orders,
 * column widths and split positions screens remember. Saved views, display
 * settings and data are not touched.
 */

export const LAYOUT_KEYS = [
  // Projects screen filters and sorts
  'myworker:prime-rag2', 'myworker:prime-priority2', 'myworker:prime-area2', 'myworker:prime-status2',
  'myworker:prime-tags2', 'myworker:prime-proj-sorts2', 'myworker:prime-gen-status2', 'myworker:prime-gen-sorts2',
  'myworker:upcoming-mode', 'myworker:prime-pane-view', 'myworker:prime-group-area', 'myworker:prime-closed-areas',
  // Project Detail
  'myworker:project-split', 'myworker:pd-task-sorts', 'myworker:pd-filter-statuses', 'myworker:pd-filter-priorities',
  // Dashboard
  'myworker:reporting-sorts', 'myworker:reporting-col-widths', 'myworker:reportingMetricsOpen',
  // Side pane, Tags, Notebook, Search
  'myworker:pinned-view', 'myworker:pinned-split-pct',
  'myworker:tags-sort', 'myworker:tags-scope', 'myworker:tags-layout',
  'myworker:notebook-sort', 'myworker:notebook-last-page',
  'myworker:search-task-status',
] as const

/** Clears every remembered layout; returns how many were set. */
export function resetScreenLayouts(): number {
  let n = 0
  for (const key of LAYOUT_KEYS) {
    try {
      if (localStorage.getItem(key) !== null) { localStorage.removeItem(key); n++ }
    } catch { /* storage blocked */ }
  }
  return n
}
