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
  createdAt: string
  updatedAt: string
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
