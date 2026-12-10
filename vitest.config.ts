import { defineConfig } from 'vitest/config'
import path from 'path'
import pkg from './package.json'

// Standalone vitest config — deliberately does not reuse vite.config.ts
// (PWA/react plugins are irrelevant to the tests and slow startup). Tests run
// in node; ones that need a DOM opt in with `// @vitest-environment happy-dom`.
// Browser tests of the built app are separate (e2e/, Playwright).
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
