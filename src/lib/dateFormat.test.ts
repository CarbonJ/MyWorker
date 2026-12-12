import { describe, it, expect } from 'vitest'
import { formatDateTime, formatTime, formatYmd, loadAppDateFormat, loadReportDateFormat, loadTimeFormat } from './dateFormat'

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

describe('formatTime', () => {
  it('writes 12- and 24-hour times', () => {
    expect(formatTime(new Date(2026, 0, 5, 0, 7), '12h')).toBe('12:07 AM')
    expect(formatTime(new Date(2026, 0, 5, 15, 5), '12h')).toBe('3:05 PM')
    expect(formatTime(new Date(2026, 0, 5, 9, 5), '24h')).toBe('09:05')
    expect(formatDateTime(new Date(2026, 0, 5, 15, 5), 'YYYY-MM-DD', '24h')).toBe('2026-01-05 15:05')
  })

  it('defaults to 12-hour without storage', () => {
    expect(loadTimeFormat()).toBe('12h')
  })
})
