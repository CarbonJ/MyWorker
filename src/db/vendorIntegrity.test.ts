/**
 * The SQLite engine that holds all data is vendored (src/vendor/wa-sqlite +
 * public/wa-sqlite-async.wasm), not installed from npm. Pinning its checksums
 * means any change to it, accidental or malicious, fails the build until
 * someone deliberately reviews it and updates the hash here.
 */

import { describe, it, expect } from 'vitest'
import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import path from 'path'

const PINNED: Record<string, string> = {
  'public/wa-sqlite-async.wasm': '7dfd3e73c0430063cc75cf47244f544d833b1e63a418060a67054ab26eecd945',
  'src/vendor/wa-sqlite/sqlite-api.js': '17dd13f30d40376de49b5682f074ddd317d0e8ada16ab9ca1c72ea3a5a99d139',
  'src/vendor/wa-sqlite/sqlite-constants.js': 'b9c7bac079cbf3a9e7da9e3e2adf56743fc1255f418193b287c5381d56ad8019',
  'src/vendor/wa-sqlite/VFS.js': '0a59381f231c933abdb9db223ad7d5c27d3757e7030dc44da4853e614f49e3d2',
  'src/vendor/wa-sqlite/wa-sqlite-async.mjs': 'a96873e0259304f5fa497bd1e7a735b4958d93205ac8f684f6bf15c1b8b1fee4',
  'src/vendor/wa-sqlite/examples/IDBBatchAtomicVFS.js': '7c6f2592afda657c292035b010d68cf41ce824a72abeca015e474c2c952986be',
  'src/vendor/wa-sqlite/examples/IDBContext.js': 'aa1bbf13d6c6d549c4cb5c8f3e61fc85b8aeb070999e2bdff960575e170aed0c',
  'src/vendor/wa-sqlite/examples/WebLocks.js': '6af6bbf3f72b051462f7b460d49604fad45855ae8364839134e8abb721c99463',
}

describe('vendored SQLite engine', () => {
  for (const [file, hash] of Object.entries(PINNED)) {
    it(`${file} is unchanged`, () => {
      const bytes = readFileSync(path.resolve(__dirname, '../..', file))
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(hash)
    })
  }
})
