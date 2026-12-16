/**
 * The command palette's screens and actions, in one list so Settings → Help
 * describes exactly what the palette offers (it can't fall behind).
 */
import type { LucideIcon } from 'lucide-react'
import { NEW_ICONS, SCREEN_ICONS } from '@/lib/icons'

export interface PaletteScreen {
  label: string
  path: string
  /** Extra words the palette matches on. */
  keywords: string
  icon: LucideIcon
  /** What the screen is for (Settings → Help). */
  desc: string
}

export const PALETTE_SCREENS: PaletteScreen[] = [
  { label: 'Projects', path: '/', keywords: 'projects home tasks', icon: SCREEN_ICONS.projects, desc: 'Project list with tasks; filters, saved views, due and upcoming' },
  { label: 'Journal', path: '/journal', keywords: 'journal daily digest home today', icon: SCREEN_ICONS.journal, desc: 'Today\'s journal beside your home note and the day\'s activity' },
  { label: 'Weekly Report', path: '/weekly', keywords: 'weekly report status', icon: SCREEN_ICONS.reports, desc: 'This week\'s work log by project, ready to copy' },
  { label: 'Monthly Report', path: '/monthly', keywords: 'monthly report status', icon: SCREEN_ICONS.reports, desc: 'The same for a calendar month' },
  { label: 'Dashboard', path: '/reporting', keywords: 'dashboard reporting meeting table attention review', icon: SCREEN_ICONS.dashboard, desc: 'Needs attention, Weekly Review and the all-projects table' },
  { label: 'Reports', path: '/reports', keywords: 'reports status report presets export management', icon: SCREEN_ICONS.reports, desc: 'Run report presets, add comments, keep what was sent' },
  { label: 'Calendar', path: '/calendar', keywords: 'calendar due dates schedule week month', icon: SCREEN_ICONS.calendar, desc: 'Tasks and projects by due date; drag to reschedule' },
  { label: 'Notebook', path: '/notebook', keywords: 'notebook notes pages', icon: SCREEN_ICONS.notebook, desc: 'Notes with wiki links' },
  { label: 'Contacts', path: '/contacts', keywords: 'contacts people stakeholders', icon: SCREEN_ICONS.contacts, desc: 'People and where they come up' },
  { label: 'Tags', path: '/tags', keywords: 'tags hashtags labels', icon: SCREEN_ICONS.tags, desc: 'Every tag; rename, merge or delete' },
  { label: 'Search', path: '/search', keywords: 'search find', icon: SCREEN_ICONS.search, desc: 'Full-text search across everything' },
  { label: 'Archive', path: '/archive', keywords: 'archive completed closed', icon: SCREEN_ICONS.archive, desc: 'Completed projects by quarter' },
  { label: 'Data Health', path: '/health', keywords: 'data health cleanup broken links duplicates tidy', icon: SCREEN_ICONS.health, desc: 'Broken links, missing images and other clutter, with fixes' },
  { label: 'Trash', path: '/trash', keywords: 'trash deleted restore recycle bin', icon: SCREEN_ICONS.trash, desc: 'Restore anything deleted in the last 30 days' },
  { label: 'Settings', path: '/settings', keywords: 'settings preferences options', icon: SCREEN_ICONS.settings, desc: 'This screen' },
]

export const PALETTE_ACTIONS: { label: string; desc: string; icon: LucideIcon }[] = [
  { label: 'New Project', desc: 'Opens the project form', icon: NEW_ICONS.project },
  { label: 'New Task', desc: 'Opens the quick task form', icon: NEW_ICONS.task },
  { label: 'New Note', desc: 'Opens the Notebook on a new page', icon: NEW_ICONS.note },
  { label: 'Run report preset', desc: 'One per preset, e.g. "Run Weekly to management": starts today\'s report, or opens today\'s draft if there is one', icon: SCREEN_ICONS.reports },
]
