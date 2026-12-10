import { describe, it, expect } from 'vitest'
import { renderTemplate, applyReportFilter, reportDate } from './reportTemplate'
import briefTemplate from '@/templates/report-brief.md?raw'
import detailedTemplate from '@/templates/report-detailed.md?raw'
import { toLocalDateString } from './utils'
import type { Project, Task, WorkLogEntry, DropdownOption } from '@/types'

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeProject(over: Partial<Project> & { id: number; workItem: string }): Project {
  return {
    workDescription: '', ragStatus: 'Green', priorityId: null, latestStatus: '',
    productAreaId: null, statusId: null, stakeholders: [], tags: [], dueDate: null,
    isArchived: false, archivedAt: null, reviewedAt: null, statusUpdatedAt: null, snoozedUntil: null, outcome: 'Outcome', businessValue: 'Value', weeklyUpdate: false, weeklyUpdateAt: null, createdAt: '2026-01-01 00:00:00', updatedAt: '2026-01-01 00:00:00',
    ...over,
  }
}

function makeTask(over: Partial<Task> & { id: number; title: string; projectId: number | null }): Task {
  return {
    productAreaId: null, description: '', notes: '', status: 'open', priorityId: null,
    tags: [], startDate: null, dueDate: null, createdAt: 'x', updatedAt: 'x',
    completedAt: null, preArchiveStatus: null, isRecurring: false, waitingOn: '', followUpDate: null,
    ...over,
  }
}

const areas: DropdownOption[] = [
  { id: 10, type: 'product_area', label: 'Ops', sortOrder: 0, color: '', isDone: false, isHold: false },
  { id: 11, type: 'product_area', label: 'Tech', sortOrder: 1, color: '', isDone: false, isHold: false },
]
const priorities: DropdownOption[] = [
  { id: 20, type: 'priority', label: 'High', sortOrder: 0, color: '', isDone: false, isHold: false },
]

const TEMPLATE = `# Report {{date}}
{{INSTRUCTIONS: internal notes that must never appear in output}}

## {{Area}}

### {{workItem}}
- RAG: {{RAG_EMOJI}} {{ragStatus}} / Priority: {{Priority}}
- Latest: {{latestLogNote}}
- Task: {{taskTitle}} ({{taskStatus}})

## Summary
- Total: {{totalProjects}} ({{redCount}} red)
- {{area}}: {{projectCount}} projects
- {{workItem}}: {{overdueTaskCount}} overdue tasks
`

function render(projects: Project[], tasks: Task[] = [], workLog: WorkLogEntry[] = []) {
  return renderTemplate(TEMPLATE, projects, {
    priorities, productAreas: areas, projectStatuses: [],
    allTasks: tasks, allWorkLog: workLog,
  })
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('renderTemplate', () => {
  it('groups projects by area in dropdown sort order, unassigned last', () => {
    const out = render([
      makeProject({ id: 1, workItem: 'NoArea' }),
      makeProject({ id: 2, workItem: 'TechProj', productAreaId: 11 }),
      makeProject({ id: 3, workItem: 'OpsProj', productAreaId: 10 }),
    ])
    const ops = out.indexOf('## Ops')
    const tech = out.indexOf('## Tech')
    const noArea = out.indexOf('## No Area')
    expect(ops).toBeGreaterThan(-1)
    expect(tech).toBeGreaterThan(ops)
    expect(noArea).toBeGreaterThan(tech)
    expect(out).toContain('### OpsProj')
  })

  it('replaces project tokens and strips INSTRUCTIONS blocks', () => {
    const out = render([
      makeProject({ id: 1, workItem: 'Alpha', ragStatus: 'Red', priorityId: 20, productAreaId: 10 }),
    ])
    expect(out).toContain('🔴 Red / Priority: High')
    expect(out).not.toContain('INSTRUCTIONS')
    expect(out).toContain(reportDate())
  })

  it('expands the task line once per active task and shows the latest log note', () => {
    const project = makeProject({ id: 1, workItem: 'Alpha', productAreaId: 10 })
    const out = render(
      [project],
      [
        makeTask({ id: 1, title: 'Open task', projectId: 1, status: 'open' }),
        makeTask({ id: 2, title: 'Doing task', projectId: 1, status: 'in_progress' }),
        makeTask({ id: 3, title: 'Done task', projectId: 1, status: 'done' }),
      ],
      [{ id: 1, projectId: 1, note: 'latest note', createdAt: '2026-06-30 10:00:00', isSystem: false }],
    )
    expect(out).toContain('Task: Open task (open)')
    expect(out).toContain('Task: Doing task (in progress)')
    expect(out).not.toContain('Done task')
    expect(out).toContain('Latest: latest note')
  })

  it('computes summary counts, including overdue tasks and red+overdue projects', () => {
    const yesterday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return toLocalDateString(d) })()
    const out = render(
      [
        makeProject({ id: 1, workItem: 'RedLate', ragStatus: 'Red', productAreaId: 10 }),
        makeProject({ id: 2, workItem: 'FineProj', productAreaId: 10 }),
      ],
      [makeTask({ id: 1, title: 'Late', projectId: 1, status: 'open', dueDate: yesterday })],
    )
    expect(out).toContain('Total: 2 (1 red)')
    expect(out).toContain('Ops: 2 projects')
    expect(out).toContain('RedLate: 1 overdue tasks')
  })

  it('leaves unknown tokens untouched for template debugging', () => {
    const out = renderTemplate('## {{Area}}\n### {{workItem}}\n{{noSuchToken}}\n',
      [makeProject({ id: 1, workItem: 'A' })],
      { priorities, productAreas: areas, projectStatuses: [], allTasks: [], allWorkLog: [] })
    expect(out).toContain('{{noSuchToken}}')
  })

  it('counts only the exported projects\' tasks in the summary', () => {
    const yesterday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return toLocalDateString(d) })()
    const out = render(
      [makeProject({ id: 1, workItem: 'Shown', ragStatus: 'Red', productAreaId: 10 })],
      [makeTask({ id: 1, title: 'Late elsewhere', projectId: 2, status: 'open', dueDate: yesterday })],
    )
    expect(out).toContain('(none)')
    expect(out).not.toContain('overdue tasks\n')
  })

  it('puts the summary first when the template does', () => {
    const out = renderTemplate('# R\n\n## Summary\nTotal {{totalProjects}}\n\n## {{Area}}\n### {{workItem}}\n',
      [makeProject({ id: 1, workItem: 'A', productAreaId: 10 })],
      { priorities, productAreas: areas, projectStatuses: [], allTasks: [], allWorkLog: [] })
    expect(out.indexOf('Total 1')).toBeGreaterThan(-1)
    expect(out.indexOf('Total 1')).toBeLessThan(out.indexOf('### A'))
  })
})

describe('reportDate', () => {
  it('is always MM/DD/YYYY', () => {
    expect(reportDate(new Date(2027, 0, 5))).toBe('01/05/2027')
    expect(reportDate(new Date(2026, 11, 31))).toBe('12/31/2026')
  })
})

describe('applyReportFilter', () => {
  const ps = [
    makeProject({ id: 1, workItem: 'R1', ragStatus: 'Red', statusId: 30, priorityId: 20 }),
    makeProject({ id: 2, workItem: 'A1', ragStatus: 'Amber', statusId: 31, priorityId: 21 }),
    makeProject({ id: 3, workItem: 'G0', ragStatus: 'Green', statusId: null }),
  ]
  type Excluded = Partial<Parameters<typeof applyReportFilter>[1]>
  const names = (f: Excluded) => applyReportFilter(ps, {
    excludedRag: new Set(), excludedStatus: new Set(), excludedPriority: new Set(), ...f,
  }).map(p => p.workItem)

  it('keeps everything with nothing excluded', () => {
    expect(names({})).toEqual(['R1', 'A1', 'G0'])
  })
  it('combines RAG, status and priority (including none set)', () => {
    expect(names({ excludedRag: new Set(['Green']) })).toEqual(['R1', 'A1'])
    expect(names({ excludedStatus: new Set([null]) })).toEqual(['R1', 'A1'])
    expect(names({ excludedPriority: new Set([21, null]) })).toEqual(['R1'])
    expect(names({ excludedRag: new Set(['Red']), excludedPriority: new Set([null]) })).toEqual(['A1'])
    expect(names({ excludedRag: new Set(['Red']), excludedStatus: new Set([31]) })).toEqual(['G0'])
  })
})

describe('report templates', () => {
  const opts = { priorities, productAreas: areas, projectStatuses: [], allTasks: [], allWorkLog: [] }

  it('brief: one block per project in the agreed layout', () => {
    const out = renderTemplate(briefTemplate, [
      makeProject({ id: 1, workItem: 'Vendor Risk', productAreaId: 10, outcome: 'Fewer surprises', businessValue: 'Saves audit time', latestStatus: 'On track' }),
      makeProject({ id: 2, workItem: 'Policy Refresh', productAreaId: 10, latestStatus: '' }),
    ], opts)
    expect(out).toBe([
      '# Status Report: Brief',
      `_Generated ${reportDate()}_`,
      '',
      '## Ops',
      '',
      '### Vendor Risk',
      '',
      '**Desired Outcome:** Fewer surprises  | **Value**: Saves audit time',
      '',
      '**Status** : *On track*',
      '',
      '***Comments** :*',
      '',
      '### Policy Refresh',
      '',
      '**Desired Outcome:** Outcome  | **Value**: Value',
      '',
      '**Status** : *—*',
      '',
      '***Comments** :*',
    ].join('\n'))
  })

  it('detailed: summary first, then outcome, value, status and RAG per project', () => {
    const out = renderTemplate(detailedTemplate, [
      makeProject({ id: 1, workItem: 'Vendor Risk', ragStatus: 'Amber', productAreaId: 10, latestStatus: 'Slipping' }),
    ], opts)
    expect(out.indexOf('## Summary')).toBeLessThan(out.indexOf('## Ops'))
    expect(out).toContain('### 🟡 Vendor Risk')
    expect(out).toContain('**RAG:** Amber')
    expect(out).toContain('**Desired Outcome:** Outcome')
    expect(out).toContain('**Latest Status:** *Slipping*')
    expect(out).toContain('**Last activity:** nothing logged')
    expect(out).not.toMatch(/\{\{/)
  })
})
