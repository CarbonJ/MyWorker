# Vendored SQLite engine

`@journeyapps/wa-sqlite` **2.0.10** (PowerSync's maintained fork of
rhashimoto/wa-sqlite), SQLite **3.53.0** with FTS5.

- npm: https://www.npmjs.com/package/@journeyapps/wa-sqlite/v/2.0.10 (published 2026-10-27)
- Provenance: built by https://github.com/powersync-ja/wa-sqlite/blob/master/.github/workflows/release.yml
  from commit `ffd8699446c53d9b7791c5a93a7bb25ad3384e74`; registry signature and
  SLSA attestation verified with `npm audit signatures` on 2026-12-10.
- Why the fork: the official rhashimoto/wa-sqlite builds leave out FTS5, which Search needs.

Files copied unchanged from the package:
`dist/wa-sqlite-async.mjs`, `dist/wa-sqlite-async.wasm` (served as
`public/wa-sqlite-async-2.0.10.wasm` — versioned so the service worker can
never pair a cached binary with different glue code), `src/sqlite-api.js`,
`src/sqlite-constants.js`, `src/VFS.js`, `src/FacadeVFS.js`,
`src/WebLocksMixin.js`, `src/examples/IDBBatchAtomicVFS.js`, `LICENSE`.

Checksums are pinned in `src/db/vendorIntegrity.test.ts`. To upgrade: download
a release at least two weeks old, verify it the same way, copy the same files,
rename the wasm to the new version, update `ENGINE_WASM` in `src/db/index.ts`,
the checksums and this file, and run the engine tests.

`src/vendor/wa-sqlite-legacy/` + `public/wa-sqlite-legacy-async.wasm` are the
previous engine (sqwab FTS5 build of SQLite 3.44.0), kept only to copy an
existing database into the new engine once (`src/db/engineMigration.ts`).
