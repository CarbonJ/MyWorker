/** Where links and "mentioned in" entries open: one route per kind of record. */

import { describe, it, expect } from 'vitest'
import { entityRoute } from './wikiRoutes'
import { recordRoute } from './refRoutes'

describe('entityRoute ([[links]])', () => {
  it('opens each kind of entity on its screen', () => {
    expect(entityRoute({ type: 'page', id: 3, name: 'Plan' })).toBe('/notebook?page=3')
    expect(entityRoute({ type: 'project', id: 4, name: 'P' })).toBe('/projects/4')
    expect(entityRoute({ type: 'contact', id: 5, name: 'Dana Lee & Co' })).toBe('/contacts?q=Dana%20Lee%20%26%20Co')
    expect(entityRoute({ type: 'area', id: 6, name: 'Third Party' })).toBe('/?area=6')
  })
})

describe('recordRoute (Tags screen, mentions)', () => {
  const ref = (sourceType: string, extra: object = {}) => ({ sourceType, id: 7, projectId: 2, title: 'T', ...extra }) as Parameters<typeof recordRoute>[0]
  it('opens each kind of record where it is shown', () => {
    expect(recordRoute(ref('project'))).toBe('/projects/7')
    expect(recordRoute(ref('worklog'))).toBe('/projects/2')
    expect(recordRoute(ref('task'))).toBe('/projects/2')
    expect(recordRoute(ref('task', { projectId: null, title: 'Call #1?' }))).toBe('/search?q=Call%20%231%3F')
    expect(recordRoute(ref('note'))).toBe('/notebook?page=7')
    expect(recordRoute(ref('journal', { title: '2026-12-14' }))).toBe('/journal?date=2026-12-14')
    expect(recordRoute(ref('contact', { title: 'Dana Lee' }))).toBe('/contacts?q=Dana%20Lee')
  })
})
