---
name: integrity-review
description: Review MyWorker for defects that could damage or lose the user's information, break functionality, weaken long-term reliability, or let in supply-chain and security problems. Use before a release, after any dependency change, when touching the editor/markdown, database, migrations, backup/restore, folder save or bulk rewrites, or when the user asks for a quality, data-safety, supply-chain or security review.
---

# Integrity review

The user's priorities, in order: **(1) never lose or silently change their information, (2) the app keeps working, (3) it keeps working for years, (4) nothing untrusted gets into the code they run.** Judge every finding against those, not against style.

Pick the depth:
- **Release check** (before every release; ~5 min): sections 1, 2a, 3a, 5a.
- **Deep review** (when asked, after dependency upgrades, or after big features): every section.

Report findings ranked by harm to the user's data, each with the concrete scenario (input → what goes wrong), the file:line, and whether it is fixed, needs a decision, or is accepted risk. Say plainly what was verified by running something versus read in code. Don't fix anything outward-facing (publishing, pushing) without asking; small, clearly-correct defect fixes can be made and listed.

## 1. Automated gates (always)

Run and read the output; any failure blocks a release.

```bash
npx tsc -b
npx eslint . --quiet    # 0 errors (React Compiler-only rules are warnings; see eslint.config.js)
npx vitest run          # includes the guards listed below
npm run build && npx playwright test   # built app in real Chromium (build-and-package.sh runs both)
npm ls --all >/dev/null # node_modules matches package-lock.json
npm audit signatures    # registry signatures (needs network)
npm audit --omit=dev --audit-level=high
```

Guards that live in the test suite — keep them passing, never loosen them to make a change pass:
- `src/tiptap/markdownRoundTrip.test.ts` — real editor (happy-dom): every saved note is stable on re-save, keeps every word, and fragile patterns come back exact.
- `src/tiptap/pasteMarkdown.test.ts` — pasted plain text through the real paste handler: Markdown arrives formatted and saves stably, lines kept, app copies and HTML left to the HTML paste.
- `src/components/WikiLinkContent.test.ts` — read-only rendering: links, missing links, tags, code, images; no script, `javascript:` links or opener access.
- `src/db/backupCoverage.test.ts` — every table is backed up and restored.
- `src/db/backupValidation.test.ts` — bad, newer-format or newer-app files are refused before anything is touched.
- `src/db/restoreDrill.test.ts` — a saved file restores into an empty database (real engine, real restore code) and saves again identically; the fixture must set every column of every backed-up table; saved copies are read back and a damaged one is named.
- `e2e/app.spec.ts` (Playwright) — the built app in Chromium: first start, folder save, reload, search, offline, display name → manifest. Add a case when a change touches startup, storage, the service worker or the editor's save path, rather than reporting it "not browser-tested".
- `src/db/vendorIntegrity.test.ts` — SHA-256 pins for the vendored SQLite engine.
- `src/db/renames.test.ts`, `tagRewrites.test.ts`, `health.test.ts` — every bulk rewrite (entity renames → [[links]], stakeholders and Waiting on; tag rename/merge/delete; Data Health fixes): only the intended text changes, code is skipped, `updated_at` is kept, a failure part-way changes nothing.
- `src/db/lifecycle.test.ts` — Trash round trips for every type (a project with its tasks, log and metrics), expiry, Mark Complete / Reopen, task status lines, Dashboard timestamps, search after each step.
- `src/db/migrations.test.ts` — upgrading from the first schema with data keeps every row (foreign keys off while tables are rebuilt); `REQUIRED_COLUMNS` repairs a database missing a column.
- When adding a safeguard, prove its test by breaking the safeguard once and watching the test fail.
- `src/lib/*.test.ts` — pure logic (tags, wiki links, dates, metrics, review rules, snapshot retention, data guard).

`build-and-package.sh` runs the dependency checks and tests before building.

## 2. Information integrity

### 2a. The editor's save path (highest risk: silent, cumulative, every edit)
All text is saved via `editorMarkdown()` in `src/tiptap/markdownExtensions.ts` (tiptap-markdown → `MarkdownSerializerFix` → `unescapeMarkdown`).
- Any change to editor extensions, tiptap/tiptap-markdown/prosemirror versions, `markdownSerializerFix.ts` or `markdownEscapes.ts`: run the round-trip test, then add the new content type to its CORPUS/EXACT lists.
- Formatting the user can apply but markdown can't store (underline, colours, alignment) must be disabled, not silently dropped on save.
- Post-processing regexes on saved markdown must skip code blocks and inline code.
- Known, accepted reformatting (displays the same): `*` → `\*`, `~` → `\~`, `<`/`>` → `&lt;`/`&gt;`, `+`/`*` bullets → `-`, setext → `#` headings, tab → space, blank lines become ` ` placeholder lines, a checklist saved loose by an older version (blank line between items) is saved tight.
- For a new suspected corruption, reproduce it in the test first (add the failing case), then fix.

### 2b. Database and schema
- New column → migration + `REQUIRED_COLUMNS`; edit-type columns in the `updated_at` trigger; non-edit timestamps kept out.
- New table → `BACKUP_TABLES` (or `DERIVED_TABLES` with a reason), restore INSERT in `importExport.ts`, validation in `backupValidation.ts`, `GUARDED_TABLES` in `dataGuard.ts`, trash payload if it hangs off a project.
- Deletes of user records only through `moveToTrash()`; no raw `DELETE` on user tables outside restore/trash purge.
- Multi-statement writes inside `BEGIN … COMMIT` with `ROLLBACK` on error, then one `persistToUserFolder()`.
- SQL built only from constants; values always bound as parameters.

### 2c. Backup, restore and multi-device safety
- `snapshotUserData()` writes `version` (format) and `appVersion`; `validateBackupData(raw, __APP_VERSION__)` refuses newer formats and files from a newer app (an older app would drop fields it doesn't know and save the smaller copy back).
- Bump `EXPORT_FORMAT_VERSION` when the file layout changes incompatibly.
- Restore is one transaction; a failed restore leaves the folder file untouched (`resolveFolderConflict` keeps the conflict open).
- The losing copy in a conflict is always written to `myworker-conflict-*.json` before anything is overwritten.
- Folder writes use `createWritable()` (replaced only on `close()`); errors surface in `getFolderSaveStatus`.
- Mass-loss guard counts every user table, including Trash; deliberate bulk removals call `allowNextDataDrop()` first.

### 2d. Bulk rewrites
Tag rename/merge/delete (`src/db/tags.ts`, `replaceHashtag`), wiki-link rename/repoint/unlink (`src/lib/wikiLinks.ts`, `src/db/health.ts`), Data Health fixes:
- One transaction, then one folder save.
- Must skip code, URLs and link targets (tags use `SKIP_RE`; wiki-link rewrites go through `findWikiLinks`, which skips code).
- Test every rewrite with tricky inputs: the name inside another word, in code, at line start, with different case/hyphenation, already-escaped `\[\[...\]\]`.
- Today's/future Journal entries are never rewritten by Data Health.

## 3. Functionality

### 3a. Release check
- Every user-visible change has been exercised in the browser — by `e2e/` where it can be (or the user is told it hasn't).
- Lint has 0 errors (the build fails otherwise); don't add rules to the warning list in `eslint.config.js` to get a change through.
- Dates use the local helpers in `src/lib/utils.ts`, never `toISOString().slice(0, 10)`.

### 3b. Deep
- Startup path (`useDb.tsx`, `db/index.ts`): every step time-limited and logged; a failure shows the recovery screen rather than a blank app; nothing writes to the folder before the folder-sync check.
- Offline: the service worker precaches the whole app (check the build log's precache size against `maximumFileSizeToCacheInBytes` in `vite.config.ts`).
- Look for silent `catch {}` blocks around writes — failures to save must reach the user.

## 4. Long-term reliability
- Dependencies: runtime packages pinned or lockfile-bound; prefer exact versions (`.npmrc` `save-exact=true`). Note any package unmaintained >2 years and anything the app couldn't easily replace.
- Vendored SQLite (`src/vendor/wa-sqlite`, see its `VERSION.md`): `@journeyapps/wa-sqlite` (PowerSync's maintained fork; the official rhashimoto builds lack FTS5), pinned by checksum and exercised by `engine.test.ts`. Upgrade: pick a release ≥2 weeks old, verify `npm audit signatures` + provenance, copy the same files, version the wasm filename, update `ENGINE_WASM`, pins and `VERSION.md`, run the engine tests. If an upgrade changes the IndexedDB storage format, the data must be copied once: reuse the verified copy from tag `v3.34.2` (`engineMigration.ts`, `engine.test.ts`), new IndexedDB name, and never delete the old database until the copy is verified.
- The data file is plain JSON and the Markdown copy is plain markdown: keep both readable without the app (no app-only encodings beyond `asset://` and the ` ` blank-line placeholder).
- Browser storage: `navigator.storage.persist()` is requested; IndexedDB is the working copy, the folder file is the durable copy, daily snapshots are the history (`snapshotRetention.ts`).
- Tests stay pure and fast; new logic goes in `src/lib` with tests rather than inside components.

## 5. Supply chain and security

### 5a. Every release
- `npm ls`, `npm audit signatures`, `npm audit --omit=dev --audit-level=high` clean (build script does this).
- `package-lock.json` changes are reviewed: every `resolved` URL is `https://registry.npmjs.org/`; new packages and install scripts (`hasInstallScript`) are justified.
- `.npmrc` keeps `ignore-scripts=true`.

### 5b. Adding or upgrading a package
- Prefer no new dependency. If needed: established maintainer and repository on the npm page, published >2 weeks ago, exact version, check `npm view <pkg> maintainers repository time`.
- Watch for republished forks under a project's name (the old `wa-sqlite` npm package was an unofficial republish — removed in 3.33.0).
- Re-run the round-trip test after any tiptap/prosemirror/markdown-it change.

### 5c. Code security (local-only app; the threat is hostile content in notes, pasted text and imported files)
- Content Security Policy in `index.html` (production build drops `'unsafe-inline'` scripts): no external hosts, `connect-src 'self'`.
- No `dangerouslySetInnerHTML`, `eval`, `new Function`; any `innerHTML` only on content parsed by our own markdown parser or sanitized with DOMPurify (`noteExport.ts`).
- Read-only markdown via react-markdown with its default URL sanitizer (only `asset://` added); links open with `rel="noopener noreferrer"`.
- Tiptap editor: `html: false`; Link extension validates protocols.
- Imported backups: validated before use; `localPrefs` restricted to `myworker:` keys.
- No network calls (`fetch`, `WebSocket`, beacons) in app code.

## Useful one-offs
- Find XSS sinks: `grep -rn "dangerouslySetInnerHTML\|innerHTML\|insertAdjacentHTML\|eval(\|new Function" src --include='*.ts*' | grep -v src/vendor`
- Find network calls: `grep -rn "fetch(\|XMLHttpRequest\|WebSocket\|sendBeacon" src --include='*.ts*' | grep -v src/vendor`
- Package provenance: `node -e "const l=require('./package-lock.json');for(const[k,v]of Object.entries(l.packages))if(v.resolved&&!v.resolved.startsWith('https://registry.npmjs.org/'))console.log(k,v.resolved)"`
- Install scripts: `node -e "const l=require('./package-lock.json');console.log(Object.entries(l.packages).filter(([,v])=>v.hasInstallScript).map(([k])=>k))"`
- Note: the shell's `grep` here may be a wrapper that skips some files — use `/usr/bin/grep` when results look incomplete.
