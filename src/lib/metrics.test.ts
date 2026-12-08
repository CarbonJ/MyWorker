import { describe, it, expect } from 'vitest'
import type { ProjectMetric } from '@/types'
import { formatMetricChange, formatMetricValue, metricLine, summarizeMetrics } from './metrics'

const metric = (over: Partial<ProjectMetric> = {}): ProjectMetric => ({
  id: 1, projectId: 1, label: 'Participants impacted', unit: '', value: 10, date: '2026-12-01', note: '',
  workLogId: null, createdAt: '2026-12-01 09:00:00', ...over,
})

describe('metrics', () => {
  it('formats values with their unit', () => {
    expect(formatMetricValue(1240, '')).toBe('1,240')
    expect(formatMetricValue(85000, '$')).toBe('$85,000')
    expect(formatMetricValue(-500, '$')).toBe('-$500')
    expect(formatMetricValue(12.5, '%')).toBe('12.5%')
    expect(formatMetricValue(6, 'hrs')).toBe('6 hrs')
    expect(formatMetricChange(25, '')).toBe('+25')
    expect(formatMetricChange(-3, 'hrs')).toBe('-3 hrs')
  })

  it('adds up entries with the same label, ignoring case and spacing', () => {
    const list = summarizeMetrics([
      metric({ value: 10 }),
      metric({ id: 2, label: 'participants  impacted ', value: 15, date: '2026-12-03' }),
      metric({ id: 3, label: 'Money saved', unit: '$', value: 5000 }),
    ])
    expect(list.map(s => [s.label, s.total, s.count])).toEqual([
      ['participants  impacted', 25, 2],
      ['Money saved', 5000, 1],
    ])
    expect(list[0].lastDate).toBe('2026-12-03')
  })

  it('shows the change within a period, and the total as it stood at its end', () => {
    const list = summarizeMetrics([
      metric({ value: 10, date: '2026-11-20' }),
      metric({ id: 2, value: 15, date: '2026-12-02' }),
      metric({ id: 3, value: 99, date: '2026-12-20' }),
    ], '2026-11-30', '2026-12-06')
    expect(list[0]).toMatchObject({ total: 25, change: 15 })
    expect(metricLine(list[0])).toBe('Participants impacted: 25 (+15)')
    expect(metricLine({ ...list[0], change: 0 })).toBe('Participants impacted: 25')
  })

  it('uses the newest entry\'s unit', () => {
    const [s] = summarizeMetrics([
      metric({ label: 'Saved', unit: 'hrs', date: '2026-12-01' }),
      metric({ id: 2, label: 'Saved', unit: 'days', date: '2026-12-05' }),
    ])
    expect(s.unit).toBe('days')
  })
})
