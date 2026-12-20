import { describe, it, expect } from 'vitest'
import { groupProjectsByArea, groupedOrder } from './projectGroups'

const areas = [
  { id: 20, label: 'Third Party', color: 'blue' },
  { id: 10, label: 'Cyber', color: 'red' },
  { id: 30, label: 'Empty area', color: '' },
]
const p = (name: string, productAreaId: number | null) => ({ name, productAreaId })

describe('Projects screen area sections', () => {
  const projects = [p('a', 10), p('b', null), p('c', 20), p('d', 10), p('e', 99), p('f', 20)]
  const groups = groupProjectsByArea(projects, areas)

  it('follows the Area list order, keeps the sort inside each section, and puts no area last', () => {
    expect(groups.map(g => [g.key, g.label, g.projects.map(x => x.name)])).toEqual([
      ['area-20', 'Third Party', ['c', 'f']],
      ['area-10', 'Cyber', ['a', 'd']],
      ['none', 'No area', ['b', 'e']],
    ])
  })

  it('leaves out empty areas and counts an area that no longer exists as no area', () => {
    expect(groups.some(g => g.label === 'Empty area')).toBe(false)
    expect(groups.find(g => g.key === 'none')?.projects.map(x => x.name)).toContain('e')
  })

  it('keeps every project exactly once, in section order', () => {
    expect(groupedOrder(groups).map(x => x.name)).toEqual(['c', 'f', 'a', 'd', 'b', 'e'])
    expect(groupProjectsByArea([], areas)).toEqual([])
  })
})
