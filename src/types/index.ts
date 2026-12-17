export type RagStatus = 'Red' | 'Amber' | 'Green'

export interface Stakeholder {
  name: string
}

export interface Contact {
  id: number
  name: string
  role: string
  groupName: string
  notes: string
  tags: string[]
  whosWho: string
  createdAt: string
  updatedAt: string
}

/** True when only the name field is populated — all other fields are empty. */
export function isStubContact(c: Contact): boolean {
  return !c.role && !c.groupName && !c.notes && c.tags.length === 0
}
export type TaskStatus = 'open' | 'in_progress' | 'done'
export type DropdownType = 'priority' | 'product_area' | 'project_status'

export interface Project {
  id: number
  workItem: string
  workDescription: string
  ragStatus: RagStatus
  priorityId: number | null
  latestStatus: string
  productAreaId: number | null
  statusId: number | null
  stakeholders: Stakeholder[]
  tags: string[]
  dueDate: string | null
  isArchived: boolean
  /** When the project was archived (UTC 'YYYY-MM-DD HH:MM:SS'); null when active. */
  archivedAt: string | null
  /** When the project was last marked reviewed (UTC 'YYYY-MM-DD HH:MM:SS'); null if never. */
  reviewedAt: string | null
  /** When the status comment, RAG or project status last changed (UTC 'YYYY-MM-DD HH:MM:SS'); null if never. */
  statusUpdatedAt: string | null
  /** Dashboard snooze: local date it wakes (YYYY-MM-DD), '9999-12-31' for on hold; null if not snoozed. */
  snoozedUntil: string | null
  /** The result the project delivers, in one statement ('' = not set yet). */
  outcome: string
  /** Why it matters to the business, in one statement ('' = not set yet). */
  businessValue: string
  /** Needs a weekly update (Project Detail → Weekly update). */
  weeklyUpdate: boolean
  /** When the last weekly update was saved (UTC 'YYYY-MM-DD HH:MM:SS'); null if never. */
  weeklyUpdateAt: string | null
  createdAt: string
  updatedAt: string
}

/** A number recorded against a project ("+25 participants impacted"). */
export interface ProjectMetric {
  id: number
  projectId: number
  /** What is counted, e.g. "Participants impacted" */
  label: string
  /** '$' (shown before the number), or a suffix such as 'hrs' or '%'; '' for a plain count */
  unit: string
  value: number
  /** Local YYYY-MM-DD the number applies to */
  date: string
  note: string
  /** The work log entry it was recorded from, if any */
  workLogId: number | null
  createdAt: string
}

export interface WorkLogEntry {
  id: number
  projectId: number
  note: string
  createdAt: string
  /** True for app-generated entries (e.g. task-completion log lines), false for user-written notes. */
  isSystem: boolean
}

export interface Task {
  id: number
  projectId: number | null
  /** Direct area association — only meaningful when projectId is null.
   *  When projectId is set, the effective area is inherited from the project. */
  productAreaId: number | null
  title: string
  description: string
  notes: string
  status: TaskStatus
  priorityId: number | null
  tags: string[]
  startDate: string | null
  dueDate: string | null
  createdAt: string
  updatedAt: string
  /** When the task was last set to done (UTC timestamp); null while it isn't done. */
  completedAt: string | null
  preArchiveStatus: TaskStatus | null
  isRecurring: boolean
  /** Waiting on someone else (a contact name); '' when not waiting. */
  waitingOn: string
  /** When to chase it up (local YYYY-MM-DD); only meaningful while waiting. */
  followUpDate: string | null
}

export interface DropdownOption {
  id: number
  type: DropdownType
  label: string
  sortOrder: number
  color: string
  /** Project status only: the status Mark Complete sets (at most one). */
  isDone: boolean
  /** Project status only: "on hold" — projects with it are snoozed on the Dashboard (at most one). */
  isHold: boolean
}

export interface NotebookPage {
  id: number
  title: string
  body: string
  starred: boolean
  /** Kept at the top of the Notebook list */
  pinned: boolean
  createdAt: string
  updatedAt: string
}

export interface WikiEntity {
  type: 'page' | 'project' | 'contact' | 'area'
  id: number
  name: string
  /** Archived projects still resolve links but are offered last in suggestions. */
  archived?: boolean
}

export interface NotebookBacklink {
  pageId: number
  pageTitle: string
  snippet: string
  createdAt: string
}

/** Reports screen: what a report includes. fields / filters are JSON (src/lib/report.ts parses them). */
export interface ReportPreset {
  id: number
  name: string
  fields: string
  filters: string
  sortOrder: number
  /** Markdown shown above the projects (e.g. a greeting) and below them (a sign-off). */
  intro: string
  outro: string
}

/** A report run from a preset: a draft until finalizedAt is set, then body is the Markdown as sent. */
export interface Report {
  id: number
  title: string
  /** Local YYYY-MM-DD. */
  reportDate: string
  presetId: number | null
  fields: string
  filters: string
  /** JSON: comments by project id. */
  comments: string
  /** Opening and closing text, copied from the preset and editable while a draft. */
  intro: string
  outro: string
  body: string
  /** UTC timestamp; null while a draft. */
  finalizedAt: string | null
  createdAt: string
  updatedAt: string
}
