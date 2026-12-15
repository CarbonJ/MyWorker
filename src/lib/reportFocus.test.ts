/** The Outcome / Business value / metrics block on the Weekly and Monthly reports. */

import { describe, it, expect } from 'vitest'
import { buildReportFocus, focusTextLines, projectsWithMetricChanges } from './reportFocus'
import type { Project, ProjectMetric } from '@/types'

const project = (id: number, outcome = '', businessValue = '') => ({ id, outcome, businessValue }) as Project
const metric = (projectId: number, value: number, date: string, label = 'Savings', unit = '$') =>
  ({ id: Math.random(), projectId, label, unit, value, date, note: '', workLogId: null }) as unknown as ProjectMetric

describe('report focus', () => {
  const focus = buildReportFocus(
    [project(1, 'Fewer vendor incidents', 'Lower losses'), project(2), project(3)],
    [metric(1, 1000, '2026-11-01'), metric(1, 500, '2026-12-03'), metric(3, 2, '2026-10-01', 'Hours', 'h'), metric(2, 9, '2027-01-01')],
    '2026-12-01', '2026-12-07',
  )

  it('totals each project\'s metrics up to the period end, with the change in the period', () => {
    expect(focus.get(1)!.metrics[0]).toMatchObject({ label: 'Savings', total: 1500, change: 500 })
    expect(focus.get(3)!.metrics[0]).toMatchObject({ total: 2, change: 0 })
    expect(focus.get(2)!.metrics).toEqual([]) // a later entry is not counted yet
  })

  it('lists only projects whose metrics moved in the period', () => {
    expect(projectsWithMetricChanges(focus)).toEqual([1])
  })

  it('writes plain lines, leaving out what is empty', () => {
    const lines = focusTextLines(focus.get(1))
    expect(lines.slice(0, 2)).toEqual(['Outcome: Fewer vendor incidents', 'Business value: Lower losses'])
    expect(lines[2]).toMatch(/^Metrics: .*1,?500/)
    expect(focusTextLines(focus.get(2))).toEqual([])
    expect(focusTextLines(undefined)).toEqual([])
  })
})
