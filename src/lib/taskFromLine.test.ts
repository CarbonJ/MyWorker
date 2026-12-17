import { describe, it, expect } from 'vitest'
import { taskFromLine } from './taskFromLine'
import type { WikiEntity } from '@/types'

const entities: WikiEntity[] = [
  { type: 'project', id: 7, name: 'Vendor Review' },
  { type: 'project', id: 8, name: 'Audit Prep' },
  { type: 'project', id: 9, name: 'Old Project', archived: true },
  { type: 'contact', id: 3, name: 'Dana Lee' },
  { type: 'page', id: 12, name: 'Ideas' },
]
const make = (line: string, documentText = '') => taskFromLine(line, { entities, documentText, source: 'From [[Vendor meeting]]' })

describe('a checklist line as a task', () => {
  it('takes the words as the title, the named project, the date and the tags', () => {
    expect(make('Send DPA to [[Dana Lee]] for [[Vendor Review]] #legal #Risk-Log 📅 2026-12-20')).toEqual({
      title: 'Send DPA to Dana Lee for Vendor Review',
      projectId: 7,
      dueDate: '2026-12-20',
      tags: ['legal', 'Risk-Log'],
      notes: 'From [[Vendor meeting]]',
    })
  })

  it('a date without the calendar sign works; an impossible date is left in the title', () => {
    expect(make('Call bank by 2026-12-18.')).toMatchObject({ title: 'Call bank by.', dueDate: '2026-12-18' })
    expect(make('Ref 2026-02-30 numbers')).toMatchObject({ title: 'Ref 2026-02-30 numbers', dueDate: null })
  })

  it('with no project in the line, the one project the note links to; two or none leave it to the user', () => {
    expect(make('Chase supplier', 'Notes on [[Vendor Review]] and [[vendor review]]').projectId).toBe(7)
    expect(make('Chase supplier', '[[Vendor Review]] and [[Audit Prep]]').projectId).toBeNull()
    expect(make('Chase supplier', 'nothing linked').projectId).toBeNull()
    // The line wins over the note
    expect(make('Prep for [[Audit Prep]]', '[[Vendor Review]]').projectId).toBe(8)
  })

  it('never picks a completed project, a contact or a note as the project', () => {
    expect(make('Close out [[Old Project]] with [[Dana Lee]], see [[Ideas]]').projectId).toBeNull()
  })

  it('tags in code and links stay in the title; repeated tags are kept once', () => {
    expect(make('Fix `#hash` in [[Ideas]] #ops #OPS')).toMatchObject({ title: 'Fix `#hash` in Ideas', tags: ['ops'] })
  })

  it('a line that is only a tag keeps its text as the title', () => {
    expect(make('#followup').title).toBe('#followup')
  })
})
