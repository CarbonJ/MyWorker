import { describe, it, expect } from 'vitest'
import { formatYmd, loadAppDateFormat, loadReportDateFormat } from './dateFormat'

describe('formatYmd', () => {
  it('writes each format', () => {
    expect(formatYmd('2027-01-05', 'MM/DD/YY')).toBe('01/05/27')
    expect(formatYmd('2027-01-05', 'MM/DD/YYYY')).toBe('01/05/2027')
    expect(formatYmd('2027-01-05', 'DD/MM/YY')).toBe('05/01/27')
    expect(formatYmd('2027-01-05', 'DD/MM/YYYY')).toBe('05/01/2027')
    expect(formatYmd('2027-01-05 10:00:00', 'YYYY-MM-DD')).toBe('2027-01-05')
  })

  it('falls back to the defaults without storage', () => {
    expect(loadAppDateFormat()).toBe('MM/DD/YY')
    expect(loadReportDateFormat()).toBe('MM/DD/YYYY')
  })
})
