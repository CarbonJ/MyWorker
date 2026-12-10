import { defineConfig } from '@playwright/test'

/**
 * Browser tests of the built app (dist/), run by build-and-package.sh after
 * the build: real IndexedDB, service worker, offline start and folder saves.
 * They drive a Chromium already installed on this machine instead of
 * downloading Playwright's own (MYWORKER_E2E_BROWSER overrides the path).
 */
const browser = process.env.MYWORKER_E2E_BROWSER ?? '/Applications/Chromium.app/Contents/MacOS/Chromium'
const port = 4317

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    headless: true,
    launchOptions: { executablePath: browser },
  },
  webServer: {
    command: `npx vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
  },
})
