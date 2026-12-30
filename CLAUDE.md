# MyWorker — Claude Context

## Generic note
- npm run dev

## Project Overview

**MyWorker** is a Progressive Web App (PWA) for project and task management, built for a Risk Manager's personal workflow.

**Version:** Maintain in package.json

### Problem it solves
Risk managers need to track projects, log task history, and quickly surface the latest status and notes for in-person reporting. Existing tools like Microsoft SharePoint Lists and JIRA each solve part of the problem — MyWorker aims to combine the best of both.

### Target user
Single user (the project owner). No multi-user or auth requirements.

### Platform
Desktop-first. Mobile support is a nice-to-have.

---

## Deployment & Storage Context

- **Local-only**: Runs entirely in the browser with no server backend.
- **Working copy**: wa-sqlite database stored in the browser's IndexedDB (one copy per browser).
- **Folder file**: After every change the full data set is written as `myworker-data.json` to a user-chosen OneDrive folder via the File System Access API (Chrome/Edge only). OneDrive syncs it across devices and provides version history.
- **Folder-sync guard** (`src/db/index.ts`): the folder file is never overwritten blindly. At startup, and before each write, the app checks the file is the one this browser last wrote; otherwise the user chooses which copy to keep and the other is saved as `myworker-conflict-*.json`.
- **Images**: pasted images are separate files in a `MyWorkerAssets` subfolder, referenced inline as `asset://…`. They are not in the JSON file and are never deleted automatically (Settings → Storage & Backups → Find unused images).
- **Daily snapshots**: the first folder save each day also writes `MyWorkerSnapshots/myworker-YYYY-MM-DD.json`; every copy from the last 30 days is kept plus the first of each month for 12 months (`src/lib/snapshotRetention.ts`). Settings → Storage & Backups → "Check that they read back" reads the data file and every snapshot as Import would (`checkSavedCopies`, `src/lib/backupCheck.ts`) and names any damaged copy.
- **Markdown copy**: after the first folder save in each hour (local hour; `period` in the manifest), everything is also written as readable `.md` files (Obsidian-style front matter and Tasks syntax) in `MyWorkerMarkdown/` (`src/lib/markdownMirror.ts` builds it, pure and tested; `src/db/markdownMirror.ts` writes only changed files, tracked in `.myworker-mirror.json`, and removes only files it wrote). It runs via `onAfterFolderSave()` and never blocks the save queue. Settings → Storage & Backups shows it and has "Update now". It also writes `Overview.md` (active projects table, open tasks by due date, waiting on, last 14 days of work log) and a `README.md` that explains the layout and fields for an AI assistant such as Copilot; the README must not name the app or Obsidian (tested). It is the base for any future Obsidian/Logseq export.
- **Mass-loss guard**: before each folder save, record counts (Trash included) are compared with the last save (`src/lib/dataGuard.ts`); a large drop pauses saving and `DataDropDialog` asks. Deliberate bulk removals (restore, emptying/expiring Trash) call `allowNextDataDrop()` first.
- **Startup**: every step in `src/hooks/useDb.tsx` and every folder-file call in `src/db/index.ts` is time-limited (`src/lib/withTimeout.ts`) and logged as `[MyWorker] …`; a stuck step shows a recovery screen. The browser's IndexedDB holds the working database, so never tell the user to clear site data casually.
- **Trash**: deletes of projects, tasks, work log entries, metrics, notebook pages, contacts and reports go through `moveToTrash()` (`src/db/trash.ts`) and can be restored for 30 days; expired items are purged at startup.
- **Offline**: Must work fully offline at all times.
- **Backups**: every table must be registered in `src/db/backupSchema.ts` and restored in `src/db/importExport.ts` (enforced by `backupCoverage.test.ts`). Files carry `version` (format, 3 since 3.33.0) and `appVersion`; a file from a newer format or newer app is refused, so an older copy of the app can never drop fields it doesn't know and save the smaller copy back.
- **Supply chain**: the SQLite engine is vendored (`src/vendor/wa-sqlite`, `@journeyapps/wa-sqlite` 2.0.10 = SQLite 3.53.0 + FTS5, provenance in `VERSION.md` there; wasm served as `public/wa-sqlite-async-<version>.wasm` so a cached binary never meets different glue code) and pinned by checksum (`vendorIntegrity.test.ts`; `engine.test.ts` runs it). The working copy lives in IndexedDB `myworker-sqlite-2`. 3.34.x copied the previous engine's database (IndexedDB `myworker-sqlite`) across and deleted it; that engine was removed in 3.35.0, which only warns if an old copy is still present and never deletes it (opening 3.34.2 once would copy it). The copy code is at tag `v3.34.2` for any future engine change that needs one; `.npmrc` sets `save-exact` and `ignore-scripts`; `build-and-package.sh` checks the lockfile, registry signatures and runtime advisories before testing and building.
- **Tests**: `npx vitest run` covers pure logic and the database layer on the real SQLite engine — including `restoreDrill.test.ts` (a saved file restores into an empty database and saves again identically; its fixture must set every column of every backed-up table, so a new column fails until the restore code handles it). Database behaviour has its own real-engine tests: `renames.test.ts` (project/contact/page/area renames rewrite [[links]] everywhere, skip code, keep `updated_at`, refuse ambiguous renames, never touch finished reports), `tagRewrites.test.ts` (tag rename/merge/delete; all-or-nothing on failure), `health.test.ts` (Data Health checks and fixes; today's Journal untouched), `lifecycle.test.ts` (Trash round trips, Mark Complete/Reopen, status lines, Dashboard timestamps, search follows every step) and `migrations.test.ts` (upgrade from the first schema keeps all data; missing columns repaired). They were checked by breaking each safeguard on purpose; a new rewrite or delete path gets a test in one of them. `e2e/` (Playwright 1.65.1, dev-only, drives the local `/Applications/Chromium.app` — no browser download; `MYWORKER_E2E_BROWSER` overrides) tests the built app in a real browser: first start, folder save (the browser's private file system stands in for the OneDrive folder), reload, search, offline start and the display name in the manifest. `build-and-package.sh` runs both.
- **Reviews**: the `integrity-review` skill (`.claude/skills/integrity-review/SKILL.md`) is the checklist for data safety, functionality, long-term reliability, supply chain and security — run its release check before every release.

---

## Tech Stack

| Area | Decision | Notes |
|------|----------|-------|
| JS Framework | React | |
| Design System | shadcn/ui + Tailwind | |
| Bundler | Vite | Use vite-plugin-pwa for PWA support |
| Storage | wa-sqlite + FTS5 | Working copy in IndexedDB; JSON copy written to a user-chosen folder via File System Access API; FTS5 for partial/multi-word search |
| Hosting | Local | Built with `build-and-package.sh`; no cloud host |
| Backend | None | Local-only, no server |
| Auth | None | Single user, no login required |

---

## Core Features

### Data Model

**Project**
- Work Item (name), Work Description (markdown)
- RAG status (Red / Amber / Green)
- Priority, Area, Status (dropdowns — user-managed value lists)
- Status Comment (short text for at-a-glance reporting; `latest_status`)
- Stakeholders (multi-entry; names are shared with Contacts)
- Tags
- Due date (optional) — overdue banner shown in Project Detail if past due
- Archived flag (Mark Complete archives the project and closes its open tasks)
- Snoozed until (`snoozed_until`, Dashboard snooze; also not an edit)
- Reviewed at (`reviewed_at`, set by the Dashboard's Weekly Review, by a status update and by a user-written work log entry; not an edit, so it doesn't change `updated_at`)
- Status updated at (`status_updated_at`, set by `updateProject` when the status comment, RAG or project status changes; maintenance rewrites such as tag renames don't set it)
- Project focus: Outcome (`outcome`) and Business Value (`business_value`), one statement each. Every project is expected to have both: saving never blocks, but a missing one shows as an amber prompt in the Project Detail header, a "No outcome / business value" reason on the Dashboard (`missingFocus` in `src/lib/projectReview.ts`) and a Data Health check. Reports, the export and the Markdown copy lead with them.
- Weekly update (`weekly_update` flag; `weekly_update_at`, not an edit) — Project Detail → Weekly update drafts four answers (problem ← Outcome, why ← Business Value, what changed ← work log / completed tasks / metrics / status since the last update, what's next ← open tasks; `src/lib/weeklyUpdate.ts`) and saves them as a work log entry (`saveWeeklyUpdate`). Flagged projects are a "Weekly update due" Dashboard reason until one is saved in the current week (Monday–Sunday, or Sunday–Saturday with that setting).

**Project Metric** (`project_metrics`, belongs to a Project) — a dated number with a label, unit (`$` shown before the number, anything else after) and note, optionally from a work log entry (`work_log_id`, no FK). Entries with the same label add up (`summarizeMetrics` in `src/lib/metrics.ts`); the header's metrics strip shows totals and this week's change. Recorded from the strip's "+ Metric" or a work log entry's metric icon.

**Work Log Entry** (always belongs to a Project)
- Timestamped markdown note; editable and deletable (created_at preserved)
- `is_system` marks app-written lines for task status changes (▶ Started / ✓ Completed / ↩ Reopened), written only by `logTaskStatusChange()` in `src/db/tasks.ts`

**Task** (belongs to a Project, or to an Area / the Inbox when it has no project)
- Title, description, notes (markdown)
- Status (open / in progress / done), Priority, Tags
- Start date, Due date (optional)
- Recurring flag — completing a recurring task prompts for the next due date
- Waiting on (`waiting_on`, a contact name; '' = not waiting) and follow-up date (`follow_up_date`) — shown as a ⏳ chip on task rows, on the Calendar on the follow-up day (drag moves it), in the Dashboard's "Waiting on others" list, on the contact's page, as a "follow-ups due" attention reason, and in the Projects Due/Overdue and upcoming filters (`src/lib/waiting.ts`). A follow-up never changes the task's due date.

**Notebook Page** — free-form markdown notes with a title and star flag. A page can be the **template** (`template_for`: 'journal' or 'page', one page per role, chosen in Settings → Editor; `getTemplatePage`/`setTemplatePage` in `src/db/notebook.ts`): an empty Journal day from today on shows the Journal template and a new page starts with the page template; neither is saved until the user types

**Journal Entry** — one markdown entry per calendar day, edited on the Journal screen

**Contact** — name, role, group, notes, who's-who, tags

**Report Preset** / **Report** — see Reports below (`report_presets`, `reports`)

**Dropdown Option** — user-managed lists: `priority`, `product_area`, `project_status` (label, colour, sort order)

Unused legacy columns (no UI, do not build on them): `tasks.owner`, `projects.linked_jiras`.

### Links and Tags

- **Wiki links**: `[[Name]]` in any markdown field (outside code blocks and inline code) links to a project, contact, area or notebook page (matched by name). `notebook_links` indexes links from notebook pages; `getMentions()` (`src/db/links.ts`) finds links in all other text. Projects, contacts and notebook pages show what links to them. Renaming an entity rewrites links to it.
- **Tags**: one case-insensitive vocabulary from two sources — the tag fields on projects/tasks/contacts, and inline `#tags` in any markdown text (`src/lib/tags.ts`, `src/db/tags.ts`). There is no tag table; usage is found by scanning, and rename/merge/delete rewrites fields and text in one transaction. Tags are stored with hyphens for spaces (`normalizeTagName`, applied by `stringifyTags` and rename) and shown with spaces (`tagLabel`); a space and a hyphen are the same tag (`tagKey`). Always display tag names through `tagLabel`.
- **Copy/paste**: paste normally reads the clipboard's plain text as Markdown (`src/tiptap/pasteMarkdown.ts`, `MarkdownTextPaste`: the parsed HTML goes through ProseMirror's own paste fitting via `view.pasteHTML`, single line breaks are kept as line breaks, and the insert isn't marked as a paste so a bare URL stays as written; a "blank" line holding only invisible characters (non-breaking or zero-width space, common in text from Outlook, Teams, Copilot or the web) between list items is made truly blank first, outside code blocks (`cleanPastedText`); `pasteMarkdown.test.ts`), but text copied from the app's own editors (`data-pm-slice`) or rendered views (`WikiLinkContent`'s copy handler) is pasted from its HTML so formatting, `[[links]]`, `#tags` and images survive (`src/lib/richCopy.ts`).
- The shared editor is `src/components/MarkdownField.tsx` (TipTap); read-only rendering is `WikiLinkContent.tsx`. In the editor a click (plain or ⌘/Ctrl) on a web link opens it in a new browser tab — an installed app window hands it to the browser — like a [[link]]; only http(s)/mailto open (`externalHref`, `src/lib/externalLink.ts`); right-click still copies, Alt-click places the caret, ⌘/Ctrl+Shift+K edits it. The extensions that decide how text becomes markdown, and the save step (`editorMarkdown`), are in `src/tiptap/markdownExtensions.ts` so `markdownRoundTrip.test.ts` tests the exact setup; post-save escape cleanup is `unescapeMarkdown` (`src/lib/markdownEscapes.ts`, skips code). Markdown is saved through `MarkdownSerializerFix` (`src/tiptap/markdownSerializerFix.ts`, priority 50 so it runs after `Markdown` creates its serializer). It bypasses a tiptap-markdown 0.9 bug that dropped the opening `**`/`*` of formatted text at the start of a list item, task, quote or heading, and keeps blank lines: an empty paragraph is saved as a non-breaking-space line and a trailing line break as `\` + newline + non-breaking space; both are turned back into empty lines on load. Checklists are saved tight, with no blank lines between items (before 4.7.4 each item had one; an older note tightens on its next save). A line break inside a quote or list item is written as text so its `> ` / indent isn't doubled (before 4.2.2, `> a` + Shift+Enter gained a `> ` on every save). Read-only rendering is tested by `WikiLinkContent.test.ts` (links, missing links, tags, code, images, and that note text can't run script or `javascript:` links).

### Screens

1. **Projects** (`/`, `Prime.tsx`) — project list with expandable task rows on the left, project-less tasks on the right. **Review (N)** opens the Dashboard's review session over the projects shown (in screen order, e.g. one Area). **Done for today** (eye icon on a project row's hover) hides a project until tomorrow (`myworker:hidden-today`, `src/lib/hiddenToday.ts`); the list header shows "N done for today · show" and "Bring back all". Hidden projects also leave the Review queue. **Show** Projects | Both | Tasks hides General Tasks or the project list (`myworker:prime-pane-view`). **By area** (on by default, `myworker:prime-group-area`) puts the projects in a collapsible section per Area, in the Area list's order with No area last and the sort kept inside each (`groupProjectsByArea`, `src/lib/projectGroups.ts`); closed sections are remembered (`myworker:prime-closed-areas`), the header has close / open all, and Review follows the section order. Under each project one plain line (`LatestLine`) shows the newest of its own work log entries (task status lines excluded), notebook pages linking to it (dated by their last edit) and other records mentioning it (Journal days, other projects' entries, tasks, contacts) — the same items as its Work Log pane (`getProjectLinkItems` in `src/db/links.ts`, one scan for all projects; `newestPerProject`, `src/lib/projectLatest.ts`). The line is the first with real content (headings, blank lines and code skipped) with markdown markers removed and only [[links]], [text](url) links and web addresses kept as blue links (`plainSegments`, `src/lib/plainLine.ts`). Filters (RAG, priority, area, status, tags), saved views, a Due/Overdue | Overdue toggle (`?filter=due` = due today or earlier, started, or follow-up due; `?filter=overdue` = due date or follow-up before today; `src/lib/dueFilter.ts`), and Tomorrow / 3 days / Week upcoming filters.
2. **Project Detail** (`/projects/:id`) — compact header (title and Edit only, so long names fit; Mark Complete is in the Edit dialog; summary, status, Outcome / Business value, stakeholders, stats, metrics strip), task list on the left, Work Log on the right (default 65% width; its header has the Weekly update button).
3. **Project Modal** / **Task Modal** — create and edit dialogs. **Checklist line → task**: in the Notebook and the Journal, an open `- [ ]` item shows **→ Task** on hover (`makeTaskButton.ts`, a decoration, never saved; `onMakeTask` on `MarkdownField`, `useMakeTask`). The task form opens filled in by `taskFromLine` (`src/lib/taskFromLine.ts`): the words as the title ([[links]] as plain names), the project the line links to or else the only active project the whole note links to, a written YYYY-MM-DD as the due date, #tags as tags, and "From [[Note]]" / "From the Journal, <date>" as notes. Once the task is saved the item is ticked off (so it can't become a task twice); nothing is kept in step afterwards. `Cmd/Ctrl+Shift+T` opens a quick task from anywhere. A task's Area can always be changed: a task in a project shows the project's area, and choosing another area clears the project (the list then offers that area's projects); leaving a project keeps the task in that project's area.
4. **Journal** (`/journal`, `JournalView.tsx`; called the Daily Digest before 4.4.0, and `/digest` still redirects) — the day's Journal (left) beside a **Home** panel (right) showing one chosen notebook page every day (`DigestHomeNote.tsx`; the choice is `notebook_pages.is_home`, so it syncs), plus that day's work log entries, linked notes and completed tasks. A Daily / Weekly / Monthly switcher links to the **Weekly** (`/weekly`) and **Monthly** (`/monthly`) reports. Clicking the date opens a calendar (`JournalDatePicker.tsx`) with month / year menus that jumps to any past day; days with an entry are marked (`getJournalDates`) and future days can't be picked.
5. **Notebook** (`/notebook`) — pages list (sortable by date modified, date added or name; remembered per browser) and editor with autosave. **Pinned** pages (`notebook_pages.pinned`, synced, not an edit; pin icon on a row's hover or in the editor header) stay in a Pinned section at the top in every sort. The rest are in collapsible sections by the sorted date — Today, This week, This month, This year, then each earlier year (`groupNotes`, `src/lib/noteGroups.ts`) — or one A–Z section when sorted by name; open sections are remembered (`myworker:notebook-open-groups`), Expand / Collapse all is beside the sort, the open page's section opens, and filtering shows every match. The **#** button filters the list by a tag used in the notes (title or text, with counts; a chip shows the active tag). Below a page, **Related notes** lists pages sharing a #tag or a [[link]] target, or linked to or from it, most connected first with the reason (`relatedNotes`, `src/lib/relatedNotes.ts`; `RelatedNotes.tsx`); its tag chips set the filter.
6. **Contacts** (`/contacts`) — contact list with the projects and notes that reference each contact.
7. **Tags** (`/tags`) — every tag, where it is used, and rename / merge / delete; sortable by name or count.
7a. **Calendar** (`/calendar`) — week and month views of open tasks and active projects by due date. With business days on (default) only Mon–Fri are shown and weekend due dates appear on the Friday before. Each day is shaded Free / Light / Normal / Busy / Overloaded against a normal daily load — set in Settings or, on Auto, the capped average over the next 8 weeks (`src/lib/calendarLoad.ts`). Dragging a task or project chip to another day changes its due date (with Undo); month cells show as many items as fit.
7c. **Data Health** (`/health`) — broken links, missing images (asset:// files in none of the image folders; report only) (today's and future Journal entries are never checked or rewritten; links found only in older Journal entries, with no close match, are planned notes and hidden by default), projects without an outcome or business value, quotes nested by mistake (the 3.32.0 – 4.2.1 line-break bug; before / after preview, fix chosen records, `src/lib/quoteRepair.ts`), open tasks in archived projects, empty notes, duplicate contacts, unused dropdown values, similar tags (`groupSimilarTags` in `src/lib/tags.ts`) with merge, tag fields still stored with spaces (Convert all), leftover conflict files, each with a fix (`src/db/health.ts`). Reached from Settings → Storage & Backups and the command palette.
7b. **Trash** (`/trash`) — restore or permanently delete items deleted in the last 30 days (reached from Settings → Storage & Backups and the command palette).
8. **Dashboard** (`/reporting`) — two tabs. **Needs attention** (default): area coverage cards (reviewed this cycle / need attention; click to filter, "Review" for one area) and a ranked list of projects with a reason to look (overdue, overdue tasks, no activity for the "Quiet after" days — 7/14/21/30, default 14 — no next task, the project due today (a future due date is not a reason) — `src/lib/projectReview.ts`; hovering a reason chip says what it means, lists the tasks behind it and what clears it, `reasonDetail`; marking reviewed never clears a reason). Activity is a work log entry (task Started/Completed lines included), a notebook page linking to the project being edited (`getLinkedNoteTimes`), a status update, or a task added or completed; a review alone is not activity. The All projects table's day column and "Quiet Nd+" card use the same rule. **All projects**: the dense table for meetings ("Reports…" opens the Reports screen). Status comment and RAG are editable in place on both. **Weekly Review** (`src/components/dashboard/ReviewSession.tsx`) steps through every project due for review (cycle: weekly / 2 weeks / monthly) one card at a time; "Reviewed & next" sets `projects.reviewed_at`. **Snooze** (1 week / 2 weeks / 1 month / a date / on hold = `9999-12-31`) sets `projects.snoozed_until`: the project leaves Needs attention, the review queue and the coverage counts until that day, and is listed under "Snoozed" with Wake now. A project status can also be marked **On hold** (Settings → project statuses role dropdown: No role / Done / On hold, one status per role, `dropdown_options.is_hold`): projects with it are snoozed for as long as they have it.
8a. **Reports** (`/reports`, `ReportsPage.tsx`) — a **preset** (`report_presets`: name, fields in order, filters by area / RAG / priority / status as excluded values, so new values are included; opening / closing text `intro` / `outro` goes after the date line and at the end) is run to start a **draft report** (`reports`, `finalized_at` NULL): projects and fields render live (`buildReportMarkdown` in `src/lib/report.ts`, pure and tested; grouped by area, plain text with no emoji or colour; each field on its own line), and each project gets a Comments box, pre-filled from that week's weekly update ("What changed?", `initialComments`). Fields, filters and opening / closing text are copied into the report (the text stays editable while it is a draft), so editing a preset never changes it. With Settings → Reports → Old drafts set, drafts unchanged for 7 / 14 / 30 days go to the Trash at startup (`expireOldDrafts`; a restored draft's clock starts again). **Finish & save** stores the Markdown in `body` exactly as sent; a finished report never changes (`updateDraftReport`/`finalizeReport` only touch drafts). Copy for email puts formatted HTML plus plain text on the clipboard (`src/lib/reportEmail.ts`). Reports are in backups, search, the Trash and the Markdown copy (`Reports/`, finished only); presets are settings and are deleted outright. **Quick export…** opens the one-off export (`ReportingExportModal.tsx`: Brief or Detailed Markdown from `src/templates/` via `src/lib/reportTemplate.ts`, or CSV; by project, by area or all, narrowed by RAG, priority and status).
9. **Search** (`/search`) — FTS5 search across projects, tasks, work log, notebook, contacts, journal and reports. Supports partial words, multiple terms and NOT. `#tag` matches the exact tag as the Tags screen does (`splitTagTerms` in `src/lib/searchQuery.ts`, `getTaggedRecords` in `src/db/tags.ts`), combined with words; `-#tag` / `NOT #tag` leaves a tag out. Results show their tags as chips (click to add); the Tags screen has "Search within".
10. **Archive** (`/archive`) — completed projects, groupable by calendar or performance-year quarter (PY starts 1 Oct, named for the year it ends; `src/lib/quarters.ts`) using `projects.archived_at`; reopen from Project Detail.
11. **Settings** (`/settings?section=…`, `src/pages/Settings.tsx` + `src/components/settings/*Section.tsx`) — a list of sections on the left (old `?tab=` links are mapped). **General**: theme (light / dark / follow system, `src/lib/theme.ts`, shared with the nav-bar toggle), date format for the app (`fmtDate` → `src/lib/dateFormat.ts`), time format 12/24-hour (`fmtTimestamp` / `formatTime`), week starts on Monday or Sunday (`src/lib/week.ts`: Calendar columns, Weekly report, weekly update due week, metrics' this week), text size (`src/lib/textSize.ts`, root font size, applied before first paint by `public/theme-init.js`), display name (shown in the tab, nav bar and welcome screen, e.g. "Work Notebook"; per browser, `src/lib/appName.ts`, applied before first paint by `public/theme-init.js`; an installed app's name comes from the manifest, which the service worker serves with this name via `public/app-name-sw.js`, so the browser offers to rename the app), button colour, project name style, Reset screen layouts (`src/lib/screenLayouts.ts`: remembered filters, sorts, widths and splits only). **Lists**: priority, area, status values and roles. **Planning**: Projects/Calendar filters, business days, Calendar normal load, the Dashboard's review cycle and Quiet-after days (same keys as the Dashboard's controls), performance-year start month (`loadPerformanceYearStartMonth`, `src/lib/quarters.ts`). **Editor**: templates (Journal, new notebook page; synced, see Notebook Page), font and width (`src/lib/editorDisplay.ts`), markdown display settings with previews. **Reports**: preset order / rename / delete (order = Reports screen and the palette's "Run …" items), old drafts to the Trash, report date format, Copy for email font. **Storage & Backups**: folder, images, what's kept and for how long (fixed, shown read-only), snapshots, Markdown copy, import / export, Notebook export, data usage. **Help & About**: version, engine, storage and folder status, the **problem log** (`src/lib/issueLog.ts`: error/warning toasts, console errors, `[MyWorker]` warnings and uncaught errors, last 100, stored under `myworker-issues` — outside the `myworker:` prefs so never in the data file) with Copy diagnostics; keyboard shortcuts built from the command palette's list (`src/components/paletteItems.ts`), Markdown guide, License.

The nav bar keeps Dashboard, Reports and Archive in a **More** menu (`MORE_ITEMS` in `src/App.tsx`); on one of those screens the button shows its name. A pinned side pane can show any screen beside the main one. `Cmd/Ctrl+K` opens the command palette (screens, actions, projects, notes, contacts).

### Keyboard Shortcuts
| Shortcut | Action |
|----------|--------|
| `Cmd+K` / `Ctrl+K` | Command palette (everywhere, including editors); screens come from `src/components/paletteItems.ts`, and each report preset has a "Run …" item (`/reports?run=<id>`, reopens that day's draft if there is one) |
| `Cmd+Shift+K` / `Ctrl+Shift+K` | In a text editor or raw markdown: Insert / edit link dialog (`LinkDialog.tsx`; Enter in either box inserts; browser autofill is off so it can't take the Enter) |
| `Cmd+Shift+T` / `Ctrl+Shift+T` | Quick Task creation modal (global) |
| `Cmd+Enter` / `Ctrl+Enter` | Save in editors and modals |
| `Esc` | Return to main screen (when no modal is open) |

### Conventions

- Dates are local `YYYY-MM-DD` strings; use the helpers in `src/lib/utils.ts` (never `toISOString().slice(0, 10)`). Show them with `fmtDate` (the app's date format setting), database timestamps with `fmtTimestamp` / `fmtTimestampTime` (date and time format settings) or, in reports, the report date format (`src/lib/dateFormat.ts`).
- "Next day" quick-picks, the upcoming filters and the Calendar honour the business-days setting (`getUpcomingCutoff`, `nextDayShortcut`, `calendarLoad.ts`). Weekends only appear when it is off.
- Use `insert()` for INSERTs that need the new id, `run()` for other single writes, and `exec()` inside explicit transactions followed by one `persistToUserFolder()`.
- Derived data (`fts_index`, `notebook_links`) must never trigger a folder write.
- Never `DELETE` a user record directly — go through `moveToTrash()`.
- Long text must always be reachable: a dialog is capped at the window height and scrolls (`ui/dialog.tsx`), `Textarea` at 60vh, the Project Detail header at 50vh (the opened description in its own 30vh box, so Show less stays in view) and the Work Log's new-entry area at 60% of the pane. `e2e` "long text" checks every large field and view with `expectReachable` (fails when an ancestor cuts content off); add new long-text places to it.
- A read that fills a screen never fails silently: `.catch(loadFailed('what'))` (`src/lib/loadFailed.ts`) logs and shows a toast. An editor whose saved text must not be replaced (e.g. the Journal) only appears once its content has loaded.
- Hex colours (`#fff`, `#a1b2c3`) are not tags (`isHexColour` in `src/lib/tags.ts`).
- Resolve `[[link]]` names only through `findWikiEntity` / `wikiLinkKey` (`src/lib/wikiLinks.ts`); archived projects are link targets.
- Icons for entities and screens come from `src/lib/icons.ts`, not direct lucide imports.
- Mark Complete uses the status flagged `dropdown_options.is_done`, never a label match. The On hold status is `is_hold` (set via `setStatusRole`).
- New columns are also listed in `REQUIRED_COLUMNS` (`src/db/migrations.ts`), which adds any that are missing after migrations run (trial builds can number migrations differently).
- Larger features go on a named branch and are not merged or released until the user has tested them.

---

## PWA Specifics

- **Install prompt:** Not required — runs in a browser tab
- **Service worker caching:** Cache-first strategy — all app assets cached on first load, fully offline thereafter
- **Push notifications:** Not used
- **Task due date reminders:** In-app only — overdue and due-today tasks surfaced via badge or banner while the app is open
- **Background sync:** Not required — local-only, no server to sync with
