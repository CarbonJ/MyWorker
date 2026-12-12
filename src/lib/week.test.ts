import { describe, it, expect } from 'vitest'
import { loadWeekStartDay, startOfWeek, weekdayNames } from './week'

describe('week start', () => {
  it('finds the first day of the week from either start', () => {
    const wed = new Date(2026, 11, 9, 12)
    expect(startOfWeek(wed, 1).getDate()).toBe(7)
    expect(startOfWeek(wed, 0).getDate()).toBe(6)
    expect(startOfWeek(new Date(2026, 11, 13, 12), 1).getDate()).toBe(7) // Sunday, Monday start
  })

  it('orders day names and defaults to Monday', () => {
    expect(weekdayNames(0)[0]).toBe('Sun')
    expect(weekdayNames(1)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    expect(loadWeekStartDay()).toBe(1)
  })
})
