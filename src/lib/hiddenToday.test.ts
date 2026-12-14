import { describe, it, expect } from 'vitest'
import { parseHiddenToday } from './hiddenToday'

describe('parseHiddenToday', () => {
  it('keeps the list for the day it was made', () => {
    expect([...parseHiddenToday('{"date":"2026-12-14","ids":[3,7]}', '2026-12-14')]).toEqual([3, 7])
  })
  it('brings everything back the next day', () => {
    expect(parseHiddenToday('{"date":"2026-12-13","ids":[3]}', '2026-12-14').size).toBe(0)
  })
  it('ignores a missing or damaged value', () => {
    expect(parseHiddenToday(null, '2026-12-14').size).toBe(0)
    expect(parseHiddenToday('not json', '2026-12-14').size).toBe(0)
    expect([...parseHiddenToday('{"date":"2026-12-14","ids":[1,"x",2.5]}', '2026-12-14')]).toEqual([1])
  })
})
