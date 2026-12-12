// @vitest-environment happy-dom
/**
 * Search with #tags on the real SQLite engine: a tag matches exactly (tag
 * fields and inline #tags, any case), never a word that only looks like it;
 * and the templates chosen in Settings → Editor.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import Factory from '@/vendor/wa-sqlite/wa-sqlite-async.mjs'
import * as SQLite from '@/vendor/wa-sqlite/sqlite-api.js'
import { run, setDbForTests, type DbHandle } from './index'
import { runMigrations } from './migrations'
import { searchEnriched } from './search'
import { createNotebookPage, getTemplatePage, setTemplatePage } from './notebook'

const wasmBinary = readFileSync(path.resolve(__dirname, '../../public/wa-sqlite-async-2.0.10.wasm'))

async function database() {
  const sqlite = SQLite.Factory(await Factory({ wasmBinary }))
  const db = await sqlite.open_v2(':memory:')
  const handle = { sqlite, db, vfs: null, dirHandle: null } as unknown as DbHandle
  await runMigrations(handle)
  setDbForTests(handle)
}

async function seed() {
  await run(`INSERT INTO projects (id, work_item, tags) VALUES (1, 'Vendor review', '["audit"]'), (2, 'Audit tooling', '[]')`)
  await run(`INSERT INTO tasks (id, title, project_id, notes) VALUES (1, 'Send vendor letters', 1, 'Follow up #Audit #draft')`)
  await run(`INSERT INTO notebook_pages (id, title, body) VALUES (1, 'Audits', 'auditing notes about the vendor')`)
}

const found = (r: { sourceType: string; sourceId: number }[]) => r.map(x => `${x.sourceType}:${x.sourceId}`).sort()

describe('tag search', () => {
  it('#tag finds exact tags only, with words narrowing it', async () => {
    await database()
    await seed()
    expect(found(await searchEnriched('#audit'))).toEqual(['project:1', 'task:1'])
    expect(found(await searchEnriched('audit'))).toContain('notebook:1') // words still match loosely
    expect(found(await searchEnriched('#audit letters'))).toEqual(['task:1'])
    expect(found(await searchEnriched('#audit -#draft'))).toEqual(['project:1'])
    expect(found(await searchEnriched('#audit', ['task']))).toEqual(['task:1'])
    expect(found(await searchEnriched('#nothing'))).toEqual([])
  })

  it('results carry their tags, and a tag-only result highlights the tag', async () => {
    await database()
    await seed()
    const [task] = (await searchEnriched('#draft'))
    expect(task.tags.sort()).toEqual(['audit', 'draft'])
    expect(task.snippet).toContain('\x01#draft\x02')
  })
})

describe('templates', () => {
  it('one page per template; choosing none clears it', async () => {
    await database()
    const a = await createNotebookPage('Daily', '## Meetings')
    const b = await createNotebookPage('Other', 'x')
    await setTemplatePage('journal', a)
    await setTemplatePage('page', b)
    expect((await getTemplatePage('journal'))?.body).toBe('## Meetings')
    await setTemplatePage('journal', b) // b moves from 'page' to 'journal'
    expect((await getTemplatePage('journal'))?.id).toBe(b)
    expect(await getTemplatePage('page')).toBeNull()
    await setTemplatePage('journal', null)
    expect(await getTemplatePage('journal')).toBeNull()
  })
})
