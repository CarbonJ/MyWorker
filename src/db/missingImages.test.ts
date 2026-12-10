// @vitest-environment happy-dom
/**
 * Data Health's missing-image check, on the real SQLite engine with a fake
 * storage folder: an asset:// image counts as present when its file is in the
 * current image folder or one the setting pointed at before.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import Factory from '@/vendor/wa-sqlite/wa-sqlite-async.mjs'
import * as SQLite from '@/vendor/wa-sqlite/sqlite-api.js'
import { exec, setDbForTests, type DbHandle } from './index'
import { runMigrations } from './migrations'
import { findMissingImages } from './health'
import { setAssetsFolderName } from './assets'

const wasmBinary = readFileSync(path.resolve(__dirname, '../../public/wa-sqlite-async-2.0.10.wasm'))

/** A storage folder holding these subfolders and file names. */
function fakeFolder(tree: Record<string, string[]>) {
  return {
    async getDirectoryHandle(name: string) {
      if (!tree[name]) throw new DOMException('Not found', 'NotFoundError')
      return { async *values() { for (const file of tree[name]) yield { kind: 'file', name: file } } }
    },
  } as unknown as FileSystemDirectoryHandle
}

async function database(folder: FileSystemDirectoryHandle | null) {
  const sqlite = SQLite.Factory(await Factory({ wasmBinary }))
  const db = await sqlite.open_v2(':memory:')
  const run = (sql: string, params: (number | string | null)[] = []) => exec(sqlite, db, sql, params)
  const handle = { sqlite, db, vfs: null, dirHandle: folder } as unknown as DbHandle
  await runMigrations(handle)
  setDbForTests(handle)
  await run(`INSERT INTO projects (id, work_item, work_desc) VALUES (1, 'Vendor risk', '![](asset://here.png) ![](asset://gone.png?w=40)')`)
  await run(`INSERT INTO notebook_pages (id, title, body) VALUES (1, 'Ideas', '![](asset://gone.png) ![](asset://moved.png?d=link)')`)
  await run(`INSERT INTO tasks (id, project_id, title, notes) VALUES (1, 1, 'Call', 'code: \`asset://\` is fine')`)
}

describe('findMissingImages', () => {
  beforeEach(() => localStorage.clear())

  it('lists images whose file is in no image folder, with where they are shown', async () => {
    await database(fakeFolder({ MyWorkerAssets: ['here.png'], OldImages: ['moved.png'] }))
    // moved.png is in the folder the setting used before
    setAssetsFolderName('OldImages')
    setAssetsFolderName('MyWorkerAssets')
    const missing = await findMissingImages()
    expect(missing?.map(m => m.filename)).toEqual(['gone.png'])
    expect(missing?.[0].refs.map(r => `${r.sourceType}:${r.title}`).sort()).toEqual(['note:Ideas', 'project:Vendor risk'])
  })

  it('reports everything missing when the image folder is gone', async () => {
    await database(fakeFolder({}))
    expect((await findMissingImages())?.map(m => m.filename)).toEqual(['gone.png', 'here.png', 'moved.png'])
  })

  it('can’t check without a storage folder', async () => {
    await database(null)
    expect(await findMissingImages()).toBeNull()
  })
})
