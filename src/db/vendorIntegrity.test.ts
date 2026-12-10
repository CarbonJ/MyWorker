/**
 * The SQLite engine that holds all data is vendored (src/vendor/wa-sqlite +
 * public/wa-sqlite-async-<version>.wasm, see VERSION.md there), not installed
 * from npm. Pinning its checksums means any change to it, accidental or malicious, fails the build until
 * someone deliberately reviews it and updates the hash here.
 */

import { describe, it, expect } from 'vitest'
import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import path from 'path'

const PINNED: Record<string, string> = {
  'public/wa-sqlite-async-2.0.10.wasm': '3b14f2a6854e2577dbffbbaa99c6eecd22276b2a3afad2a1030af368bfd4f922',
  'src/vendor/wa-sqlite/FacadeVFS.js': '537a1f34dfda12571c4fa7a0b85346ca9ea16faa953d9ecb190a6dadd0a5acbf',
  'src/vendor/wa-sqlite/sqlite-api.js': 'a72115438f225c1631405050fff97b1a1847aad685ce492a870591793db1d1c1',
  'src/vendor/wa-sqlite/sqlite-constants.js': 'f7b570f0c39e4b54c99f2598b6ad42018d4d8bf791861ede20d295628ae49f8f',
  'src/vendor/wa-sqlite/VFS.js': '55e7455e2ec0000cc4ba7a8bf7882f414a40f2a0ba6eb4c4ac847f379f54d92f',
  'src/vendor/wa-sqlite/WebLocksMixin.js': '0ee2f39f43b3a8d70e94c0e5a2bac97f2c55416830183d4810caf28b2cec7375',
  'src/vendor/wa-sqlite/wa-sqlite-async.mjs': 'f87921159c22069e6e4979cbaa2c673c2d1f141961cf85743a7f138e8478ec93',
  'src/vendor/wa-sqlite/examples/IDBBatchAtomicVFS.js': '13d9f2ea1c30621affd27e407b760a7eb15ce465ded12d79c3f8bf190361e5ad',
}

describe('vendored SQLite engine', () => {
  for (const [file, hash] of Object.entries(PINNED)) {
    it(`${file} is unchanged`, () => {
      const bytes = readFileSync(path.resolve(__dirname, '../..', file))
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(hash)
    })
  }
})
