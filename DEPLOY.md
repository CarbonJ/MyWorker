# MyWorker — Deployment Guide

How to package MyWorker on the dev machine and install it on any machine.

---

## Prerequisites

### Dev machine (packaging)
- Node.js + npm
- `zip` command-line tool (built into macOS/Linux; on Windows use WSL or Git Bash)

### Target machine
- Google Chrome or Microsoft Edge (the folder file needs the File System Access API)
- Python 3, only for the few seconds it takes to install or update
- No Node.js and no internet connection needed

---

## Step 1 — Package the app (dev machine)

From the project root:

```bash
./build-and-package.sh
```

This runs the tests, builds the app into `dist/`, and zips it as
**`myworker-app-vX.Y.Z.zip`**. The zip holds only the built app — no scripts.

---

## Step 2 — Install or update on the target machine

1. Unzip into a folder for the app (e.g. `~/MyWorker/` or `C:\MyWorker\`). When
   updating, unzip over the existing files.
2. From that folder, start a local server bound to this machine only:
   ```bash
   python3 -m http.server 3000 --bind 127.0.0.1
   ```
   (On Windows, `python` instead of `python3` if that is how Python is installed.)
3. Open **http://localhost:3000** in Chrome or Edge and wait for the app to load.
   On a first install you can save it as an app — in Edge: **⋯ → Apps → Install
   this site as an app** — so it opens in its own window from the Start menu or
   Dock. The app window shares the same data as the browser tab.
4. Stop the server (`Ctrl+C`).

The app installs itself as an offline web app on that first load, so from then on
it opens at http://localhost:3000 with no server running. Updates install the
same way: serve the new files once, load the page, stop the server.

> **Always use the same address.** Your working data lives in the browser's
> storage for `http://localhost:3000`. A different port, or `127.0.0.1` instead
> of `localhost`, is a different site to the browser and starts empty.

---

## Step 3 — First-time setup

On first launch MyWorker asks for a folder to keep its data file in.

1. Click **Choose folder**.
2. Pick a folder inside **OneDrive** so the data syncs across machines and gets
   OneDrive's version history.
3. MyWorker writes `myworker-data.json` there after every change, plus
   `MyWorkerAssets/` (pasted images), `MyWorkerSnapshots/` (daily copies) and
   `MyWorkerMarkdown/` (a readable Markdown copy).

On a second machine, choose the same OneDrive folder and MyWorker loads the data
from it.

Database changes in new versions are applied automatically on first launch.

---

## Troubleshooting

| Problem | Solution |
|---------|----------|
| `python3` not found (Windows) | Install Python from python.org — tick "Add to PATH" — or use `python` |
| Port 3000 already in use | Stop whatever is using it. Don't switch ports: a different port starts with empty storage |
| Blank page or old version after an update | Serve the folder again, load the page, and refresh once |
| App says it can't reach the data file | Choose the OneDrive folder again in Settings → Data |
