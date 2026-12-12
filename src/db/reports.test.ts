// @vitest-environment happy-dom
/**
 * Reports on the real SQLite engine: a finished report no longer changes,
 * deleting one goes through the Trash and can be undone, and search finds it.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import Factory from '@/vendor/wa-sqlite/wa-sqlite-async.mjs'
import * as SQLite from '@/vendor/wa-sqlite/sqlite-api.js'
import { setDbForTests, type DbHandle } from './index'
import { runMigrations } from './migrations'
import {
  createDraftReport, createReportPreset, deleteReport, expireOldDrafts, finalizeReport, getReport, getReportPresets, getReports, reorderReportPresets, updateDraftReport,
} from './reports'
import { getTrashItems, restoreFromTrash } from './trash'
import { searchAll } from './search'
import { run } from './index'

const wasmBinary = readFileSync(path.resolve(__dirname, '../../public/wa-sqlite-async-2.0.10.wasm'))

async function database() {
  const sqlite = SQLite.Factory(await Factory({ wasmBinary }))
  const db = await sqlite.open_v2(':memory:')
  const handle = { sqlite, db, vfs: null, dirHandle: null } as unknown as DbHandle
  await runMigrations(handle)
  setDbForTests(handle)
}

describe('reports', () => {
  it('a draft takes edits; once finished it is kept as sent', async () => {
    await database()
    await createReportPreset('Weekly to management', '["status","comments"]', '{"excludedRag":["Green"]}', 'Hi team', 'Thanks')
    const [preset] = await getReportPresets()
    const id = await createDraftReport(preset, '2026-12-10', { 1: 'From the weekly update' })

    await updateDraftReport(id, { title: 'Week 50', comments: { 1: 'Edited' } })
    let r = (await getReport(id))!
    expect(r).toMatchObject({ title: 'Week 50', reportDate: '2026-12-10', presetId: preset.id, finalizedAt: null, fields: '["status","comments"]' })
    expect(JSON.parse(r.comments)).toEqual({ 1: 'Edited' })
    expect(r).toMatchObject({ intro: 'Hi team', outro: 'Thanks' })
    await updateDraftReport(id, { intro: 'Hello all' })
    expect((await getReport(id))!.intro).toBe('Hello all')
    expect((await getReportPresets())[0].intro).toBe('Hi team')

    await finalizeReport(id, '# Week 50\n\nVendor quarterly sign-off')
    await updateDraftReport(id, { title: 'Changed later', comments: {} })
    await finalizeReport(id, 'a different body')
    r = (await getReport(id))!
    expect(r.title).toBe('Week 50')
    expect(r.body).toBe('# Week 50\n\nVendor quarterly sign-off')
    expect(r.finalizedAt).not.toBeNull()

    expect((await searchAll('quarterly')).map(s => [s.sourceType, s.sourceId])).toEqual([['report', id]])
  })

  it('deleting a report moves it to the Trash, and it restores', async () => {
    await database()
    await createReportPreset('Weekly', '[]', '{}', '', '')
    const [preset] = await getReportPresets()
    const id = await createDraftReport(preset, '2026-12-10', {})
    await deleteReport(id)
    expect(await getReports()).toEqual([])
    const [item] = await getTrashItems()
    expect(item).toMatchObject({ itemType: 'report', itemId: id, title: 'Weekly (2026-12-10)' })
    await restoreFromTrash(item.id)
    expect((await getReports()).map(r => r.id)).toEqual([id])
  })

  it('presets keep the order set in Settings', async () => {
    await database()
    await createReportPreset('A', '[]', '{}', '', '')
    await createReportPreset('B', '[]', '{}', '', '')
    await createReportPreset('C', '[]', '{}', '', '')
    const ids = (await getReportPresets()).map(p => p.id)
    await reorderReportPresets([ids[2], ids[0], ids[1]])
    expect((await getReportPresets()).map(p => p.name)).toEqual(['C', 'A', 'B'])
  })
  it('old drafts go to the Trash when asked; finished reports and recent drafts stay', async () => {
    await database()
    await createReportPreset('Weekly', '[]', '{}', '', '')
    const [preset] = await getReportPresets()
    const old = await createDraftReport(preset, '2026-11-01', {})
    const recent = await createDraftReport(preset, '2026-12-08', {})
    const done = await createDraftReport(preset, '2026-11-01', {})
    await finalizeReport(done, 'sent')
    await run(`UPDATE reports SET updated_at = '2026-11-01 12:00:00' WHERE id IN (?, ?)`, [old, done])

    expect(await expireOldDrafts('2026-12-10', 0)).toBe(0)
    expect(await expireOldDrafts('2026-12-10', 14)).toBe(1)
    expect((await getReports()).map(r => r.id).sort()).toEqual([recent, done].sort())

    // Restored, it starts over rather than going straight back
    const [item] = await getTrashItems()
    await restoreFromTrash(item.id)
    expect(await expireOldDrafts('2026-12-10', 14)).toBe(0)
  })
})
