import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'
import pkg from './package.json'

// https://vite.dev/config/
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    // Tighten the CSP for production builds: drop 'unsafe-inline' from
    // script-src. It must stay in index.html for dev because
    // @vitejs/plugin-react injects an inline react-refresh preamble; the
    // built app has no inline scripts (theme bootstrap is /theme-init.js).
    {
      name: 'csp-tighten-prod',
      apply: 'build' as const,
      transformIndexHtml(html: string) {
        return html.replace(
          "script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'",
          "script-src 'self' 'wasm-unsafe-eval'",
        )
      },
    },
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'generateSW',
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        // The SQLite engine's .wasm is precached too, so the first start after an
        // update (including the one-time engine migration) works offline
        globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm}'],
        // The app is one bundle and must be precached to work offline; it passed the 2 MiB default
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
      manifest: {
        name: 'MyWorker',
        short_name: 'MyWorker',
        description: 'Project and task management for Risk Managers',
        theme_color: '#ffffff',
        background_color: '#ffffff',
        display: 'standalone',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  // Suppress the "new URL(...) doesn't exist at build time" warning from the
  // vendored wa-sqlite-async.mjs Emscripten glue. At runtime, our locateFile
  // hook intercepts the WASM path so this branch is never reached.
  build: {
    rollupOptions: {
      onwarn(warning, warn) {
        if (warning.code === 'INVALID_ANNOTATION' ||
            (warning.message?.includes('wa-sqlite-async.wasm') && warning.message?.includes("doesn't exist"))) {
          return
        }
        warn(warning)
      },
    },
  },
})
