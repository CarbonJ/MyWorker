import { describe, it, expect } from 'vitest'
import {
  buildReportMarkdown, commentFromWeeklyUpdate, initialComments, parseFields, parseFilters,
  reportPlainText, reportProjects, DEFAULT_FIELDS, NO_FILTERS, type ReportData,
} from './report'
import { formatWeeklyUpdate } from './weeklyUpdate'
import type { DropdownOption, Project, Task, WorkLogEntry } from '@/types'

function project(over: Partial<Project> & { id: number; workItem: string }): Project {
  return {
    workDescription: '', ragStatus: 'Green', priorityId: null, latestStatus: '',
    productAreaId: null, statusId: null, stakeholders: [], tags: [], dueDate: null,
    isArchived: false, archivedAt: null, reviewedAt: null, statusUpdatedAt: null, snoozedUntil: null,
    outcome: '', businessValue: '', weeklyUpdate: false, weeklyUpdateAt: null,
    createdAt: '2026-01-01 00:00:00', updatedAt: '2026-01-01 00:00:00',
    ...over,
  }
}
const opt = (id: number, type: DropdownOption['type'], label: string, sortOrder: number): DropdownOption =>
  ({ id, type, label, sortOrder, color: '#e11d48', isDone: false, isHold: false })
const entry = (id: number, projectId: number, note: string, createdAt: string, isSystem = false): WorkLogEntry =>
  ({ id, projectId, note, createdAt, isSystem })

const data = (projects: Project[], extra: Partial<ReportData> = {}): ReportData => ({
  projects,
  productAreas: [opt(10, 'product_area', 'Third Party', 1), opt(11, 'product_area', 'Ops', 0)],
  priorities: [opt(20, 'priority', 'High', 0), opt(21, 'priority', 'Low', 1)],
  projectStatuses: [opt(30, 'project_status', 'Active', 0)],
  tasks: [], workLog: [], metrics: [],
  ...extra,
})

describe('buildReportMarkdown', () => {
  it('renders the brief layout, grouped by area in area order, without emoji or colour', () => {
    const md = buildReportMarkdown({
      title: 'Weekly to management', date: '2027-01-05', fields: DEFAULT_FIELDS, filters: NO_FILTERS,
      comments: { 1: 'Legal sign-off Friday\nthen rollout' },
      data: data([
        project({ id: 1, workItem: 'Vendor Risk', productAreaId: 10, ragStatus: 'Red', outcome: 'Fewer surprises', businessValue: 'Audit time', latestStatus: 'Slipping a week' }),
        project({ id: 2, workItem: 'Controls', productAreaId: 11 }),
      ]),
    })
    expect(md).toBe([
      '# Weekly to management',
      '',
      '_Generated 01/05/2027_',
      '',
      '## Ops',
      '',
      '### Controls',
      '',
      '**Desired Outcome:** —',
      '',
      '**Value:** —',
      '',
      '**Status:** —',
      '',
      '## Third Party',
      '',
      '### Vendor Risk',
      '',
      '**Desired Outcome:** Fewer surprises',
      '',
      '**Value:** Audit time',
      '',
      '**Status:** *Slipping a week*',
      '',
      '**Comments:** Legal sign-off Friday  \nthen rollout',
      '',
    ].join('\n'))
    expect(md).not.toMatch(/[🔴🟡🟢]/u)
  })

  it('renders the other fields in the chosen order', () => {
    const md = buildReportMarkdown({
      title: 'R', date: '2026-12-10',
      fields: ['rag', 'priority', 'projectStatus', 'due', 'value', 'latestUpdate', 'nextSteps'],
      filters: NO_FILTERS, comments: {},
      data: data([project({ id: 1, workItem: 'A', ragStatus: 'Amber', priorityId: 20, statusId: 30, dueDate: '2027-01-15', businessValue: 'Saves money' })], {
        workLog: [
          entry(1, 1, 'Older', '2026-12-01 10:00:00'),
          entry(2, 1, 'Met legal\nabout the DPA', '2026-12-08 10:00:00'),
          entry(3, 1, '✓ Completed: x', '2026-12-09 10:00:00', true),
        ],
        tasks: [
          { id: 1, projectId: 1, title: 'Later', status: 'open', dueDate: '2026-12-20' } as Task,
          { id: 2, projectId: 1, title: 'Doing', status: 'in_progress', dueDate: null } as Task,
          { id: 3, projectId: 1, title: 'Done', status: 'done', dueDate: null } as Task,
        ],
      }),
    })
    const body = md.slice(md.indexOf('### A'))
    expect(body).toBe([
      '### A', '',
      '**RAG:** Amber', '',
      '**Priority:** High', '',
      '**Project status:** Active', '',
      '**Due:** 01/15/2027', '',
      '**Value:** Saves money', '',
      '**Latest update (12/08/2026):** Met legal about the DPA', '',
      '**Next steps:**\n- Doing\n- Later (due 12/20/2026)', '',
    ].join('\n'))
  })

  it('leaves out archived projects and what the filters exclude', () => {
    const ps = [
      project({ id: 1, workItem: 'Kept', productAreaId: 10, ragStatus: 'Red' }),
      project({ id: 2, workItem: 'Archived', productAreaId: 10, isArchived: true }),
      project({ id: 3, workItem: 'Other area', productAreaId: 11 }),
      project({ id: 4, workItem: 'No area' }),
      project({ id: 5, workItem: 'Green one', productAreaId: 10, ragStatus: 'Green' }),
    ]
    expect(reportProjects(ps, { ...NO_FILTERS, excludedArea: [11, null], excludedRag: ['Green'] }).map(p => p.workItem)).toEqual(['Kept'])
    const md = buildReportMarkdown({ title: 'R', date: '2026-12-10', fields: [], filters: { ...NO_FILTERS, excludedRag: ['Red', 'Amber', 'Green'] }, comments: {}, data: data(ps) })
    expect(md).toContain('No projects match')
  })

  it('does not italicise a status that has its own asterisks', () => {
    const md = buildReportMarkdown({ title: 'R', date: '2026-12-10', fields: ['status'], filters: NO_FILTERS, comments: {},
      data: data([project({ id: 1, workItem: 'A', latestStatus: 'Blocked on **legal**' })]) })
    expect(md).toContain('**Status:** Blocked on **legal**')
  })

  it('puts the opening text after the date and the closing text last', () => {
    const md = buildReportMarkdown({ title: 'R', date: '2026-12-10', fields: ['status'], filters: NO_FILTERS, comments: {},
      intro: '  Hi team,\nhere is the week.  ', outro: 'Thanks', data: data([project({ id: 1, workItem: 'A', latestStatus: 'Fine' })]) })
    const parts = md.trim().split('\n\n')
    expect(parts[2]).toBe('Hi team,\nhere is the week.')
    expect(parts[parts.length - 1]).toBe('Thanks')
    expect(buildReportMarkdown({ title: 'R', date: '2026-12-10', fields: [], filters: NO_FILTERS, comments: {}, intro: '  ', data: data([]) }))
      .not.toContain('\n\n\n')
  })
})

describe('stored presets', () => {
  it('drops unknown fields and survives damaged JSON', () => {
    expect(parseFields('["status","bogus","status","rag"]')).toEqual(['status', 'rag'])
    expect(parseFields('not json')).toEqual(DEFAULT_FIELDS)
    expect(parseFilters('{"excludedRag":["Red","Pink"],"excludedArea":[1,null,"x"]}'))
      .toEqual({ ...NO_FILTERS, excludedRag: ['Red'], excludedArea: [1, null] })
    expect(parseFilters('{')).toEqual(NO_FILTERS)
  })
})

describe('comments from weekly updates', () => {
  const update = formatWeeklyUpdate({ problem: 'P', why: 'W', changed: '- Signed the DPA\n- Sent questionnaire', next: '- Rollout' })

  it('takes the "What changed?" answer', () => {
    expect(commentFromWeeklyUpdate(update)).toBe('- Signed the DPA\n- Sent questionnaire')
    expect(commentFromWeeklyUpdate('An ordinary entry')).toBe('')
    expect(commentFromWeeklyUpdate(formatWeeklyUpdate({ problem: '', why: '', changed: '', next: '' }))).toBe('')
  })

  it('uses only an update from the report\'s week', () => {
    const ps = [project({ id: 1, workItem: 'A' }), project({ id: 2, workItem: 'B' })]
    const log = [
      entry(1, 1, update, '2026-12-08 12:00:00'),       // Tue of the week of Mon 12/07
      entry(2, 2, update, '2026-12-03 12:00:00'),       // the week before
    ]
    expect(initialComments(ps, log, '2026-12-10')).toEqual({ 1: '- Signed the DPA\n- Sent questionnaire' })
  })
})

describe('reportPlainText', () => {
  it('strips the Markdown marks', () => {
    expect(reportPlainText('# Weekly\n\n_Generated 12/10/2026_\n\n### A\n\n**Status:** *On track*\n\n**Comments:** one  \ntwo\n'))
      .toBe('Weekly\n\nGenerated 12/10/2026\n\nA\n\nStatus: On track\n\nComments: one\ntwo\n')
  })
})
